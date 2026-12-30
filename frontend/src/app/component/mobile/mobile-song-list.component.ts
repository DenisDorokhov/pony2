import {
  afterNextRender, AfterRenderRef, Component, DestroyRef, EventEmitter, inject, Injector, Input, OnInit, Output, ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CdkDrag, CdkDragDrop, CdkDropList} from '@angular/cdk/drag-drop';
import {
  CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport
} from '@angular/cdk/scrolling';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, Subscription, takeUntil, timer} from 'rxjs';
import {PlaybackHistorySong, PlaylistSong, Song} from '../../domain/library.model';
import {UnknownAlbumPipe} from '../common/unknown-album.pipe';
import {UnknownArtistPipe} from '../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../common/unknown-song.pipe';
import {PlaybackState} from '../../service/audio-player.service';
import {LibraryService} from '../../service/library.service';
import {MobileViewOverlayService} from '../../service/mobile/mobile-view-overlay.service';
import {NotificationService} from '../../service/notification.service';
import {PlaybackService} from '../../service/playback.service';
import {PlaylistService} from '../../service/playlist.service';
import {formatTimeDifference} from '../../utils/format.utils';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {MobileActionArtworkComponent} from './mobile-action-artwork.component';
import {MobilePanelDirective} from './mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from './playlist/mobile-playlist-add-song.component';
import {MobilePanelId} from './mobile-navigation.model';

const TOUCH_DRAG_DELAY = 250;

@Component({
  imports: [
    CdkDrag, CdkDropList, CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport,
    ImageLoaderComponent, MobileActionArtworkComponent, MobilePanelDirective, MobilePlaylistAddSongComponent,
    TranslateModule, UnknownAlbumPipe, UnknownArtistPipe, UnknownSongPipe,
  ],
  selector: 'pony-mobile-song-list',
  templateUrl: './mobile-song-list.component.html',
  styleUrl: './mobile-song-list.component.scss',
})
export class MobileSongListComponent implements OnInit {

  @Input() entries: (PlaylistSong | PlaybackHistorySong)[] = [];
  @Input() active = true;
  @Input() showPlayedAt = false;
  @Input() longPressActions = false;
  @Input() reorderable = false;
  @Input() removable = false;
  @Input() saving = false;

  @Output() songRemoved = new EventEmitter<string>();
  @Output() songMoved = new EventEmitter<{from: number; to: number}>();
  @Output() scrolled = new EventEmitter<number>();

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly rowHeight = 52;
  protected readonly dragDelay = {touch: TOUCH_DRAG_DELAY, mouse: 0};
  protected readonly pendingFavorites = new Map<string, boolean>();
  protected currentSongId: string | undefined;
  protected isPlaying = false;
  protected actionEntry: PlaylistSong | PlaybackHistorySong | undefined;
  protected songPress: {x: number; y: number; timer: Subscription; triggered: boolean} | undefined;

  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly libraryService = inject(LibraryService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  @ViewChild(CdkVirtualScrollViewport, {static: true}) private viewport!: CdkVirtualScrollViewport;

  private scrollRestore: AfterRenderRef | undefined;
  private drag: {entries: (PlaylistSong | PlaybackHistorySong)[]; index: number} | undefined;
  private favoriteIds = new Set<string>();

  ngOnInit(): void {
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(song => {
      this.currentSongId = song?.id;
    });
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      this.isPlaying = event.state === PlaybackState.PLAYING;
    });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlist => {
      this.favoriteIds = new Set(playlist?.songs.map(entry => entry.song.id));
    });
  }

  restoreOffset(offset: number): void {
    this.scrollRestore?.destroy();
    this.scrollRestore = afterNextRender(() => {
      this.scrollRestore = undefined;
      this.viewport.scrollToOffset(offset);
      this.viewport.checkViewportSize();
    }, {injector: this.injector});
  }

  protected trackByEntry(_: number, entry: PlaylistSong | PlaybackHistorySong): string {
    return entry.id;
  }

  protected formatPlayedAt(entry: PlaybackHistorySong): string {
    return formatTimeDifference((Date.now() - entry.creationDate.getTime()) / 1000, this.translateService);
  }

  protected playOrPause(index: number): void {
    if (this.entries[index]?.song.id === this.currentSongId) {
      this.playbackService.playOrPause();
    } else {
      this.playbackService.switchQueue(this.entries.map(entry => entry.song), index);
    }
  }

  protected isTopTrack(song: Song): boolean {
    return this.libraryService.isTopTrack(song);
  }

  protected isFavorite(song: Song): boolean {
    return this.pendingFavorites.get(song.id) ?? this.favoriteIds.has(song.id);
  }

  protected toggleFavorite(song: Song): void {
    if (this.saving || this.pendingFavorites.has(song.id)) {
      return;
    }
    const liked = this.favoriteIds.has(song.id);
    this.pendingFavorites.set(song.id, !liked);
    const request = liked ? this.playlistService.unlikeSong(song.id) : this.playlistService.likeSong(song.id);
    request.pipe(finalize(() => this.pendingFavorites.delete(song.id))).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTitle' : 'library.song.likeNotificationTitle'),
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTextFailure' : 'library.song.likeNotificationTextFailure'),
      ),
    });
  }

  protected startSongPress(event: TouchEvent, index: number): void {
    if (!this.longPressActions) {
      return;
    }
    this.cancelSongPress();
    if (event.touches.length !== 1 || this.drag) {
      return;
    }
    const entry = this.entries[index];
    this.songPress = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      triggered: false,
      timer: timer(500).pipe(
        takeUntil(this.viewport.scrollable.elementScrolled()),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => {
        if (this.songPress && this.active && this.entries[index] === entry) {
          this.songPress.triggered = true;
          // CDK reads the delay on movement, even for a touch it already accepted.
          this.dragDelay.touch = Infinity;
          this.showSongActions(entry);
        }
      }),
    };
  }

  protected moveSongPress(event: TouchEvent): void {
    if (!this.songPress) {
      return;
    }
    if (this.songPress.triggered) {
      if (event.cancelable) {
        event.preventDefault();
      }
    } else if (event.touches.length !== 1 ||
        Math.hypot(event.touches[0].clientX - this.songPress.x, event.touches[0].clientY - this.songPress.y) > 10) {
      this.cancelSongPress();
    }
  }

  protected endSongPress(event: TouchEvent): void {
    if (this.songPress?.triggered) {
      event.preventDefault();
    }
    this.cancelSongPress();
  }

  protected cancelSongPress(): void {
    this.songPress?.timer.unsubscribe();
    this.songPress = undefined;
    this.dragDelay.touch = TOUCH_DRAG_DELAY;
  }

  protected async showSongActions(entry: PlaylistSong | PlaybackHistorySong): Promise<void> {
    if (await this.mobileViewOverlayService.show(MobilePanelId.LIST_SONG_ACTIONS)) {
      this.actionEntry = entry;
    }
  }

  protected playNext(song: Song): void {
    this.playbackService.playNext(song);
  }

  protected addToQueue(song: Song): void {
    this.playbackService.addToQueue(song);
  }

  protected switchQueue(entryId: string): void {
    const index = this.entries.findIndex(entry => entry.id === entryId);
    if (index >= 0) {
      this.playbackService.switchListQueueTail(this.entries.map(entry => entry.song), index);
    }
  }

  protected createQueue(song: Song): void {
    this.playbackService.createQueue(song);
  }

  protected download(song: Song): void {
    this.libraryService.downloadSong(song.id);
  }

  protected startDrag(index: number): void {
    this.cancelSongPress();
    this.drag = {entries: this.entries, index};
  }

  protected dropSong(event: CdkDragDrop<(PlaylistSong | PlaybackHistorySong)[]>): void {
    const drag = this.drag;
    this.drag = undefined;
    if (drag?.entries === this.entries && this.reorderable && !this.saving && !this.pendingFavorites.size &&
      event.isPointerOverContainer && event.event.type !== 'touchcancel' && event.currentIndex !== event.previousIndex) {
      const to = drag.index - event.previousIndex + event.currentIndex;
      this.songMoved.emit({from: drag.index, to});
    }
  }

  protected onWheel(event: WheelEvent): void {
    if (this.drag) {
      event.preventDefault();
    }
  }
}
