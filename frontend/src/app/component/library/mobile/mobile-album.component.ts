import {
  afterNextRender, AfterRenderRef, Component, DestroyRef, ElementRef, EventEmitter, inject, Injector, Input,
  OnChanges, OnDestroy, OnInit, Output, SimpleChanges, TemplateRef, ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {NgbActiveOffcanvas, NgbModal, NgbOffcanvas, NgbOffcanvasRef} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, merge, Subscription, take} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {AlbumDiscoveryDataDto} from '../../../domain/library.dto';
import {Album, AlbumSongs, Song} from '../../../domain/library.model';
import {UnknownAlbumPipe} from '../../../pipe/unknown-album.pipe';
import {UnknownArtistPipe} from '../../../pipe/unknown-artist.pipe';
import {UnknownSongPipe} from '../../../pipe/unknown-song.pipe';
import {PlaybackState} from '../../../service/audio-player.service';
import {InstallationService} from '../../../service/installation.service';
import {LibraryService} from '../../../service/library.service';
import {MobileScrollRestorationService} from '../../../service/mobile-scroll-restoration.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {formatDuration} from '../../../utils/format.utils';
import {shouldShowNewIndicator} from '../../../utils/indicator.utils';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobileArtworkComponent} from './mobile-artwork.component';
import {MobileAlbumActionsComponent} from './mobile-album-actions.component';
import {MobilePlaylistAddSongComponent} from './mobile-playlist-add-song.component';

interface AlbumDisc {
  number: number;
  songs: Song[];
}

@Component({
  imports: [
    ErrorIndicatorComponent, ImageLoaderComponent, LoadingIndicatorComponent, MobileAlbumActionsComponent,
    NoContentIndicatorComponent, RouterLink, TranslateModule,
    UnknownAlbumPipe, UnknownArtistPipe, UnknownSongPipe,
  ],
  selector: 'pony-mobile-album',
  templateUrl: './mobile-album.component.html',
  styleUrl: './mobile-album.component.scss',
  host: {class: 'fade show'},
})
export class MobileAlbumComponent implements OnChanges, OnInit, OnDestroy {

  private readonly injector = inject(Injector);
  private readonly libraryService = inject(LibraryService);
  private readonly installationService = inject(InstallationService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly modal = inject(NgbModal);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scrollRestorationService = inject(MobileScrollRestorationService);

  @ViewChild('scroller', {static: true})
  private scroller!: ElementRef<HTMLElement>;

  private favoriteIds = new Set<string>();
  private scrollNavigationId: number | undefined;
  private scrollRestore: AfterRenderRef | undefined;
  private songActionsRef: NgbOffcanvasRef | undefined;
  private playlistPickerSubscription: Subscription | undefined;

  @Input({required: true}) albumSongs: AlbumSongs | undefined;
  @Input() loadingState = LoadingState.LOADING;
  @Input() selectedSongId: string | null = null;
  @Input() navigationId = 0;

  @Output() playRequested = new EventEmitter<Song>();
  @Output() switchQueueRequested = new EventEmitter<Song>();

  protected readonly LoadingState = LoadingState;
  protected readonly releaseTypes = AlbumDiscoveryDataDto.ReleaseType;
  protected readonly pendingFavorites = new Map<string, boolean>();
  protected currentSong: Song | undefined;
  protected isPlaying = false;
  protected discs: AlbumDisc[] = [];
  protected duration = '';
  protected isNew = false;

  protected get isFirstSongPlaying(): boolean {
    const firstSong = this.albumSongs?.songs[0];
    return !!firstSong && this.isPlaying && this.currentSong?.id === firstSong.id;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['albumSongs']) {
      const previousAlbumSongs: AlbumSongs | undefined = changes['albumSongs'].previousValue;
      if (previousAlbumSongs?.album.id !== this.albumSongs?.album.id) {
        this.dismissSongActions();
      }
      this.updateAlbumDetails();
    }
    this.restoreScrollPosition();
  }

  ngOnInit(): void {
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(song => {
      this.currentSong = song;
    });
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      this.isPlaying = event.state === PlaybackState.PLAYING || event.state === PlaybackState.LOADING;
    });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlist => {
      this.favoriteIds = new Set(playlist?.songs.map(entry => entry.song.id));
    });
  }

  private updateAlbumDetails(): void {
    const songs = this.albumSongs?.songs ?? [];
    const songsByDisc = new Map<number, Song[]>();
    for (const song of songs) {
      const number = Math.max(1, song.discNumber ?? 1);
      const discSongs = songsByDisc.get(number);
      if (discSongs) {
        discSongs.push(song);
      } else {
        songsByDisc.set(number, [song]);
      }
    }
    this.discs = [...songsByDisc].map(([number, songs]) => ({number, songs}));
    this.duration = formatDuration(songs.reduce((total, song) => total + song.duration, 0), this.translateService);
    const album = this.albumSongs?.album;
    const status = this.installationService.installationStatus;
    this.isNew = !!album && (shouldShowNewIndicator(album.updateDate, status) || shouldShowNewIndicator(album.creationDate, status));
  }

  private restoreScrollPosition(): void {
    if (!this.albumSongs) {
      this.scrollRestore?.destroy();
      this.scrollRestore = undefined;
      this.scrollNavigationId = undefined;
      return;
    }
    if (this.navigationId === this.scrollNavigationId) {
      return;
    }
    this.scrollNavigationId = this.navigationId;
    this.scrollRestore?.destroy();
    this.scrollRestore = afterNextRender({
      mixedReadWrite: () => {
        this.scrollRestore = undefined;
        const scroller = this.scroller.nativeElement;
        const offset = this.scrollRestorationService.restoreOffset();
        scroller.scrollTop = offset ?? 0;
        if (offset === undefined && this.selectedSongId) {
          scroller.querySelector('.album-song-row.selected')?.scrollIntoView({block: 'nearest'});
        }
      },
    }, {injector: this.injector});
  }

  ngOnDestroy(): void {
    this.scrollRestore?.destroy();
    this.dismissSongActions();
  }

  private dismissSongActions(): void {
    this.playlistPickerSubscription?.unsubscribe();
    this.playlistPickerSubscription = undefined;
    this.songActionsRef?.dismiss();
  }

  protected showSongActions(template: TemplateRef<unknown>): void {
    const panel = this.offcanvas.open(template, {position: 'bottom', panelClass: 'h-auto rounded-top-4'});
    this.songActionsRef = panel;
    merge(panel.closed, panel.dismissed).pipe(take(1)).subscribe(() => this.songActionsRef = undefined);
  }

  protected rememberScroll(scroller: HTMLElement): void {
    if (this.scrollNavigationId !== undefined) {
      this.scrollRestorationService.saveOffset(scroller.scrollTop);
    }
  }

  protected openArtwork(album: Album): void {
    if (album.largeArtworkUrl) {
      const component: MobileArtworkComponent = this.modal.open(MobileArtworkComponent, {centered: true}).componentInstance;
      component.url = album.largeArtworkUrl;
    }
  }

  protected playSong(song: Song): void {
    if (this.currentSong?.id === song.id) {
      this.playbackService.playOrPause();
    } else {
      this.playRequested.emit(song);
    }
  }

  protected playAlbum(album: AlbumSongs): void {
    if (this.isFirstSongPlaying) {
      this.playbackService.playOrPause();
    } else {
      const firstSong = album.songs[0];
      if (firstSong) {
        this.playRequested.emit(firstSong);
      }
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
    const liked = this.isFavorite(song);
    this.pendingFavorites.set(song.id, !liked);
    const request = liked ? this.playlistService.unlikeSong(song.id) : this.playlistService.likeSong(song.id);
    request.pipe(finalize(() => this.pendingFavorites.delete(song.id))).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTitle' : 'library.song.likeNotificationTitle'),
        this.translateService.instant(
          liked ? 'library.song.unlikeNotificationTextFailure' : 'library.song.likeNotificationTextFailure'),
      ),
    });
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
        const picker = this.offcanvas.open(MobilePlaylistAddSongComponent, {position: 'bottom', panelClass: 'h-auto rounded-top-4'});
        this.songActionsRef = picker;
        (picker.componentInstance as MobilePlaylistAddSongComponent).songs = [song];
        merge(picker.closed, picker.dismissed).pipe(take(1)).subscribe(() => this.songActionsRef = undefined);
      });
    panel.close();
  }
}
