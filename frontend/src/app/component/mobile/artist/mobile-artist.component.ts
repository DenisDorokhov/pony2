import {
  afterNextRender, AfterRenderRef, Component, DestroyRef, ElementRef, EventEmitter, inject, Injector, Input, OnChanges,
  OnDestroy, OnInit, Output, QueryList, SimpleChanges, ViewChild, ViewChildren
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {NgbActiveOffcanvas} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {distinctUntilChanged, Subscription, timer} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {AlbumDiscoveryDataDto} from '../../../domain/library.dto';
import {Album, AlbumSongs, Artist, ArtistSongs, Song} from '../../../domain/library.model';
import {UnknownAlbumPipe} from '../../common/unknown-album.pipe';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {UnknownGenrePipe} from '../../common/unknown-genre.pipe';
import {PlaybackState} from '../../../service/audio-player.service';
import {CountryService} from '../../../service/country.service';
import {InstallationService} from '../../../service/installation.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {AlbumSortingOrder} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {MobileScrollRestorationService} from '../../../service/mobile/mobile-scroll-restoration.service';
import {PlaybackService} from '../../../service/playback.service';
import {shouldShowNewIndicator} from '../../../utils/indicator.utils';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobileAlbumActionsComponent} from '../album/mobile-album-actions.component';
import {MobileArtistBiographyComponent} from './mobile-artist-biography.component';
import {MobileArtistLikesComponent} from './mobile-artist-likes.component';
import {MobileArtworkComponent} from '../mobile-artwork.component';
import {MobileMenuButtonComponent} from '../mobile-menu-button.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobilePanelId} from '../mobile-navigation.model';

@Component({
  imports: [
    ErrorIndicatorComponent, ImageLoaderComponent, LoadingIndicatorComponent, MobileAlbumActionsComponent,
    MobileArtistBiographyComponent, MobileArtistLikesComponent, MobileArtworkComponent, MobileMenuButtonComponent, MobilePanelDirective,
    NoContentIndicatorComponent, RouterLink, TranslateModule, UnknownAlbumPipe, UnknownArtistPipe, UnknownGenrePipe
  ],
  selector: 'pony-mobile-artist',
  templateUrl: './mobile-artist.component.html',
  styleUrl: './mobile-artist.component.scss',
})
export class MobileArtistComponent implements OnInit, OnChanges, OnDestroy {

  @Input() artistSongs: ArtistSongs | undefined;
  @Input() initialArtist: Artist | undefined;
  @Input() loadingState = LoadingState.LOADING;
  @Input() sort = AlbumSortingOrder.YEAR_DESCENDING;
  @Input() likeCount = 0;
  @Input() likedAndTopSongs: Song[] = [];
  @Input() artistScrollOffset: number | undefined;

  @Output() sortChange = new EventEmitter<AlbumSortingOrder>();
  @Output() artistScrollOffsetChange = new EventEmitter<number>();
  @Output() playRequested = new EventEmitter<void>();
  @Output() playArtistLikeRequested = new EventEmitter<Song>();
  @Output() switchQueueRequested = new EventEmitter<Song>();
  @Output() switchArtistLikesQueueRequested = new EventEmitter<Song>();

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly AlbumSortingOrder = AlbumSortingOrder;
  protected readonly LoadingState = LoadingState;
  protected readonly ReleaseType = AlbumDiscoveryDataDto.ReleaseType;
  protected discoveryEnabled = true;
  protected countryCode: string | undefined;
  protected countryName: string | undefined;
  protected songCount = 0;
  protected currentAlbumId: string | undefined;
  protected actionAlbum: AlbumSongs | undefined;
  protected albumPress: {x: number; y: number; timer: Subscription; triggered: boolean} | undefined;
  protected isPlaying = false;
  protected topTrackActionSong: Song | undefined;

  private readonly countryService = inject(CountryService);
  private readonly installationService = inject(InstallationService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly mobileScrollRestorationService = inject(MobileScrollRestorationService);
  private readonly playbackService = inject(PlaybackService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  @ViewChild('scrollElement', {static: true})
  private scrollElement!: ElementRef<HTMLElement>;

  @ViewChild('artistHeader', {static: true})
  private artistHeader!: ElementRef<HTMLElement>;

  @ViewChildren('albumLink')
  private albumLinks!: QueryList<ElementRef<HTMLAnchorElement>>;
  private scrollRestore: AfterRenderRef | undefined;

  ngOnInit(): void {
    this.playbackService.observePlaybackEvent().pipe(
      distinctUntilChanged((previous, current) =>
        previous.state === current.state && previous.song?.album.id === current.song?.album.id),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({state, song}) => {
      this.isPlaying = state === PlaybackState.PLAYING;
      this.currentAlbumId = state === PlaybackState.LOADING || this.isPlaying ||
        state === PlaybackState.PAUSED || state === PlaybackState.ERROR
        ? song?.album.id
        : undefined;
    });
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(status => {
      this.discoveryEnabled = status?.discoveryEnabled !== false;
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['artistSongs']) {
      this.cancelAlbumPress();
      if (this.actionAlbum) {
        this.actionAlbum = this.artistSongs?.albumSongs.find(album => album.album.id === this.actionAlbum?.album.id);
      }
      if (this.topTrackActionSong?.album.artist.id !== this.artistSongs?.artist.id) {
        this.topTrackActionSong = undefined;
      }
      this.countryCode = this.countryService.getFlagCode(this.artistSongs?.artist.discoveryData?.effectiveCountryCode);
      this.countryName = this.countryService.getName(this.countryCode);
      this.songCount = this.artistSongs?.albumSongs.reduce((count, album) => count + album.songs.length, 0) ?? 0;
      this.restoreScrollPosition();
    }
  }

  private restoreScrollPosition(): void {
    this.scrollRestore?.destroy();
    this.scrollRestore = this.artistSongs ? afterNextRender({
      earlyRead: () => this.mobileScrollRestorationService.restoreOffset() ?? this.artistScrollOffset ?? this.initialAlbumScrollOffset(),
      write: offset => {
        this.scrollRestore = undefined;
        this.scrollElement.nativeElement.scrollTop = offset;
      },
      read: () => this.saveScrollPosition(),
    }, {injector: this.injector}) : undefined;
  }

  private initialAlbumScrollOffset(): number {
    const index = this.artistSongs?.albumSongs.findIndex(entry => entry.album.id === this.currentAlbumId) ?? -1;
    const album = this.albumLinks.get(index)?.nativeElement;
    if (!album) {
      return 0;
    }
    const scroller = this.scrollElement.nativeElement;
    const rect = album.getBoundingClientRect();
    const albumCenter = scroller.scrollTop + rect.top - scroller.getBoundingClientRect().top + rect.height / 2;
    return Math.max(0, albumCenter - (scroller.clientHeight + this.artistHeader.nativeElement.offsetHeight) / 2);
  }

  ngOnDestroy(): void {
    this.scrollRestore?.destroy();
  }

  protected saveScrollPosition(): void {
    if (this.albumPress && !this.albumPress.triggered) {
      this.cancelAlbumPress();
    }
    if (this.artistSongs) {
      const offset = this.scrollElement.nativeElement.scrollTop;
      this.artistScrollOffsetChange.emit(offset);
      this.mobileScrollRestorationService.saveOffset(offset);
    }
  }

  protected startAlbumPress(event: TouchEvent, album: AlbumSongs): void {
    this.cancelAlbumPress();
    if (event.touches.length !== 1) {
      return;
    }
    this.albumPress = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      triggered: false,
      timer: timer(500).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
        this.albumPress!.triggered = true;
        this.actionAlbum = album;
        this.mobileViewOverlayService.show(MobilePanelId.ALBUM_ACTIONS);
      }),
    };
  }

  protected moveAlbumPress(event: TouchEvent): void {
    if (!this.albumPress || this.albumPress.triggered) {
      return;
    }
    if (event.touches.length !== 1 ||
        Math.hypot(event.touches[0].clientX - this.albumPress.x, event.touches[0].clientY - this.albumPress.y) > 10) {
      this.cancelAlbumPress();
    }
  }

  protected endAlbumPress(event: TouchEvent): void {
    if (this.albumPress?.triggered) {
      event.preventDefault();
    }
    this.cancelAlbumPress();
  }

  protected cancelAlbumPress(): void {
    this.albumPress?.timer.unsubscribe();
    this.albumPress = undefined;
  }

  protected changeSort(order: AlbumSortingOrder, panel: NgbActiveOffcanvas): void {
    if (order !== this.sort) {
      this.sortChange.emit(order);
      this.scrollElement.nativeElement.scrollTop = 0;
      this.artistScrollOffsetChange.emit(0);
    }
    panel.close();
  }

  protected showNewIndicator(item: Artist | Album): boolean {
    const status = this.installationService.installationStatus;
    return shouldShowNewIndicator(item.updateDate, status) || shouldShowNewIndicator(item.creationDate, status);
  }
}
