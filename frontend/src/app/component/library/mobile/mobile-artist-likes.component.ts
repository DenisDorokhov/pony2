import {
  afterNextRender, Component, DestroyRef, ElementRef, EventEmitter, inject, Injector, Input, OnInit, Output, ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize} from 'rxjs';
import {ArtistSongs, Song} from '../../../domain/library.model';
import {UnknownArtistPipe} from '../../../pipe/unknown-artist.pipe';
import {UnknownSongPipe} from '../../../pipe/unknown-song.pipe';
import {LibraryService} from '../../../service/library.service';
import {MobileOverlayService} from '../../../service/mobile-overlay.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobilePanelDirective} from './mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from './mobile-playlist-add-song.component';
import {MobileTouchPressDirective} from './mobile-touch-press.directive';

@Component({
  imports: [
    CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport,
    ImageLoaderComponent, MobilePanelDirective, MobilePlaylistAddSongComponent, MobileTouchPressDirective, NoContentIndicatorComponent,
    TranslateModule, UnknownArtistPipe, UnknownSongPipe
  ],
  selector: 'pony-mobile-artist-likes',
  templateUrl: './mobile-artist-likes.component.html',
  styleUrls: ['./mobile-artist-likes.component.scss'],
  host: {class: 'fade show', '(keydown.escape)': 'closeOnEscape($event)'},
})
export class MobileArtistLikesComponent implements OnInit {

  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  protected readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly overlays = inject(MobileOverlayService);

  @Input({required: true}) artistSongs!: ArtistSongs;
  @Input() songs: Song[] = [];
  @Input() likeCount = 0;
  @Input() actionSong: Song | undefined;

  @Output() actionSongChange = new EventEmitter<Song>();
  @Output() closeRequested = new EventEmitter<void>();
  @Output() playRequested = new EventEmitter<Song>();
  @Output() switchQueueRequested = new EventEmitter<Song>();

  @ViewChild('backButton', {static: true})
  private backButton!: ElementRef<HTMLButtonElement>;

  protected readonly rowHeight = 52;
  protected currentSongId: string | undefined;
  protected favoritePending = false;

  ngOnInit(): void {
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(song => {
      this.currentSongId = song?.id;
    });
  }

  protected closeOnEscape(event: Event): void {
    if (event.target instanceof Element &&
      event.target.closest('ngb-offcanvas-panel') === this.element.nativeElement.closest('ngb-offcanvas-panel')) {
      this.closeRequested.emit();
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
    if (await this.overlays.show('top-track-actions')) {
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
