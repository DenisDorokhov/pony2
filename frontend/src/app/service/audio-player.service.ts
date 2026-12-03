import {BehaviorSubject, interval, Observable} from 'rxjs';
import {Howl} from 'howler';
import {distinctUntilChanged} from 'rxjs/operators';
import {Song} from '../domain/library.model';

export enum PlaybackState {
  STOPPED = 'STOPPED',
  LOADING = 'LOADING',
  ERROR = 'ERROR',
  PLAYING = 'PLAYING',
  PAUSED = 'PAUSED',
  ENDED = 'ENDED',
}

export class PlaybackEvent {

  readonly state: PlaybackState;
  readonly song: Song | undefined;
  readonly progress: number | undefined; // From 0.0 to 1.0.

  constructor(state: PlaybackState, song?: Song, progress?: number) {
    this.state = state;
    this.song = song;
    this.progress = progress;
  }
}

export class AudioPlayer {

  private playbackEventSubject: BehaviorSubject<PlaybackEvent>;

  private howl: Howl | undefined;

  private lastSeekValue: number | undefined;

  private wakeLockRequest: Promise<WakeLockSentinel | undefined> | undefined;

  constructor() {
    this.playbackEventSubject = new BehaviorSubject<PlaybackEvent>(new PlaybackEvent(PlaybackState.STOPPED));
    document.addEventListener('visibilitychange', () => void this.updateWakeLock());
    interval(250).subscribe(() => this.runHawlerWorkarounds());
  }

  get lastPlaybackEvent(): PlaybackEvent {
    return this.playbackEventSubject.value;
  }

  observePlaybackEvent(): Observable<PlaybackEvent> {
    return this.playbackEventSubject.asObservable()
      .pipe(distinctUntilChanged((playbackEvent1: PlaybackEvent, playbackEvent2: PlaybackEvent) => {
        return playbackEvent1.state === playbackEvent2.state
          && playbackEvent1.song === playbackEvent2.song
          && playbackEvent1.progress === playbackEvent2.progress;
      }));
  }

  load(song?: Song) {
    if (song) {
      this.loadHowlForSong(song);
    }
    if (this.howl) {
      this.howl.load();
    } else {
      throw new Error(`Could not load: audio is not initialized. Current state: '${this.lastPlaybackEvent.state}'.`);
    }
  }

  play(song?: Song) {
    if (song) {
      this.loadHowlForSong(song);
    }
    if (this.howl) {
      this.howl.play();
    } else {
      throw new Error(`Could not play: audio is not initialized. Current state: '${this.lastPlaybackEvent.state}'.`);
    }
  }

  pause() {
    if (this.howl) {
      this.howl.pause();
    } else {
      throw new Error(`Could not pause: audio is not initialized. Current state: '${this.lastPlaybackEvent.state}'.`);
    }
  }

  seekToPercentage(progress: number) {
    if (this.lastPlaybackEvent.song) {
      this.seekToSeconds(progress * this.lastPlaybackEvent.song!.duration);
    }
  }

  seekToSeconds(progress: number) {
    if (this.howl) {
      this.howl.seek(progress);
      this.lastSeekValue = progress;
      if (this.lastPlaybackEvent.state === PlaybackState.ENDED) {
        this.howl.pause();
      }
    } else {
      throw new Error(`Could not seek: audio is not initialized. Current state: '${this.lastPlaybackEvent.state}'.`);
    }
  }

  stop() {
    this.unloadHowl();
    this.firePlaybackEvent(PlaybackState.STOPPED);
  }

  private unloadHowl() {
    const howl = this.howl;
    this.howl = undefined;
    howl?.unload();
  }

  private loadHowlForSong(song: Song) {
    this.lastSeekValue = undefined;
    this.unloadHowl();
    this.firePlaybackEvent(PlaybackState.LOADING, song);
    // Howler can deliver callbacks after the previous sound was unloaded.
    const howl = new Howl({
      src: [song.audioUrl],
      format: [song.fileExtension],
      html5: true,
      onload: () => {
        if (this.howl === howl) {
          this.firePlaybackEvent(PlaybackState.PLAYING, song, 0);
        }
      },
      onloaderror: (_, error) => {
        if (this.howl === howl) {
          console.error('Audio could not be loaded: ' + JSON.stringify(error));
          this.firePlaybackEvent(PlaybackState.ERROR, song);
        }
      },
      onplay: () => {
        if (this.howl === howl) {
          this.firePlaybackEvent(PlaybackState.PLAYING, song, this.lastPlaybackEvent.progress);
        }
      },
      onplayerror: (_, error) => {
        if (this.howl === howl) {
          console.error('Playback failed: ' + JSON.stringify(error));
          this.firePlaybackEvent(PlaybackState.ERROR, song, this.lastPlaybackEvent.progress);
        }
      },
      onend: () => {
        if (this.howl === howl) {
          this.firePlaybackEvent(PlaybackState.ENDED, song, this.lastPlaybackEvent.progress);
        }
      },
      onpause: () => {
        if (this.howl === howl) {
          this.firePlaybackEvent(PlaybackState.PAUSED, song, this.lastPlaybackEvent.progress);
        }
      }
    });
    this.howl = howl;
    // Workaround for Howler bug: https://github.com/goldfire/howler.js/issues/1175
    if (navigator && navigator.mediaSession) {
      navigator.mediaSession.setActionHandler('play', () => {
        if (!this.howl?.playing()) {
          this.howl?.play();
        }
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (this.howl?.playing()) {
          this.howl?.pause();
        }
      });
    }
  }

  private firePlaybackEvent(state: PlaybackState, song?: Song, progress?: number) {
    void this.updateWakeLock();
    this.playbackEventSubject.next(new PlaybackEvent(state, song, progress));
  }

  private async updateWakeLock() {
    const request = this.wakeLockRequest;
    if (document.hidden || !this.howl?.playing()) {
      this.wakeLockRequest = undefined;
      const lock = await request;
      await lock?.release().catch(() => undefined);
      return;
    }
    if (request) {
      const lock = await request;
      if (request !== this.wakeLockRequest || (lock && !lock.released)) {
        return;
      }
    }
    this.wakeLockRequest = navigator.wakeLock?.request('screen').catch(() => undefined);
  }

  private runHawlerWorkarounds() {
    if (this.lastPlaybackEvent.state === PlaybackState.PLAYING || this.lastPlaybackEvent.state === PlaybackState.PAUSED) {
      // Howler can miss a system pause or resume on the underlying audio element.
      const howl = this.howl as Howl & {
        _sounds: {_id: number; _node: HTMLAudioElement; _seek: number; _ended: boolean}[];
      };
      const sound = howl._sounds.find(({_id, _node, _seek, _ended}) => {
        if (_node.ended) {
          // A paused seek to the end also sets ended. Only recover if playback advanced beyond Howler's saved position.
          return !_ended && !howl.playing(_id) && _node.currentTime > _seek;
        }
        const nativePlaying = !_node.paused;
        return nativePlaying !== howl.playing(_id);
      });
      if (sound && howl.state() === 'loaded') {
        if (sound._node.ended) {
          howl.stop(sound._id);
          this.firePlaybackEvent(PlaybackState.ENDED, this.lastPlaybackEvent.song, this.lastPlaybackEvent.progress);
        } else if (sound._node.paused) {
          howl.pause(sound._id);
        } else {
          // Howler would otherwise restart at the position saved when it paused.
          howl.seek(sound._node.currentTime, sound._id);
          howl.play(sound._id);
        }
        return;
      }
      // Howler can resume after a buffered seek without emitting a play event.
      if (!this.wakeLockRequest && !document.hidden && howl.playing()) {
        void this.updateWakeLock();
      }
      const seek = this.howl!.seek() as number;
      if (!isNaN(seek)) {
        // Workaround for Howler that returns zero seek value after preloading without playing.
        const progress = seek > 0 ? seek / this.lastPlaybackEvent.song!.duration : (this.lastSeekValue || 0) / this.lastPlaybackEvent.song!.duration;
        if (this.lastPlaybackEvent.progress !== progress) {
          this.playbackEventSubject.next(new PlaybackEvent(this.lastPlaybackEvent.state, this.lastPlaybackEvent.song, progress));
        }
      }
    }
  }
}
