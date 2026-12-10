import {
  afterNextRender, Component, DestroyRef, ElementRef, EventEmitter, inject, Injector, Input, NgZone, OnDestroy, OnInit, Output, ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize} from 'rxjs';
import {ArtistSongs, Song} from '../../../domain/library.model';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../../common/unknown-song.pipe';
import {LibraryService} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from '../playlist/mobile-playlist-add-song.component';
import {MobilePanelId} from '../mobile-navigation.model';

@Component({
  imports: [
    CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport,
    ImageLoaderComponent, MobilePanelDirective, MobilePlaylistAddSongComponent, NoContentIndicatorComponent,
    TranslateModule, UnknownArtistPipe, UnknownSongPipe
  ],
  selector: 'pony-mobile-artist-likes',
  templateUrl: './mobile-artist-likes.component.html',
  styleUrls: ['./mobile-artist-likes.component.scss'],
})
export class MobileArtistLikesComponent implements OnInit, OnDestroy {

  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly ngZone = inject(NgZone);

  protected readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;

  @Input({required: true}) artistSongs!: ArtistSongs;
  @Input() songs: Song[] = [];
  @Input() likeCount = 0;
  @Input() actionSong: Song | undefined;
  @Input() returnFocusTo: HTMLButtonElement | undefined;

  @Output() actionSongChange = new EventEmitter<Song>();
  @Output() playRequested = new EventEmitter<Song>();
  @Output() switchQueueRequested = new EventEmitter<Song>();

  @ViewChild('backButton', {static: true})
  private backButton!: ElementRef<HTMLButtonElement>;

  protected readonly rowHeight = 52;
  protected currentSongId: string | undefined;
  protected favoritePending = false;

  constructor() {
    afterNextRender({write: () => this.ngZone.run(() => {
      this.mobileViewOverlayService.screenOpened(MobilePanelId.TOP_TRACKS);
      this.backButton.nativeElement.focus({preventScroll: true});
    })});
  }

  ngOnInit(): void {
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(song => {
      this.currentSongId = song?.id;
    });
  }

  ngOnDestroy(): void {
    this.mobileViewOverlayService.panelHidden(MobilePanelId.TOP_TRACKS);
    const trigger = this.returnFocusTo;
    if (trigger && this.element.nativeElement.contains(document.activeElement)) {
      requestAnimationFrame(() => {
        if (trigger.isConnected && document.activeElement === document.body) {
          trigger.focus({preventScroll: true});
        }
      });
    }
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
    request.pipe(finalize(() => {
      this.favoritePending = false;
      if (!this.destroyRef.destroyed) {
        afterNextRender({
          mixedReadWrite: () => {
            if (!this.element.nativeElement.contains(document.activeElement)) {
              this.backButton.nativeElement.focus({preventScroll: true});
            }
          },
        }, {injector: this.injector});
      }
    })).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTitle' : 'library.song.likeNotificationTitle'),
        this.translateService.instant(
          liked ? 'library.song.unlikeNotificationTextFailure' : 'library.song.likeNotificationTextFailure'),
      ),
    });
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
