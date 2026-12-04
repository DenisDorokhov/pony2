import {Component, DestroyRef, inject, OnInit, signal} from '@angular/core';
import {NativeAudio, PlaybackStateEvent, QueueItem, QueueState} from '@capgo/capacitor-native-audio';
import {firstValueFrom} from 'rxjs';
import {Song} from '../../../domain/library.model';
import {LibraryService} from '../../../service/library.service';
import {TokenStorageService} from '../../../service/token-storage.service';
import {androidPrototypeServer} from '../../../utils/android-prototype.utils';

@Component({
  selector: 'pony-android-playback-prototype',
  templateUrl: './android-playback-prototype.component.html',
  host: {
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class AndroidPlaybackPrototypeComponent implements OnInit {

  private readonly library = inject(LibraryService);
  private readonly tokenStorage = inject(TokenStorageService);
  private readonly destroyRef = inject(DestroyRef);
  private snapshotVersion = 0;

  protected readonly server = androidPrototypeServer;
  protected readonly queue = signal<QueueState | undefined>(undefined);
  protected readonly playback = signal<PlaybackStateEvent | undefined>(undefined);
  protected readonly position = signal(0);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected songs: Song[] = [];

  async ngOnInit(): Promise<void> {
    try {
      const listeners = [
        NativeAudio.addListener('queueChange', () => void this.refresh()),
        NativeAudio.addListener('playbackState', () => void this.refresh()),
        NativeAudio.addListener('progress', event => {
          if (event.assetId === this.queue()?.assetId) {
            this.position.set(event.position);
          }
        }),
      ];
      await Promise.all(listeners.map(async listener => {
        const handle = await listener;
        if (this.destroyRef.destroyed) {
          await handle.remove();
        } else {
          this.destroyRef.onDestroy(() => void handle.remove());
        }
      }));
      await this.refresh();
    } catch {
      this.error.set('Could not connect to the Android audio plugin.');
    }
  }

  protected onVisibilityChange(): void {
    if (!document.hidden) {
      void this.refresh();
    }
  }

  protected async refresh(): Promise<void> {
    const version = ++this.snapshotVersion;
    try {
      const [queue, playback] = await Promise.all([NativeAudio.getQueueState(), NativeAudio.getPlaybackState()]);
      if (version === this.snapshotVersion) {
        this.queue.set(queue);
        this.playback.set(playback.assetId === queue.assetId ? playback : undefined);
        this.position.set(this.playback()?.currentTime ?? 0);
      }
    } catch {
      if (version === this.snapshotVersion) {
        this.error.set('Could not read the Android playback state.');
      }
    }
  }

  protected async start(includeArtwork: boolean): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const token = this.tokenStorage.staticToken;
      if (!token) {
        this.error.set('Sign in again to stream tracks from Pony.');
        return;
      }
      const candidates = await firstValueFrom(this.library.getRandomSongs({count: 20, genreIds: []}));
      const uniqueSongs = new Map(candidates.map(song => [song.id, song]));
      this.songs = [...uniqueSongs.values()]
        .filter(song => song.duration > 0)
        .sort((a, b) => a.duration - b.duration)
        .slice(0, 3);
      if (this.songs.length < 2) {
        this.error.set('The server needs at least two playable tracks for this test.');
        return;
      }
      await NativeAudio.configure({showNotification: true, backgroundPlayback: true});
      await NativeAudio.setRepeatMode({mode: 'all'});
      const sessionId = crypto.randomUUID();
      await NativeAudio.setQueue({
        items: this.songs.map((song, index) => this.queueItem(song, `${sessionId}-${index}`, token, includeArtwork)),
        autoPlay: true,
      });
    } catch {
      this.error.set('Could not start the test queue. Check that Pony is reachable and the tracks are available.');
    } finally {
      await this.refresh();
      this.busy.set(false);
    }
  }

  private queueItem(song: Song, assetId: string, token: string, includeArtwork: boolean): QueueItem {
    const artworkPath = song.album.smallArtworkUrl;
    const artwork = includeArtwork && artworkPath ? new URL(artworkPath, this.server) : undefined;
    artwork?.searchParams.set('apiKey', token);
    return {
      assetId,
      assetPath: new URL(song.audioUrl, this.server).href,
      isUrl: true,
      headers: {Cookie: `pony2.staticToken=${token}`},
      notificationMetadata: {
        title: song.name ?? 'Unknown track',
        artist: song.artistName ?? 'Unknown artist',
        album: song.album.name ?? 'Unknown album',
        artworkUrl: artwork?.href,
      },
    };
  }

  protected async seekNearEnd(): Promise<void> {
    const playback = this.playback();
    const duration = playback?.duration ?? 0;
    if (playback?.assetId && duration > 10) {
      this.error.set('');
      try {
        await NativeAudio.setCurrentTime({assetId: playback.assetId, time: duration - 10});
        await this.refresh();
      } catch {
        this.error.set('Could not seek in the current track.');
      }
    }
  }

  protected async stop(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const queue = await NativeAudio.getQueueState();
      await NativeAudio.clearQueue();
      const playback = await NativeAudio.getPlaybackState();
      if (playback.assetId) {
        await NativeAudio.stop({assetId: playback.assetId});
      }
      for (const assetId of queue.assetIds) {
        const asset = {assetId, assetPath: ''};
        if ((await NativeAudio.isPreloaded(asset)).found) {
          await NativeAudio.unload(asset);
        }
      }
      this.songs = [];
    } catch {
      this.error.set('Could not stop the Android test queue.');
    } finally {
      await this.refresh();
      this.busy.set(false);
    }
  }
}
