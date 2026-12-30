import {
  afterNextRender, AfterViewInit, ChangeDetectorRef, Component, DestroyRef, ElementRef, inject, Injector, OnDestroy, OnInit,
  ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CdkDrag, CdkDragDrop, CdkDropList, moveItemInArray} from '@angular/cdk/drag-drop';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {NgbActiveOffcanvas} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, Subscription, take, takeUntil, timer} from 'rxjs';
import {Song} from '../../domain/library.model';
import {UnknownArtistPipe} from '../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../common/unknown-song.pipe';
import {PlaybackState} from '../../service/audio-player.service';
import {LibraryService} from '../../service/library.service';
import {MobileViewOverlayService} from '../../service/mobile/mobile-view-overlay.service';
import {NotificationService} from '../../service/notification.service';
import {PlaybackMode, PlaybackService} from '../../service/playback.service';
import {PlaylistService} from '../../service/playlist.service';
import {formatDuration} from '../../utils/format.utils';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {NoContentIndicatorComponent} from '../common/no-content-indicator.component';
import {MobileActionArtworkComponent} from './mobile-action-artwork.component';
import {MobilePanelDirective} from './mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from './playlist/mobile-playlist-add-song.component';
import {MobilePanelId} from './mobile-navigation.model';

const TOUCH_DRAG_DELAY = 250;

@Component({
  imports: [
    CdkDrag, CdkDropList, CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport,
    ImageLoaderComponent, MobileActionArtworkComponent, MobilePanelDirective, MobilePlaylistAddSongComponent, NoContentIndicatorComponent,
    TranslateModule, UnknownArtistPipe, UnknownSongPipe,
  ],
  selector: 'pony-mobile-queue',
  templateUrl: './mobile-queue.component.html',
  styleUrl: './mobile-queue.component.scss',
  host: {
    '(window:resize)': 'scheduleVisibilityCheck()',
    '(document:visibilitychange)': 'onVisibilityChange()',
  },
})
export class MobileQueueComponent implements OnInit, AfterViewInit, OnDestroy {

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly rowHeight = 52;
  protected readonly dragDelay = {touch: TOUCH_DRAG_DELAY, mouse: 0};
  protected readonly pendingFavorites = new Map<string, boolean>();
  protected readonly PlaybackMode = PlaybackMode;
  protected playbackMode: PlaybackMode;
  protected queue: Song[] = [];
  protected originalIndices: number[] | undefined;
  protected songActions: {song: Song; index: number} | undefined;
  protected songPress: {x: number; y: number; timer: Subscription; triggered: boolean} | undefined;
  protected duration = '';
  protected currentSongVisible = false;

  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly libraryService = inject(LibraryService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  @ViewChild(CdkVirtualScrollViewport) private viewport!: CdkVirtualScrollViewport;
  @ViewChild('scroller') private scroller!: ElementRef<HTMLElement>;

  private scrollFrame: number | undefined;
  private resumeScrollFrame: number | undefined;
  private drag: {queue: Song[]; index: number} | undefined;
  private state = PlaybackState.STOPPED;
  private favoriteIds = new Set<string>();

  constructor() {
    this.playbackMode = this.playbackService.mode;
  }

  protected get currentIndex(): number {
    const index = this.playbackService.currentSongIndex;
    if (this.originalIndices) {
      return this.originalIndices.indexOf(index);
    }
    return index < this.queue.length ? index : -1;
  }

  protected get isPlaying(): boolean {
    return this.state === PlaybackState.PLAYING;
  }

  ngOnInit(): void {
    this.playbackService.observeQueue().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(queue => {
      this.originalIndices = undefined;
      this.queue = queue;
      this.duration = formatDuration(queue.reduce((total, song) => total + song.duration, 0), this.translateService, 'compact');
      this.scheduleVisibilityCheck();
    });
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.scheduleVisibilityCheck());
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(event => this.state = event.state);
    this.playbackService.observeMode().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(mode => this.playbackMode = mode);
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlist => {
      this.favoriteIds = new Set(playlist?.songs.map(entry => entry.song.id));
    });
  }

  ngAfterViewInit(): void {
    afterNextRender(() => {
      this.scrollToCurrentSong();
      this.changeDetectorRef.markForCheck();
    }, {injector: this.injector});
  }

  ngOnDestroy(): void {
    if (this.scrollFrame !== undefined) {
      cancelAnimationFrame(this.scrollFrame);
    }
    if (this.resumeScrollFrame !== undefined) {
      cancelAnimationFrame(this.resumeScrollFrame);
    }
  }

  protected selectPlaybackMode(mode: PlaybackMode, panel: NgbActiveOffcanvas): void {
    this.playbackService.mode = mode;
    panel.close();
  }

  protected startSongPress(event: TouchEvent, index: number): void {
    this.cancelSongPress();
    if (event.touches.length !== 1 || this.drag) {
      return;
    }
    const song = this.queue[index];
    this.songPress = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      triggered: false,
      timer: timer(500).pipe(
        takeUntil(this.viewport.scrollable.elementScrolled()),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => {
        if (this.songPress && this.queue[index] === song) {
          this.songPress.triggered = true;
          // CDK reads the delay on movement, even for a touch it already accepted.
          this.dragDelay.touch = Infinity;
          this.showSongActions(song, index);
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

  protected async showSongActions(song: Song, index: number): Promise<void> {
    if (await this.mobileViewOverlayService.show(MobilePanelId.QUEUE_SONG_ACTIONS)) {
      this.songActions = {song, index};
    }
  }

  protected onVisibilityChange(): void {
    if (!document.hidden && this.originalIndices) {
      this.playbackService.observeQueue().pipe(take(1)).subscribe(queue => {
        this.originalIndices = undefined;
        this.queue = queue;
        this.scheduleVisibilityCheck();
      });
    }
  }

  protected scheduleVisibilityCheck(): void {
    if (this.scrollFrame !== undefined) {
      return;
    }
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = undefined;
      this.viewport.checkViewportSize();
      this.updateCurrentSongVisibility();
    });
  }

  protected showCurrentSong(): void {
    if (this.resumeScrollFrame !== undefined) {
      return;
    }
    const scroller = this.scroller.nativeElement;
    scroller.classList.add('scroll-paused');
    // Let the browser render with overflow disabled so it stops the active fling.
    this.resumeScrollFrame = requestAnimationFrame(() => {
      this.resumeScrollFrame = requestAnimationFrame(() => {
        this.resumeScrollFrame = undefined;
        scroller.classList.remove('scroll-paused');
        this.scrollToCurrentSong();
      });
    });
  }

  private scrollToCurrentSong(): void {
    if (this.currentIndex >= 0) {
      const offset = this.viewport.measureViewportOffset() +
        (this.currentIndex + 0.5) * this.rowHeight -
        this.scroller.nativeElement.clientHeight / 2;
      this.viewport.scrollToOffset(offset);
      this.viewport.checkViewportSize();
    }
    this.updateCurrentSongVisibility();
  }

  protected updateCurrentSongVisibility(): void {
    const index = this.currentIndex;
    const rowTop = this.viewport.measureViewportOffset() + index * this.rowHeight;
    const offset = this.scroller.nativeElement.scrollTop;
    this.currentSongVisible = index >= 0 &&
      rowTop + this.rowHeight > offset && rowTop < offset + this.viewport.getViewportSize();
  }

  protected trackByPosition(index: number): number {
    return index;
  }

  protected playOrPause(index: number): void {
    if (this.currentIndex === index) {
      this.playbackService.playOrPause();
    } else {
      this.playbackService.play(this.originalIndices?.[index] ?? index);
    }
  }

  protected isTopTrack(song: Song): boolean {
    return this.libraryService.isTopTrack(song);
  }

  protected isFavorite(song: Song): boolean {
    return this.pendingFavorites.get(song.id) ?? this.favoriteIds.has(song.id);
  }

  protected toggleFavorite(song: Song): void {
    if (this.pendingFavorites.has(song.id)) {
      return;
    }
    const liked = this.favoriteIds.has(song.id);
    this.pendingFavorites.set(song.id, !liked);
    const request = liked ? this.playlistService.unlikeSong(song.id) : this.playlistService.likeSong(song.id);
    request.pipe(finalize(() => this.pendingFavorites.delete(song.id))).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTitle' : 'library.song.likeNotificationTitle'),
        this.translateService.instant(
          liked ? 'library.song.unlikeNotificationTextFailure' : 'library.song.likeNotificationTextFailure'
        ),
      ),
    });
  }

  protected playNext(song: Song): void {
    this.playbackService.playNext(song);
  }

  protected switchQueue(index: number): void {
    this.playbackService.switchListQueueTail(this.queue, index);
  }

  protected addToQueue(song: Song): void {
    this.playbackService.addToQueue(song);
  }

  protected createQueue(song: Song): void {
    this.playbackService.createQueue(song);
  }

  protected download(song: Song): void {
    this.libraryService.downloadSong(song.id);
  }

  protected removeSong(index: number): void {
    this.playbackService.removeFromQueue(this.originalIndices?.[index] ?? index);
  }

  protected startDrag(index: number): void {
    this.cancelSongPress();
    this.drag = {queue: this.queue, index};
  }

  protected dropSong(event: CdkDragDrop<Song[]>): void {
    const drag = this.drag;
    this.drag = undefined;
    if (drag?.queue === this.queue && event.isPointerOverContainer &&
      event.event.type !== 'touchcancel' && event.currentIndex !== event.previousIndex) {
      const toIndex = drag.index - event.previousIndex + event.currentIndex;
      this.originalIndices = this.queue.map((_, index) => index);
      moveItemInArray(this.originalIndices, drag.index, toIndex);
      this.queue = this.originalIndices.map(index => drag.queue[index]);
      this.scheduleVisibilityCheck();
      this.changeDetectorRef.detectChanges();
      this.playbackService.moveInQueue(drag.index, toIndex);
    }
  }

  protected onWheel(event: WheelEvent): void {
    if (this.drag) {
      event.preventDefault();
    }
  }
}
