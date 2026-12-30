import {
  afterNextRender, Component, DestroyRef, ElementRef, EventEmitter, inject, Input, NgZone, OnDestroy, OnInit, Output, ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, Subscription, takeUntil, timer} from 'rxjs';
import {ArtistSongs, Song} from '../../../domain/library.model';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../../common/unknown-song.pipe';
import {PlaybackState} from '../../../service/audio-player.service';
import {LibraryService} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobileActionArtworkComponent} from '../mobile-action-artwork.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from '../playlist/mobile-playlist-add-song.component';
import {MobilePanelId} from '../mobile-navigation.model';

@Component({
  imports: [
    CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport,
    ImageLoaderComponent, MobileActionArtworkComponent, MobilePanelDirective, MobilePlaylistAddSongComponent, NoContentIndicatorComponent,
    TranslateModule, UnknownArtistPipe, UnknownSongPipe
  ],
  selector: 'pony-mobile-artist-likes',
  templateUrl: './mobile-artist-likes.component.html',
  styleUrls: ['./mobile-artist-likes.component.scss'],
})
export class MobileArtistLikesComponent implements OnInit, OnDestroy {

  @Input({required: true}) artistSongs!: ArtistSongs;
  @Input() songs: Song[] = [];
  @Input() likeCount = 0;
  @Input() actionSong: Song | undefined;

  @Output() actionSongChange = new EventEmitter<Song>();
  @Output() playRequested = new EventEmitter<Song>();
  @Output() switchQueueRequested = new EventEmitter<Song>();

  protected readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly rowHeight = 52;
  protected currentSongId: string | undefined;
  protected songPress: {x: number; y: number; timer: Subscription; triggered: boolean} | undefined;
  protected isPlaying = false;
  protected favoritePending = false;

  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly ngZone = inject(NgZone);
  @ViewChild(CdkVirtualScrollViewport) private viewport?: CdkVirtualScrollViewport;

  constructor() {
    afterNextRender(() => {
      this.ngZone.run(() => this.mobileViewOverlayService.screenOpened(MobilePanelId.TOP_TRACKS));
      this.scrollToCurrentSong();
    });
  }

  private scrollToCurrentSong(): void {
    const index = this.songs.findIndex(song => song.id === this.currentSongId);
    if (this.viewport && index >= 0) {
      const offset = this.viewport.measureViewportOffset() + (index + 0.5) * this.rowHeight -
        this.viewport.scrollable.measureViewportSize('vertical') / 2;
      this.viewport.scrollToOffset(offset);
      this.viewport.checkViewportSize();
    }
  }

  ngOnInit(): void {
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(song => {
      this.currentSongId = song?.id;
    });
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      this.isPlaying = event.state === PlaybackState.PLAYING;
    });
  }

  ngOnDestroy(): void {
    this.mobileViewOverlayService.panelHidden(MobilePanelId.TOP_TRACKS);
  }

  protected trackBySong(_: number, song: Song): string {
    return song.id;
  }

  protected playOrPause(song: Song): void {
    if (this.currentSongId === song.id) {
      this.playbackService.playOrPause();
    } else {
      this.playRequested.emit(song);
    }
  }

  protected isTopTrack(song: Song): boolean {
    return this.libraryService.isTopTrack(song);
  }

  protected toggleFavorite(song: Song, liked: boolean): void {
    if (this.favoritePending) {
      return;
    }
    this.favoritePending = true;
    const request = liked ? this.playlistService.unlikeSong(song.id) : this.playlistService.likeSong(song.id);
    request.pipe(finalize(() => this.favoritePending = false)).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTitle' : 'library.song.likeNotificationTitle'),
        this.translateService.instant(
          liked ? 'library.song.unlikeNotificationTextFailure' : 'library.song.likeNotificationTextFailure'),
      ),
    });
  }

  protected startSongPress(event: TouchEvent, index: number): void {
    this.cancelSongPress();
    if (event.touches.length !== 1 || !this.viewport) {
      return;
    }
    const song = this.songs[index];
    this.songPress = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      triggered: false,
      timer: timer(500).pipe(
        takeUntil(this.viewport.scrollable.elementScrolled()),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => {
        if (this.songPress && this.songs[index] === song) {
          this.songPress.triggered = true;
          this.showSongActions(song);
        }
      }),
    };
  }

  protected moveSongPress(event: TouchEvent): void {
    if (!this.songPress || this.songPress.triggered) {
      return;
    }
    if (event.touches.length !== 1 ||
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
  }

  protected async showSongActions(song: Song): Promise<void> {
    if (await this.mobileViewOverlayService.show(MobilePanelId.TOP_TRACK_ACTIONS)) {
      this.actionSongChange.emit(song);
    }
  }

  protected playNext(song: Song): void {
    this.playbackService.playNext(song);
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
}
