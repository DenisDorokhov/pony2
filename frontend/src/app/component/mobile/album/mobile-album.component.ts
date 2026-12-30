import {
  afterNextRender, AfterRenderRef, Component, DestroyRef, ElementRef, EventEmitter, inject, Injector, Input,
  OnChanges, OnDestroy, OnInit, Output, QueryList, SimpleChanges, ViewChild, ViewChildren
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, Subscription, timer} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {AlbumDiscoveryDataDto} from '../../../domain/library.dto';
import {Album, AlbumSongs, Artist, Song} from '../../../domain/library.model';
import {ArtistSubtitlePipe} from '../../common/artist-subtitle.pipe';
import {UnknownAlbumPipe} from '../../common/unknown-album.pipe';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../../common/unknown-song.pipe';
import {PlaybackState} from '../../../service/audio-player.service';
import {InstallationService} from '../../../service/installation.service';
import {LibraryService} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {MobileScrollRestorationService} from '../../../service/mobile/mobile-scroll-restoration.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {formatDuration} from '../../../utils/format.utils';
import {shouldShowNewIndicator} from '../../../utils/indicator.utils';
import {ScrollingUtils} from '../../../utils/scrolling.utils';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobileAlbumActionsComponent} from './mobile-album-actions.component';
import {MobileActionArtworkComponent} from '../mobile-action-artwork.component';
import {MobileArtworkComponent} from '../mobile-artwork.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from '../playlist/mobile-playlist-add-song.component';
import {MobileNavigationState, MobilePanelId} from '../mobile-navigation.model';

interface AlbumDisc {
  number: number;
  songs: Song[];
}

@Component({
  imports: [
    ArtistSubtitlePipe, ErrorIndicatorComponent, ImageLoaderComponent, LoadingIndicatorComponent, MobileAlbumActionsComponent,
    MobileActionArtworkComponent, MobileArtworkComponent, MobilePanelDirective, MobilePlaylistAddSongComponent,
    NoContentIndicatorComponent, RouterLink, TranslateModule,
    UnknownAlbumPipe, UnknownArtistPipe, UnknownSongPipe,
  ],
  selector: 'pony-mobile-album',
  templateUrl: './mobile-album.component.html',
  styleUrl: './mobile-album.component.scss',
})
export class MobileAlbumComponent implements OnChanges, OnInit, OnDestroy {

  @Input({required: true}) albumSongs: AlbumSongs | undefined;
  @Input() initialAlbum: Album | undefined;
  @Input() loadingState = LoadingState.LOADING;
  @Input() scrollSongId: string | null = null;
  @Input() navigationId = 0;

  @Output() playRequested = new EventEmitter<Song>();
  @Output() switchQueueRequested = new EventEmitter<Song>();

  protected readonly backState: MobileNavigationState = {mobileTransitionBack: true};
  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly LoadingState = LoadingState;
  protected readonly releaseTypes = AlbumDiscoveryDataDto.ReleaseType;
  protected readonly pendingFavorites = new Map<string, boolean>();
  protected currentSong: Song | undefined;
  protected actionSong: Song | undefined;
  protected press: {x: number; y: number; timer: Subscription; triggered: boolean} | undefined;
  protected isPlaying = false;
  protected discs: AlbumDisc[] = [];
  protected duration = '';
  protected isNew = false;

  private readonly injector = inject(Injector);
  private readonly libraryService = inject(LibraryService);
  private readonly installationService = inject(InstallationService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly mobileScrollRestorationService = inject(MobileScrollRestorationService);
  @ViewChild('scroller', {static: true})
  private scroller!: ElementRef<HTMLElement>;

  @ViewChildren('songRow') private songRows!: QueryList<ElementRef<HTMLElement>>;

  private favoriteIds = new Set<string>();
  private scrollNavigationId: number | undefined;
  private scrollRestore: AfterRenderRef | undefined;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['albumSongs']) {
      this.cancelPress();
      if (this.actionSong?.album.id !== this.albumSongs?.album.id) {
        this.actionSong = undefined;
      }
      this.updateAlbumDetails();
    }
    this.restoreScrollPosition();
  }

  ngOnInit(): void {
    this.mobileScrollRestorationService.revisitedHistoryOffset.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(offset => {
      this.scrollRestore?.destroy();
      this.scrollRestore = undefined;
      this.scroller.nativeElement.scrollTop = offset;
    });
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(song => {
      this.currentSong = song;
    });
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      this.isPlaying = event.state === PlaybackState.PLAYING;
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
    this.duration = formatDuration(songs.reduce((total, song) => total + song.duration, 0), this.translateService, 'compact');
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
        const offset = this.mobileScrollRestorationService.restoreOffset();
        scroller.scrollTop = offset ?? 0;
        if (offset === undefined && this.scrollSongId) {
          const index = this.discs.flatMap(disc => disc.songs).findIndex(song => song.id === this.scrollSongId);
          const row = this.songRows.get(index);
          if (row) {
            ScrollingUtils.scrollIntoElement(row.nativeElement);
          }
        }
      },
    }, {injector: this.injector});
  }

  ngOnDestroy(): void {
    this.scrollRestore?.destroy();
  }

  protected rememberScroll(scroller: HTMLElement): void {
    if (this.press && !this.press.triggered) {
      this.cancelPress();
    }
    if (this.scrollNavigationId !== undefined) {
      this.mobileScrollRestorationService.saveOffset(scroller.scrollTop);
    }
  }

  protected startPress(event: TouchEvent, item: Artist | Song): void {
    this.cancelPress();
    if (event.touches.length !== 1) {
      return;
    }
    this.press = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      triggered: false,
      timer: timer(500).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
        this.press!.triggered = true;
        if (item instanceof Song) {
          this.showSongActions(item);
        } else {
          this.mobileViewOverlayService.show(MobilePanelId.ARTIST_ACTIONS);
        }
      }),
    };
  }

  protected movePress(event: TouchEvent): void {
    if (!this.press || this.press.triggered) {
      return;
    }
    if (event.touches.length !== 1 ||
        Math.hypot(event.touches[0].clientX - this.press.x, event.touches[0].clientY - this.press.y) > 10) {
      this.cancelPress();
    }
  }

  protected endPress(event: TouchEvent): void {
    if (this.press?.triggered) {
      event.preventDefault();
    }
    this.cancelPress();
  }

  protected cancelPress(): void {
    this.press?.timer.unsubscribe();
    this.press = undefined;
  }

  protected async showSongActions(song: Song): Promise<void> {
    if (await this.mobileViewOverlayService.show(MobilePanelId.ALBUM_SONG_ACTIONS)) {
      this.actionSong = song;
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
    const firstSong = album.songs[0];
    if (firstSong) {
      this.playRequested.emit(firstSong);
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
}
