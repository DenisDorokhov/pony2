import {Location} from '@angular/common';
import {DestroyRef, inject, Injectable, NgZone, OnDestroy} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationEnd, Router} from '@angular/router';
import {PluginListenerHandle} from '@capacitor/core';
import {BehaviorSubject, defer, distinctUntilChanged, filter, map, Observable, take} from 'rxjs';
import {MobilePanelId, readMobileNavigationState} from '../../component/mobile/mobile-navigation.model';
import {Album, Artist, Song} from '../../domain/library.model';
import {PlaybackEvent, PlaybackState} from '../audio-player.service';
import {AuthenticationService} from '../authentication.service';
import {PlaybackMode, PlaybackService} from '../playback.service';
import {NativePlaybackCommand, NativePlaybackState, playbackSong, ponyPlayback} from './plugin/pony-playback.plugin';

interface QueueSelection {
  action: 'switchQueue';
  queue: Song[];
  index: number;
  play: boolean;
}

type PendingCommand = Exclude<NativePlaybackCommand, {action: 'switchQueue'}> | QueueSelection;

const QUEUE_CHUNK_SIZE = 64;

interface PlaybackSnapshot {
  queue: Song[];
  occurrenceIds: string[];
  currentIndex: number;
  mode: PlaybackMode;
  event: PlaybackEvent;
}

function emptySnapshot(): PlaybackSnapshot {
  return {
    queue: [], occurrenceIds: [], currentIndex: -1, mode: PlaybackMode.NORMAL,
    event: new PlaybackEvent(PlaybackState.STOPPED),
  };
}

function unsupportedCueControl(): never {
  throw new Error('Cue and A–B loop are only available on desktop.');
}

@Injectable()
export class NativePlaybackService implements PlaybackService, OnDestroy {

  readonly observeCuePlaybackState = unsupportedCueControl;
  readonly playOrStopAtCue = unsupportedCueControl;
  readonly setCueProgress = unsupportedCueControl;
  readonly setLoopEndProgress = unsupportedCueControl;
  readonly clearLoopOrCue = unsupportedCueControl;
  readonly clearCueAndLoop = unsupportedCueControl;

  private readonly ngZone = inject(NgZone);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly snapshot = new BehaviorSubject<PlaybackSnapshot>(emptySnapshot());
  private readonly pendingCommands: PendingCommand[] = [];
  private sending: Promise<void> | undefined;
  private transfer: {id: string; queue: Song[]} | undefined;
  private listener: Promise<PluginListenerHandle> | undefined;
  private attachment: Promise<void> | undefined;

  constructor() {
    const cardListener = ponyPlayback.addListener('openPlayback', () => this.ngZone.run(() => {
      if (this.router.navigated && !this.router.currentNavigation()) {
        this.openPlayer();
      } else {
        this.router.events.pipe(
          filter(event => event instanceof NavigationEnd),
          take(1),
          takeUntilDestroyed(this.destroyRef),
        ).subscribe(() => this.openPlayer());
      }
    }));
    this.destroyRef.onDestroy(() => void cardListener.then(handle => handle.remove()));
    this.authenticationService.observeAuthentication().pipe(
      map(user => user?.id),
      distinctUntilChanged(),
      takeUntilDestroyed(),
    ).subscribe(() => {
      this.detach();
      this.snapshot.next(emptySnapshot());
    });
  }

  private openPlayer(): void {
    if (!this.router.url.startsWith('/library/m')) {
      return;
    }
    const url = this.router.parseUrl(this.router.url);
    const fragments = url.fragment?.split('/') ?? [];
    const navigation = this.router.lastSuccessfulNavigation();
    const depth = readMobileNavigationState(navigation?.extras.state).mobileOverlayDepth ?? 0;
    const playerIndex = fragments.indexOf(MobilePanelId.PLAYER);
    if (playerIndex >= 0) {
      if (fragments[playerIndex + 1] === MobilePanelId.PLAYER_SONG_ACTIONS ||
        fragments[playerIndex + 1] === MobilePanelId.PLAYER_PLAYLIST) {
        const steps = fragments.length - playerIndex - 1;
        if (navigation?.previousNavigation && depth >= steps && depth <= fragments.length) {
          this.location.historyGo(-steps);
        } else {
          url.fragment = fragments.slice(0, playerIndex + 1).join('/');
          void this.router.navigateByUrl(url, {replaceUrl: true, state: {...navigation?.extras.state, mobileOverlayDepth: 0}});
        }
      }
      return;
    }
    // A restored URL can still name a song menu whose selection was lost with the WebView.
    const replaceUrl = fragments.length > 0 && (depth === 0 || depth > fragments.length);
    url.fragment = replaceUrl ? MobilePanelId.PLAYER : [...fragments, MobilePanelId.PLAYER].join('/');
    this.router.navigateByUrl(url, {
      replaceUrl,
      state: {...navigation?.extras.state, mobileOverlayDepth: replaceUrl ? 0 : depth + 1},
    });
  }

  ngOnDestroy(): void {
    this.detach();
  }

  private detach(): void {
    this.pendingCommands.length = 0;
    this.transfer = undefined;
    this.sending = undefined;
    this.listener?.then(handle => handle.remove()).catch(error => console.warn('Could not remove playback listener.', error));
    this.listener = undefined;
    this.attachment = undefined;
  }

  restoreQueueState(): Observable<void> {
    // Reattach after reconnect so Android can finish a deferred queue without adding another listener.
    return defer(() => this.attachment ? ponyPlayback.attach() : this.attach());
  }

  private attach(): Promise<void> {
    if (!this.attachment) {
      const listener = ponyPlayback.addListener('playbackState', state => {
        if (this.listener === listener) {
          this.ngZone.run(() => this.applyState(state));
        }
      });
      this.listener = listener;
      this.attachment = listener.then(() => {
        if (this.listener === listener) {
          return ponyPlayback.attach();
        }
        return undefined;
      }).catch(error => {
        if (this.listener === listener) {
          this.detach();
        }
        throw error;
      });
    }
    return this.attachment;
  }

  private applyState(state: NativePlaybackState): void {
    let {queue, occurrenceIds} = this.snapshot.value;
    if (state.acceptedQueue) {
      if (state.acceptedQueue.id !== this.transfer?.id || state.acceptedQueue.occurrenceIds.length !== this.transfer.queue.length) {
        void ponyPlayback.attach().catch(error => console.warn('Could not refresh the playback queue.', error));
        return;
      }
      queue = this.transfer.queue;
      occurrenceIds = state.acceptedQueue.occurrenceIds;
    } else if (state.queue) {
      const songs = new Map(occurrenceIds.map((id, index) => [id, queue[index]]));
      occurrenceIds = state.queue.map(entry => entry.occurrenceId);
      queue = state.queue.map(({occurrenceId, details}) => songs.get(occurrenceId) ??
        new Song(details.song, new Album(details.albumDetails.album, new Artist(details.albumDetails.artist))));
    }
    const progress = state.durationMs > 0 ? Math.max(0, Math.min(1, state.positionMs / state.durationMs)) : undefined;
    this.snapshot.next({
      queue, occurrenceIds, currentIndex: state.currentIndex, mode: state.mode,
      event: new PlaybackEvent(state.state, queue[state.currentIndex], progress),
    });
  }

  private command(command: PendingCommand): void {
    this.pendingCommands.push(command);
    if (this.pendingCommands.length === 1) {
      // Artist Shuffle and Radio set Normal, replace the queue and set the target mode synchronously.
      queueMicrotask(() => this.sendCommands());
    }
  }

  private sendCommands(): void {
    const commands = this.pendingCommands.splice(0);
    if (!commands.length) {
      return;
    }
    const attachment = this.attach();
    // Keep later commands behind all chunks of a queue replacement.
    this.sending = this.ngZone.runOutsideAngular(() => (this.sending ?? attachment)
      .then(() => this.attachment === attachment ? this.sendBatch(commands, attachment) : undefined)
      .catch(error => console.warn('Android playback command failed.', error)));
  }

  private sendBatch(commands: PendingCommand[], attachment: Promise<void>): Promise<void> {
    if (commands.length === 1 && commands[0].action === 'switchQueue') {
      // Check the confirmed order after earlier edits and rapid taps have reached the player.
      if (this.canPlayFromQueue(commands[0])) {
        return ponyPlayback.command({commands: [{
          action: 'play', occurrenceId: this.snapshot.value.occurrenceIds[commands[0].index],
        }]});
      }
      if (commands[0].queue.length > QUEUE_CHUNK_SIZE) {
        return this.sendQueue(commands[0], attachment);
      }
    }
    return ponyPlayback.command({commands: commands.map(command => {
      if (command.action !== 'switchQueue') {
        return command;
      }
      const {queue, ...selection} = command;
      return {...selection, songs: queue.map(playbackSong)};
    })});
  }

  private canPlayFromQueue({play, queue, index}: QueueSelection): boolean {
    return play && !!queue[index] && this.mode !== PlaybackMode.SHUFFLE && this.mode !== PlaybackMode.RADIO &&
      queue.length === this.snapshot.value.queue.length &&
      queue.every((song, i) => this.matchesQueueSong(song, this.snapshot.value.queue[i]));
  }

  private matchesQueueSong(song: Song, queued: Song): boolean {
    return song === queued || (
      song.id === queued.id && song.updateDate?.getTime() === queued.updateDate?.getTime() &&
      song.name === queued.name && song.artistName === queued.artistName && song.genreId === queued.genreId &&
      song.album.id === queued.album.id && song.album.updateDate?.getTime() === queued.album.updateDate?.getTime() &&
      song.album.artworkId === queued.album.artworkId &&
      song.album.artist.id === queued.album.artist.id &&
      song.album.artist.updateDate?.getTime() === queued.album.artist.updateDate?.getTime()
    );
  }

  private async sendQueue({queue, index, play}: QueueSelection, attachment: Promise<void>): Promise<void> {
    const id = crypto.randomUUID();
    this.transfer = {id, queue};
    try {
      for (let offset = 0; offset < queue.length && this.attachment === attachment; offset += QUEUE_CHUNK_SIZE) {
        await ponyPlayback.command({commands: [{
          action: 'switchQueue', index, play, transfer: {id, offset, total: queue.length},
          songs: queue.slice(offset, offset + QUEUE_CHUNK_SIZE).map(playbackSong),
        }]});
      }
    } finally {
      if (this.transfer?.id === id) {
        this.transfer = undefined;
      }
    }
  }

  get lastPlaybackEvent(): PlaybackEvent {
    return this.snapshot.value.event;
  }

  get currentSongIndex(): number {
    return this.snapshot.value.currentIndex;
  }

  get currentSong(): Song | undefined {
    return this.lastPlaybackEvent.song;
  }

  get currentPlaybackState(): PlaybackState {
    return this.lastPlaybackEvent.state;
  }

  get mode(): PlaybackMode {
    return this.snapshot.value.mode;
  }

  set mode(mode: PlaybackMode) {
    this.command({action: 'setMode', mode});
  }

  observeMode(): Observable<PlaybackMode> {
    return this.snapshot.pipe(map(snapshot => snapshot.mode), distinctUntilChanged());
  }

  observeQueue(): Observable<Song[]> {
    return this.snapshot.pipe(map(snapshot => snapshot.queue), distinctUntilChanged());
  }

  observeCurrentSong(): Observable<Song | undefined> {
    return this.snapshot.pipe(map(snapshot => snapshot.event.song), distinctUntilChanged());
  }

  observePlaybackEvent(): Observable<PlaybackEvent> {
    return this.snapshot.pipe(map(snapshot => snapshot.event), distinctUntilChanged((first, second) =>
      first.state === second.state && first.song === second.song && first.progress === second.progress));
  }

  switchQueue(queue: Song[], switchToIndex: number, play = true): void {
    this.command({action: 'switchQueue', queue: queue.slice(), index: switchToIndex, play});
  }

  removeFromQueue(index: number): Song {
    this.command({action: 'removeFromQueue', occurrenceId: this.snapshot.value.occurrenceIds[index]});
    return this.snapshot.value.queue[index];
  }

  moveInQueue(fromIndex: number, toIndex: number): Song {
    this.command({
      action: 'moveInQueue',
      occurrenceId: this.snapshot.value.occurrenceIds[fromIndex],
      targetOccurrenceId: this.snapshot.value.occurrenceIds[toIndex],
    });
    return this.snapshot.value.queue[fromIndex];
  }

  addToQueue(song: Song): void {
    this.addListToQueue([song]);
  }

  addListToQueue(songs: Song[]): void {
    this.command({action: 'addListToQueue', songs: songs.map(playbackSong)});
  }

  switchListQueueTail(songs: Song[], startIndex = 0): void {
    this.command({action: 'switchListQueueTail', songs: songs.map(playbackSong), startIndex});
  }

  playNext(song: Song): void {
    this.playListNext([song]);
  }

  playListNext(songs: Song[]): void {
    this.command({action: 'playListNext', songs: songs.map(playbackSong)});
  }

  play(index: number): void {
    this.command({action: 'play', occurrenceId: this.snapshot.value.occurrenceIds[index]});
  }

  playOrPause(): void {
    this.command({action: 'playOrPause'});
  }

  seek(progress: number): void {
    this.command({action: 'seek', progress});
  }

  hasPreviousSong(): boolean {
    return this.mode === PlaybackMode.NORMAL || this.mode === PlaybackMode.SHUFFLE || this.mode === PlaybackMode.RADIO ?
      this.currentSongIndex > 0 && this.snapshot.value.queue.length > 0 : this.snapshot.value.queue.length > 0;
  }

  rewindToBeginningOrSwitchToPreviousSong(): Song | undefined {
    this.command({action: 'rewindToBeginningOrSwitchToPreviousSong'});
    if (this.currentPlaybackState === PlaybackState.ENDED) {
      return this.currentSong;
    }
    if (this.currentPlaybackState === PlaybackState.PLAYING || this.currentPlaybackState === PlaybackState.PAUSED) {
      if (!this.hasPreviousSong() || (this.mode === PlaybackMode.REPEAT_ONE && this.currentSongIndex === 0) ||
        (this.lastPlaybackEvent.progress ?? 0) * (this.currentSong?.duration ?? 0) > 3) {
        return this.currentSong;
      }
    }
    if (this.currentSongIndex === 0 && this.mode === PlaybackMode.REPEAT_ALL) {
      return this.snapshot.value.queue.at(-1);
    }
    return this.snapshot.value.queue[this.currentSongIndex - 1];
  }

  hasNextSong(): boolean {
    return this.mode === PlaybackMode.REPEAT_ONE || this.mode === PlaybackMode.REPEAT_ALL ?
      this.snapshot.value.queue.length > 0 : this.currentSongIndex + 1 < this.snapshot.value.queue.length;
  }

  switchToNextSong(): Song | undefined {
    this.command({action: 'switchToNextSong'});
    if (this.mode === PlaybackMode.REPEAT_ONE) {
      return this.currentSong;
    }
    if (this.mode === PlaybackMode.REPEAT_ALL && this.currentSongIndex === this.snapshot.value.queue.length - 1) {
      return this.snapshot.value.queue[0];
    }
    return this.snapshot.value.queue[this.currentSongIndex + 1];
  }

  createQueue(song: Song): void {
    this.createListQueue([song]);
  }

  createListQueue(songs: Song[]): void {
    this.command({action: 'createListQueue', songs: songs.map(playbackSong)});
  }
}
