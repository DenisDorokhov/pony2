import {inject, Injectable, InjectionToken} from '@angular/core';
import {BehaviorSubject, Observable, of, Subscription} from 'rxjs';
import {map, tap} from 'rxjs/operators';
import {Song} from '../domain/library.model';
import {AuthenticationService} from './authentication.service';
import {moveItemInArray} from '@angular/cdk/drag-drop';
import {LibraryService} from './library.service';
import {AudioPlayer, PlaybackEvent, PlaybackState} from './audio-player.service';
import {BrowserNotificationService} from './browser-notification.service';
import {PlaybackHistoryService} from './playback-history.service';
import {RandomSongsRequestDto} from '../domain/library.dto';
import {TokenStorageService} from './token-storage.service';

export enum PlaybackMode {
  NORMAL = 'NORMAL',
  REPEAT_ALL = 'REPEAT_ALL',
  REPEAT_ONE = 'REPEAT_ONE',
  SHUFFLE = 'SHUFFLE',
  RADIO = 'RADIO',
}

interface QueueState {
  queueSongIds: string[];
  originalQueueSongIds: string[] | undefined;
  currentIndex: number;
  progress: number;
  mode: PlaybackMode;
}

export interface CuePlaybackState {
  songId: string | undefined;
  cueProgress: number | undefined;
  loopEndProgress: number | undefined;
}

export interface PlaybackService {
  readonly lastPlaybackEvent: PlaybackEvent;
  readonly currentSongIndex: number;
  readonly currentSong: Song | undefined;
  readonly currentPlaybackState: PlaybackState | undefined;
  mode: PlaybackMode;

  observeMode(): Observable<PlaybackMode>;
  observeQueue(): Observable<Song[]>;
  observeCurrentSong(): Observable<Song | undefined>;
  observePlaybackEvent(): Observable<PlaybackEvent>;
  restoreQueueState(): Observable<any | undefined>;

  switchQueue(queue: Song[], switchToIndex: number, play?: boolean): void;
  removeFromQueue(index: number): Song;
  moveInQueue(fromIndex: number, toIndex: number): Song;
  addToQueue(song: Song): void;
  switchListQueueTail(songs: Song[], startIndex?: number): void;
  addListToQueue(songs: Song[]): void;
  playNext(song: Song): void;
  playListNext(songs: Song[]): void;
  createQueue(song: Song): void;
  createListQueue(songs: Song[]): void;

  play(index: number): void;
  playOrPause(): void;
  seek(progress: number): void;
  hasPreviousSong(): boolean;
  rewindToBeginningOrSwitchToPreviousSong(): Song | undefined;
  hasNextSong(): boolean;
  switchToNextSong(): Song | undefined;

  observeCuePlaybackState(): Observable<CuePlaybackState>;
  playOrStopAtCue(): void;
  setCueProgress(progress: number): void;
  setLoopEndProgress(progress: number): void;
  clearLoopOrCue(): void;
  clearCueAndLoop(): void;
}

export const PlaybackService = new InjectionToken<PlaybackService>('PlaybackService');

@Injectable()
export class BrowserPlaybackService implements PlaybackService {

  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryService = inject(LibraryService);
  private readonly browserNotificationService = inject(BrowserNotificationService);
  private readonly playbackHistoryService = inject(PlaybackHistoryService);
  private readonly tokenStorageService = inject(TokenStorageService);

  private static readonly STATE_LOCAL_STORAGE_KEY: string = 'pony2.PlaybackService.state';

  private static readonly RANDOM_SONGS_COUNT = 20;

  private audioPlayer = new AudioPlayer();
  private queueSubject: BehaviorSubject<Song[]> = new BehaviorSubject<Song[]>([]);
  private currentSongSubject: BehaviorSubject<Song | undefined> = new BehaviorSubject<Song | undefined>(undefined);
  private modeSubject = new BehaviorSubject(PlaybackMode.NORMAL);
  private cuePlaybackStateSubject = new BehaviorSubject<CuePlaybackState>(this.emptyCuePlaybackState());

  private _currentIndex = -1;
  private _queue: Song[] = [];
  private _mode = PlaybackMode.NORMAL;

  private originalQueue: Song[] | undefined;
  private queueShuffleSubscription: Subscription | undefined;
  private lastPlaybackProgress: number | undefined;

  constructor() {
    this.authenticationService.observeLogout().subscribe(() => {
        this.audioPlayer.stop();
        this.currentSongSubject.next(undefined);
        this._queue = [];
        this.originalQueue = undefined;
        this.clearCuePlaybackState();
        this.queueShuffleSubscription?.unsubscribe();
        this.queueShuffleSubscription = undefined;
        this.queueSubject.next([]);
      });
    this.audioPlayer.observePlaybackEvent().subscribe(playbackEvent =>
      this.handlePlaybackEvent(playbackEvent));
    if (navigator && navigator.mediaSession) {
      navigator.mediaSession.setActionHandler(
        'nexttrack',
        () => this.switchToNextSong()
      );
      navigator.mediaSession.setActionHandler(
        'previoustrack',
        () => this.rewindToBeginningOrSwitchToPreviousSong()
      );
      navigator.mediaSession.setActionHandler(
        'seekto',
        details => {
          if (this.lastPlaybackEvent.state === PlaybackState.PLAYING || this.lastPlaybackEvent.state === PlaybackState.PAUSED) {
            this.seek((details.seekTime || 0) / this.lastPlaybackEvent.song!.duration);
          }
        }
      );
    }
  }

  get lastPlaybackEvent(): PlaybackEvent {
    return this.audioPlayer.lastPlaybackEvent;
  }

  get currentSongIndex(): number {
    return this._currentIndex ?? -1;
  }

  get currentSong(): Song | undefined {
    return this._currentIndex > -1 ? this._queue[this._currentIndex] : undefined;
  }

  get currentPlaybackState(): PlaybackState | undefined {
    return this.lastPlaybackEvent?.state;
  }

  get mode(): PlaybackMode {
    return this._mode;
  }

  set mode(value: PlaybackMode) {
    if (this._mode !== value) {
      this._mode = value;
      this.queueShuffleSubscription?.unsubscribe();
      this.queueShuffleSubscription = undefined;
      if (this._mode === PlaybackMode.SHUFFLE) {
        this.shuffleQueue(this.originalQueue !== undefined ? this.originalQueue : this._queue);
      }
      if (this._mode === PlaybackMode.RADIO) {
        this.shuffleQueue(
          this.originalQueue !== undefined ? this.originalQueue : this._queue,
          () => {
            const genreIds = this._queue.map(next => next.genreId);
            const request = {
              count: BrowserPlaybackService.RANDOM_SONGS_COUNT - 1,
              genreIds: Array.from(new Set<string>(genreIds).values()),
              lastArtistId: this._queue[0].album.artist.id
            } as RandomSongsRequestDto;
            return this.libraryService.getRandomSongs(request);
          }
        );
      }
      if (this.originalQueue !== undefined && (
          this._mode === PlaybackMode.NORMAL ||
          this._mode === PlaybackMode.REPEAT_ALL ||
          this._mode === PlaybackMode.REPEAT_ONE
      )) {
        this.restoreOriginalQueue();
      }
      this.storeState();
      this.modeSubject.next(this._mode);
    }
  }

  private shuffleQueue(queue: Song[], songFetcher?: () => Observable<Song[]>) {
    this.originalQueue = [...queue];
    this._queue = [];
    if (this.originalQueue.length > 0) {
      if (this._currentIndex > -1) {
        this._queue.push(this.originalQueue[this._currentIndex]);
        this._currentIndex = 0;
      }
      if (songFetcher) {
        this.queueSubject.next(this._queue.slice());
        this.queueShuffleSubscription?.unsubscribe();
        this.queueShuffleSubscription = songFetcher().subscribe(songs => {
          this.addFetchedRandomSongsToQueue(songs);
          this.queueShuffleSubscription = undefined;
        });
      } else {
        this.addRandomSongsToQueue(BrowserPlaybackService.RANDOM_SONGS_COUNT - 1);
      }
    }
  }

  private addFetchedRandomSongsToQueue(songs: Song[]) {
    songs.forEach(song => this._queue.push(song));
    this.queueSubject.next(this._queue.slice());
  }

  private restoreOriginalQueue() {
    const oldQueue = [...this._queue];
    this._queue = this.originalQueue !== undefined ? [...this.originalQueue] : [];
    if (this._currentIndex > -1) {
      const currentSong = oldQueue[this._currentIndex];
      const currentSongIndex = this._queue.findIndex(next => next.id === currentSong.id);
      if (currentSongIndex > -1) {
        this._currentIndex = currentSongIndex;
      } else {
        this._queue.unshift(currentSong);
        this._currentIndex = 0;
      }
    }
    this.queueSubject.next(this._queue.slice());
    this.originalQueue = undefined;
  }

  private addRandomSongsToQueue(count: number) {
    let shufflePool = this.shuffleUniqueSongs(this.originalQueue!
      .filter(song => this._queue.findIndex(next => next.id === song.id) === -1));
    for (let i = 0; i < count; i++) {
      if (shufflePool.length === 0) {
        // Avoid repeating last song after the pool is empty.
        const lastSong = this._queue.at(-1);
        shufflePool = this.shuffleUniqueSongs(this.originalQueue!
          .filter(song => song.id !== lastSong?.id));
      }
      if (shufflePool.length === 0) {
        shufflePool = this.shuffleUniqueSongs(this.originalQueue!);
      }
      this._queue.push(shufflePool.pop()!);
    }
    this.queueSubject.next(this._queue.slice());
  }

  private shuffleUniqueSongs(songs: Song[]): Song[] {
    const result: Song[] = [];
    const songIds = new Set<string>();
    for (const song of songs) {
      if (!songIds.has(song.id)) {
        songIds.add(song.id);
        result.push(song);
      }
    }
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  observeMode(): Observable<PlaybackMode> {
    return this.modeSubject.asObservable();
  }

  observeCuePlaybackState(): Observable<CuePlaybackState> {
    return this.cuePlaybackStateSubject.asObservable();
  }

  restoreQueueState(): Observable<any | undefined> {
    const state = this.loadQueueState();
    if (state) {
      this._mode = state.mode;
      this.modeSubject.next(this._mode);
      let allSongIds = [...state.queueSongIds];
      if (state.originalQueueSongIds !== undefined) {
        allSongIds = allSongIds.concat(state.originalQueueSongIds);
      }
      return this.libraryService.getSongs(allSongIds).pipe(
        tap(fetchedSongs => {
          const idToSong: Record<string, Song> = fetchedSongs.reduce(function(result: any, song) {
            result[song.id] = song;
            return result;
          }, {});
          const queue: Song[] = state.queueSongIds.flatMap(songId => idToSong[songId] ? [idToSong[songId]] : []);
          if (queue.length > 0) {
            if (state.originalQueueSongIds !== undefined) {
              this.originalQueue = state.originalQueueSongIds.flatMap(songId => idToSong[songId] ? idToSong[songId] : []);
            }
            this._queue = queue;
            this.queueSubject.next(this._queue.slice());
            const currentSongId = state.currentIndex > -1 ? state.queueSongIds[state.currentIndex] : undefined;
            let switchToIndex = -1;
            if (currentSongId && idToSong[currentSongId]) {
              switchToIndex = state.currentIndex;
              for (let i = 0; i < state.currentIndex; i++) {
                if (!idToSong[state.queueSongIds[i]]) {
                  switchToIndex--;
                }
              }
            }
            if (switchToIndex > -1) {
              this.switchToIndex(switchToIndex, false);
              const song = queue[switchToIndex];
              if (this.libraryService.defaultArtistId === song.album.artist.id) {
                this.libraryService.selectSong(song);
                this.libraryService.requestScrollToSong(song);
              }
              this.audioPlayer.pause();
              if (state.progress !== undefined) {
                this.seekToProgress(state.progress);
              }
            }
          }
        })
      );
    } else {
      this._mode = PlaybackMode.NORMAL;
      this.modeSubject.next(this._mode);
      return of(undefined);
    }
  }

  private loadQueueState(): QueueState | undefined {
    const localStorageKey = this.resolveQueueStateLocalStorageKey();
    if (localStorageKey) {
      const stateJson = window.localStorage.getItem(localStorageKey);
      if (stateJson) {
        return JSON.parse(stateJson) as QueueState;
      }
    }
    return undefined;
  }

  private resolveQueueStateLocalStorageKey(): string | undefined {
    if (this.authenticationService.isAuthenticated) {
      return BrowserPlaybackService.STATE_LOCAL_STORAGE_KEY + '.' + this.authenticationService.currentUser!.id;
    }
    return undefined;
  }

  switchQueue(queue: Song[], switchToIndex: number, play = true) {
    this._queue = queue;
    this.queueSubject.next(this._queue.slice());
    // Avoid appending random songs before the new source queue when shuffling.
    this.switchToIndex(switchToIndex, play, false);
    if (this._mode === PlaybackMode.SHUFFLE) {
      this.shuffleQueue(this._queue);
    }
    if (this._mode === PlaybackMode.RADIO) {
      const genreIds = this._queue.map(next => next.genreId);
      const request = {
        count: BrowserPlaybackService.RANDOM_SONGS_COUNT - 1,
        genreIds: Array.from(new Set<string>(genreIds).values()),
        lastArtistId: this._queue[0].album.artist.id
      } as RandomSongsRequestDto;
      this.shuffleQueue(this._queue, () => this.libraryService.getRandomSongs(request));
    }
  }

  private switchToIndex(index: number, play = true, addRandomSongsIfNeeded = true): Song {
    const song = this._queue[index];
    if (song.id !== this.currentSongSubject.value?.id) {
      this.clearCuePlaybackState();
    }
    this._currentIndex = index;
    this.currentSongSubject.next(song);
    if (play) {
      this.audioPlayer.play(song);
      this.playbackHistoryService.addSongToHistory(song.id).subscribe();
      this.browserNotificationService.showSongNotification(song);
    } else {
      this.audioPlayer.load(song);
    }
    if (addRandomSongsIfNeeded) {
      this.addRandomSongsToQueueIfNeeded();
    }
    return song;
  }

  private addRandomSongsToQueueIfNeeded() {
    if (this._currentIndex >= 0 && this._currentIndex === this._queue.length - 1) {
      if (this._mode === PlaybackMode.SHUFFLE) {
        this.addRandomSongsToQueue(BrowserPlaybackService.RANDOM_SONGS_COUNT);
      }
      if (this._mode === PlaybackMode.RADIO) {
        const genreIds = this._queue.map(next => next.genreId);
        const request = {
          count: BrowserPlaybackService.RANDOM_SONGS_COUNT,
          genreIds: Array.from(new Set<string>(genreIds).values()),
          lastArtistId: this._queue[0].album.artist.id
        } as RandomSongsRequestDto;
        this.libraryService.getRandomSongs(request).subscribe(songs =>
          this.addFetchedRandomSongsToQueue(songs));
      }
    }
  }

  observeQueue(): Observable<Song[]> {
    return this.queueSubject.asObservable();
  }

  removeFromQueue(index: number): Song {
    const song = this._queue[index];
    if (this._currentIndex === index) {
      this._currentIndex = -1;
      this.currentSongSubject.next(undefined);
      this.clearCuePlaybackState();
      this.audioPlayer.stop();
    } else if (this._currentIndex > index) {
      this._currentIndex--;
    }
    this._queue.splice(index, 1);
    this.queueSubject.next(this._queue.slice());
    this.storeState();
    this.addRandomSongsToQueueIfNeeded();
    return song;
  }

  moveInQueue(fromIndex: number, toIndex: number): Song {
    if (this._currentIndex === fromIndex) {
      this._currentIndex = toIndex;
    } else if (toIndex <= this._currentIndex && this._currentIndex < fromIndex) {
      this._currentIndex++;
    } else if (fromIndex < this._currentIndex && this._currentIndex <= toIndex) {
      this._currentIndex--;
    }
    const fromSong = this._queue[fromIndex];
    moveItemInArray(this._queue, fromIndex, toIndex);
    this.queueSubject.next(this._queue.slice());
    this.storeState();
    this.addRandomSongsToQueueIfNeeded();
    return fromSong;
  }

  addToQueue(song: Song): void {
    this.addListToQueue([song]);
  }

  switchListQueueTail(songs: Song[], startIndex = 0): void {
    const queueTail = songs.slice(startIndex);
    if (this._currentIndex > -1) {
      const currentIndex = this._currentIndex;
      const queueHead = this._queue.slice(0, currentIndex + 1);
      this.mode = PlaybackMode.NORMAL;
      this._queue = queueHead.concat(queueTail);
      this._currentIndex = currentIndex;
      this.queueSubject.next(this._queue.slice());
      this.storeState();
    } else if (queueTail.length > 0) {
      this.createListQueue(queueTail);
    }
  }

  addListToQueue(songs: Song[]): void {
    songs.forEach(song => this._queue.push(song));
    this.queueSubject.next(this._queue.slice());
    this.storeState();
  }

  playNext(song: Song): void {
    this.playListNext([song]);
  }

  playListNext(songs: Song[]): void {
    if (this._currentIndex === -1) {
      songs.forEach(song => this._queue.push(song));
    } else {
      songs.slice().reverse().forEach(song => this._queue.splice(this._currentIndex + 1, 0, song));
    }
    this.queueSubject.next(this._queue.slice());
    this.storeState();
  }

  observeCurrentSong(): Observable<Song | undefined> {
    return this.currentSongSubject.asObservable();
  }

  observePlaybackEvent(): Observable<PlaybackEvent> {
    return this.audioPlayer.observePlaybackEvent()
      .pipe(map(playbackEvent => this.adjustLoopingPlaybackEvent(playbackEvent)));
  }

  play(index: number) {
    if (this._currentIndex === index) {
      const song = this.currentSongSubject.value!;
      this.audioPlayer.play(song);
      this.playbackHistoryService.addSongToHistory(song.id).subscribe();
    } else {
      this.switchToIndex(index);
    }
  }

  playOrPause() {
    if (this.lastPlaybackEvent.state !== PlaybackState.STOPPED) {
      if (this.lastPlaybackEvent.state === PlaybackState.PLAYING) {
        this.audioPlayer.pause();
      } else if (this.lastPlaybackEvent.state === PlaybackState.ERROR && this.lastPlaybackEvent.song) {
        const song = this.lastPlaybackEvent.song;
        this.audioPlayer.play(song);
        this.playbackHistoryService.addSongToHistory(song.id).subscribe();
      } else {
        this.audioPlayer.play();
      }
    }
  }

  playOrStopAtCue() {
    const cueProgress = this.currentCueProgress();
    if (cueProgress === undefined) {
      this.playOrPause();
      return;
    }
    if (this.lastPlaybackEvent.state === PlaybackState.PLAYING) {
      this.audioPlayer.pause();
      this.seekToProgress(cueProgress);
    } else if (
      this.lastPlaybackEvent.state === PlaybackState.PAUSED ||
      this.lastPlaybackEvent.state === PlaybackState.ENDED
    ) {
      this.seekToProgress(cueProgress);
      this.audioPlayer.play();
    } else {
      this.playOrPause();
    }
  }

  seek(progress: number) {
    if (
      this.lastPlaybackEvent.state === PlaybackState.PLAYING ||
      this.lastPlaybackEvent.state === PlaybackState.PAUSED ||
      this.lastPlaybackEvent.state === PlaybackState.ENDED
    ) {
      this.seekToProgress(progress);
    }
  }

  setCueProgress(progress: number) {
    const song = this.lastPlaybackEvent.song;
    if (song) {
      const cueProgress = this.normalizeProgress(progress);
      const state = this.cuePlaybackStateSubject.value;
      const loopEndProgress = this.shouldKeepLoopEndProgress(song, state, cueProgress) ?
        state.loopEndProgress :
        undefined;
      this.cuePlaybackStateSubject.next({
        songId: song.id,
        cueProgress,
        loopEndProgress,
      });
    }
  }

  setLoopEndProgress(progress: number) {
    const song = this.lastPlaybackEvent.song;
    if (!song) {
      return;
    }
    const loopProgress = this.normalizeProgress(progress);
    const state = this.cuePlaybackStateSubject.value;
    if (this.isCuePlaybackStateCurrent(state) && state.cueProgress !== undefined) {
      const loopEndProgress = loopProgress > state.cueProgress ? loopProgress : undefined;
      this.cuePlaybackStateSubject.next({
        songId: state.songId,
        cueProgress: state.cueProgress,
        loopEndProgress,
      });
      this.restartLoopIfAlreadyPastEnd(state.cueProgress, loopEndProgress);
      return;
    }
    const currentProgress = this.normalizeProgress(this.lastPlaybackEvent.progress ?? 0);
    this.cuePlaybackStateSubject.next({
      songId: song.id,
      cueProgress: currentProgress,
      loopEndProgress: loopProgress > currentProgress ? loopProgress : undefined,
    });
  }

  private restartLoopIfAlreadyPastEnd(cueProgress: number, loopEndProgress: number | undefined) {
    if (loopEndProgress !== undefined && (this.lastPlaybackEvent.progress ?? 0) >= loopEndProgress) {
      this.seekToProgress(cueProgress);
    }
  }

  private clearLoop() {
    const state = this.cuePlaybackStateSubject.value;
    if (state.cueProgress !== undefined) {
      this.cuePlaybackStateSubject.next({
        songId: state.songId,
        cueProgress: state.cueProgress,
        loopEndProgress: undefined,
      });
    }
  }

  clearLoopOrCue() {
    const state = this.cuePlaybackStateSubject.value;
    if (state.loopEndProgress !== undefined) {
      this.clearLoop();
    } else {
      this.clearCuePlaybackState();
    }
  }

  clearCueAndLoop() {
    this.clearCuePlaybackState();
  }

  hasPreviousSong(): boolean {
    return this._mode === PlaybackMode.NORMAL || this._mode === PlaybackMode.SHUFFLE || this._mode === PlaybackMode.RADIO ?
      this._currentIndex > 0 && this._queue.length > 0 : this._queue.length > 0;
  }

  rewindToBeginningOrSwitchToPreviousSong(): Song | undefined {
    const seekToBeginning = () => {
      this.seek(0);
      return this.lastPlaybackEvent.song;
    };
    if (
      this.lastPlaybackEvent.state === PlaybackState.PLAYING ||
      this.lastPlaybackEvent.state === PlaybackState.PAUSED
    ) {
      if (!this.hasPreviousSong()) {
        return seekToBeginning();
      }
      if (this.lastPlaybackEvent.progress) {
        const secondsSinceStart = Math.ceil(this.lastPlaybackEvent.progress * this.lastPlaybackEvent.song!.duration);
        if (secondsSinceStart > 3) {
          return seekToBeginning();
        }
      }
    } else if (this.lastPlaybackEvent.state === PlaybackState.ENDED) {
      this.playOrPause();
      return this.lastPlaybackEvent.song;
    }
    if (this.hasPreviousSong()) {
      switch (this._mode) {
        case PlaybackMode.REPEAT_ALL:
          if (this._currentIndex === 0) {
            return this.switchToIndex(this._queue.length - 1);
          } else {
            return this.switchToIndex(this._currentIndex - 1);
          }
        default:
          return this.switchToIndex(this._currentIndex - 1);
      }
    } else {
      return undefined;
    }
  }

  hasNextSong(): boolean {
    return this._mode === PlaybackMode.REPEAT_ONE || this._mode === PlaybackMode.REPEAT_ALL ? this._queue.length > 0 : this._currentIndex + 1 < this._queue.length;
  }

  switchToNextSong(): Song | undefined {
    if (this.hasNextSong()) {
      switch (this._mode) {
        case PlaybackMode.REPEAT_ALL:
          if (this._currentIndex >= this._queue.length - 1) {
            return this.switchToIndex(0);
          } else {
            return this.switchToIndex(this._currentIndex + 1);
          }
        case PlaybackMode.REPEAT_ONE:
          return this.switchToIndex(this._currentIndex);
        default:
          return this.switchToIndex(this._currentIndex + 1);
      }
    } else {
      return undefined;
    }
  }

  private handlePlaybackEvent(playbackEvent: PlaybackEvent) {
    if (this.shouldLoopPlayback(playbackEvent)) {
      this.seekToProgress(this.cuePlaybackStateSubject.value.cueProgress!);
      return;
    }
    if (this.shouldRestartLoopAfterSongEnd(playbackEvent)) {
      this.seekToProgress(this.cuePlaybackStateSubject.value.cueProgress!);
      this.audioPlayer.play();
      return;
    }
    if (playbackEvent.state === PlaybackState.ENDED) {
      if (!this.switchToNextSong() && this._mode === PlaybackMode.NORMAL) {
        this.switchToIndex(0, false);
        this.audioPlayer.pause();
      }
      this.storeState();
    } else if (
      playbackEvent.state === PlaybackState.LOADING
      || playbackEvent.state === PlaybackState.PLAYING
      || playbackEvent.state === PlaybackState.PAUSED
    ) {
      this.storeState();
      if (playbackEvent.state === PlaybackState.LOADING && navigator?.mediaSession) {
        const metadata = new MediaMetadata();
        if (playbackEvent.song?.name) {
          metadata.title = playbackEvent.song.name;
        }
        if (playbackEvent.song?.artistName) {
          metadata.artist = playbackEvent.song.artistName;
        }
        if (playbackEvent.song?.album.name) {
          metadata.album = playbackEvent.song.album.name + (playbackEvent.song.album.year ? ' (' + playbackEvent.song.album.year + ')' : '');
        }
        if (playbackEvent.song?.album.largeArtworkUrl) {
          const artworkUrl = playbackEvent.song.album.largeArtworkUrl + '?apiKey=' + (this.tokenStorageService.staticToken ?? '');
          const absoluteArtworkUrl = new URL(artworkUrl, document.baseURI).href;
          metadata.artwork = [{src: absoluteArtworkUrl}];
        }
        navigator.mediaSession.metadata = metadata;
      }
    }
    this.rememberPlaybackProgress(playbackEvent);
  }

  private shouldLoopPlayback(playbackEvent: PlaybackEvent): boolean {
    const state = this.cuePlaybackStateSubject.value;
    return playbackEvent.state === PlaybackState.PLAYING
      && this.isCuePlaybackStateForSong(state, playbackEvent.song)
      && state.cueProgress !== undefined
      && state.loopEndProgress !== undefined
      && playbackEvent.progress !== undefined
      && this.lastPlaybackProgress !== undefined
      && this.lastPlaybackProgress < state.loopEndProgress
      && playbackEvent.progress >= state.loopEndProgress;
  }

  private shouldRestartLoopAfterSongEnd(playbackEvent: PlaybackEvent): boolean {
    const state = this.cuePlaybackStateSubject.value;
    return playbackEvent.state === PlaybackState.ENDED
      && this.isCuePlaybackStateForSong(state, playbackEvent.song)
      && state.cueProgress !== undefined
      && state.loopEndProgress !== undefined
      && this.lastPlaybackProgress !== undefined
      && this.lastPlaybackProgress < state.loopEndProgress;
  }

  private adjustLoopingPlaybackEvent(playbackEvent: PlaybackEvent): PlaybackEvent {
    // Hide the raw progress tick beyond the loop end so UI subscribers jump straight back to the cue.
    return this.shouldLoopPlayback(playbackEvent) ?
      new PlaybackEvent(playbackEvent.state, playbackEvent.song, this.cuePlaybackStateSubject.value.cueProgress) :
      playbackEvent;
  }

  private rememberPlaybackProgress(playbackEvent: PlaybackEvent) {
    if (playbackEvent.progress !== undefined) {
      this.lastPlaybackProgress = playbackEvent.progress;
    }
  }

  private seekToProgress(progress: number) {
    const normalizedProgress = this.normalizeProgress(progress);
    this.lastPlaybackProgress = normalizedProgress;
    this.audioPlayer.seekToPercentage(normalizedProgress);
  }

  private shouldKeepLoopEndProgress(song: Song, state: CuePlaybackState, cueProgress: number): boolean {
    return state.songId === song.id
      && state.loopEndProgress !== undefined
      && state.loopEndProgress > cueProgress;
  }

  private currentCueProgress(): number | undefined {
    const state = this.cuePlaybackStateSubject.value;
    return this.isCuePlaybackStateCurrent(state) ? state.cueProgress : undefined;
  }

  private isCuePlaybackStateCurrent(state: CuePlaybackState): boolean {
    return this.isCuePlaybackStateForSong(state, this.lastPlaybackEvent.song);
  }

  private isCuePlaybackStateForSong(state: CuePlaybackState, song: Song | undefined): boolean {
    return song !== undefined && state.songId === song.id;
  }

  private clearCuePlaybackState() {
    const state = this.cuePlaybackStateSubject.value;
    if (state.cueProgress !== undefined || state.loopEndProgress !== undefined || state.songId !== undefined) {
      this.cuePlaybackStateSubject.next(this.emptyCuePlaybackState());
    }
  }

  private emptyCuePlaybackState(): CuePlaybackState {
    return {
      songId: undefined,
      cueProgress: undefined,
      loopEndProgress: undefined,
    };
  }

  private normalizeProgress(progress: number): number {
    return Math.max(0, Math.min(1, progress));
  }

  private storeState() {
    const localStorageKey = this.resolveQueueStateLocalStorageKey();
    if (localStorageKey) {
      const state = {
        queueSongIds: this._queue.map(next => next.id),
        originalQueueSongIds: this.originalQueue !== undefined ? this.originalQueue.map(next => next.id) : undefined,
        currentIndex: this._currentIndex,
        progress: this.lastPlaybackEvent.state === PlaybackState.ENDED ? undefined : this.lastPlaybackEvent.progress,
        mode: this._mode
      } as QueueState;
      window.localStorage.setItem(localStorageKey, JSON.stringify(state));
    }
  }

  createQueue(song: Song) {
    this.createListQueue([song]);
  }

  createListQueue(songs: Song[]) {
    this.mode = PlaybackMode.NORMAL;
    this._queue = [];
    songs.forEach(song => this._queue.push(song));
    this.queueSubject.next(this._queue.slice());
    this._currentIndex = 0;
    const firstSong = this._queue[0];
    if (firstSong.id !== this.currentSongSubject.value?.id) {
      this.clearCuePlaybackState();
      this.currentSongSubject.next(firstSong);
      this.audioPlayer.play(firstSong);
      this.playbackHistoryService.addSongToHistory(firstSong.id).subscribe();
      this.browserNotificationService.showSongNotification(firstSong);
    }
    this.storeState();
  }
}
