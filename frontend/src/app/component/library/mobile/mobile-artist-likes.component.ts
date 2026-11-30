import {
  afterNextRender, Component, DestroyRef, ElementRef, EventEmitter, inject, Injector, Input, OnDestroy, OnInit,
  Output, TemplateRef, ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {NgbActiveOffcanvas, NgbOffcanvas, NgbOffcanvasRef} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, merge, Subscription, take} from 'rxjs';
import {ArtistSongs, Song} from '../../../domain/library.model';
import {UnknownArtistPipe} from '../../../pipe/unknown-artist.pipe';
import {UnknownSongPipe} from '../../../pipe/unknown-song.pipe';
import {LibraryService} from '../../../service/library.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobilePlaylistAddSongComponent} from './mobile-playlist-add-song.component';

@Component({
  imports: [
    CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport,
    ImageLoaderComponent, NoContentIndicatorComponent, RouterLink, TranslateModule, UnknownArtistPipe, UnknownSongPipe
  ],
  selector: 'pony-mobile-artist-likes',
  templateUrl: './mobile-artist-likes.component.html',
  styleUrls: ['./mobile-artist-likes.component.scss'],
  host: {class: 'fade show', '(keydown.escape)': 'closeOnEscape()'},
})
export class MobileArtistLikesComponent implements OnInit, OnDestroy {

  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  @Input({required: true}) artistSongs!: ArtistSongs;
  @Input() songs: Song[] = [];
  @Input() likeCount = 0;

  @Output() closeRequested = new EventEmitter<void>();
  @Output() playRequested = new EventEmitter<Song>();
  @Output() switchQueueRequested = new EventEmitter<Song>();

  @ViewChild('backButton', {static: true})
  private backButton!: ElementRef<HTMLButtonElement>;

  protected readonly rowHeight = 52;
  protected currentSongId: string | undefined;
  protected actionSong: Song | undefined;
  protected favoritePending = false;

  private songActionsRef: NgbOffcanvasRef | undefined;
  private playlistPickerSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(song => {
      this.currentSongId = song?.id;
    });
  }

  ngOnDestroy(): void {
    this.playlistPickerSubscription?.unsubscribe();
    this.songActionsRef?.dismiss();
  }

  protected closeOnEscape(): void {
    if (!this.songActionsRef && !this.playlistPickerSubscription) {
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

  protected showSongActions(template: TemplateRef<unknown>, song: Song): void {
    this.actionSong = song;
    const panel = this.offcanvas.open(template, {
      container: this.element.nativeElement,
      position: 'bottom',
      panelClass: 'h-auto rounded-top-4',
    });
    this.songActionsRef = panel;
    merge(panel.closed, panel.dismissed).pipe(take(1)).subscribe(() => this.songActionsRef = undefined);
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

  protected selectOrCreatePlaylist(song: Song, panel: NgbActiveOffcanvas): void {
    const songActionsRef = this.songActionsRef;
    if (!songActionsRef) {
      return;
    }
    this.playlistPickerSubscription = songActionsRef.hidden.pipe(take(1))
      .subscribe(() => {
        this.playlistPickerSubscription = undefined;
        const picker = this.offcanvas.open(MobilePlaylistAddSongComponent, {
          container: this.element.nativeElement,
          position: 'bottom',
          panelClass: 'h-auto rounded-top-4',
        });
        this.songActionsRef = picker;
        (picker.componentInstance as MobilePlaylistAddSongComponent).songs = [song];
        merge(picker.closed, picker.dismissed).pipe(take(1)).subscribe(() => this.songActionsRef = undefined);
      });
    panel.close();
  }
}
