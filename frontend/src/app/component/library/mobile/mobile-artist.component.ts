import {
  afterNextRender, AfterRenderRef, Component, DestroyRef, ElementRef, EventEmitter, inject, Injector, Input, OnChanges,
  OnDestroy, OnInit, Output, SimpleChanges, TemplateRef, ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationEnd, Router, RouterLink} from '@angular/router';
import {NgbActiveOffcanvas, NgbModal, NgbOffcanvas, NgbOffcanvasRef} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {filter, merge, take} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {AlbumDiscoveryDataDto} from '../../../domain/library.dto';
import {Album, Artist, ArtistSongs, Song} from '../../../domain/library.model';
import {UnknownAlbumPipe} from '../../../pipe/unknown-album.pipe';
import {UnknownArtistPipe} from '../../../pipe/unknown-artist.pipe';
import {UnknownGenrePipe} from '../../../pipe/unknown-genre.pipe';
import {PlaybackState} from '../../../service/audio-player.service';
import {CountryService} from '../../../service/country.service';
import {InstallationService} from '../../../service/installation.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {AlbumSortingOrder} from '../../../service/library.service';
import {MobileScrollRestorationService} from '../../../service/mobile-scroll-restoration.service';
import {PlaybackService} from '../../../service/playback.service';
import {shouldShowNewIndicator} from '../../../utils/indicator.utils';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobileArtistBiographyComponent} from './mobile-artist-biography.component';
import {MobileArtistLikesComponent} from './mobile-artist-likes.component';
import {MobileArtworkComponent} from './mobile-artwork.component';

@Component({
  imports: [
    ErrorIndicatorComponent, ImageLoaderComponent, LoadingIndicatorComponent,
    MobileArtistBiographyComponent, MobileArtistLikesComponent, NoContentIndicatorComponent, RouterLink, TranslateModule,
    UnknownAlbumPipe, UnknownArtistPipe, UnknownGenrePipe
  ],
  selector: 'pony-mobile-artist',
  templateUrl: './mobile-artist.component.html',
  styleUrl: './mobile-artist.component.scss',
  host: {class: 'fade show'},
})
export class MobileArtistComponent implements OnInit, OnChanges, OnDestroy {

  private readonly countryService = inject(CountryService);
  private readonly installationService = inject(InstallationService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly modal = inject(NgbModal);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly router = inject(Router);
  private readonly scrollRestorationService = inject(MobileScrollRestorationService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('scrollElement', {static: true})
  private scrollElement!: ElementRef<HTMLElement>;

  @Input() artistSongs: ArtistSongs | undefined;
  @Input() loadingState = LoadingState.LOADING;
  @Input() sort = AlbumSortingOrder.YEAR_DESCENDING;
  @Input() likeCount = 0;
  @Input() likedAndTopSongs: Song[] = [];
  @Input() artistScrollOffset = 0;

  @Output() sortChange = new EventEmitter<AlbumSortingOrder>();
  @Output() artistScrollOffsetChange = new EventEmitter<number>();
  @Output() playRequested = new EventEmitter<void>();
  @Output() radioRequested = new EventEmitter<void>();
  @Output() shuffleRequested = new EventEmitter<void>();
  @Output() playArtistLikeRequested = new EventEmitter<Song>();
  @Output() switchArtistLikesQueueRequested = new EventEmitter<Song>();

  private playingSongId: string | undefined;
  private scrollRestore: AfterRenderRef | undefined;
  private sheetRef: NgbOffcanvasRef | undefined;
  private detailsRef: NgbOffcanvasRef | undefined;

  protected readonly AlbumSortingOrder = AlbumSortingOrder;
  protected readonly LoadingState = LoadingState;
  protected readonly ReleaseType = AlbumDiscoveryDataDto.ReleaseType;
  protected discoveryEnabled = true;
  protected countryCode: string | undefined;
  protected countryName: string | undefined;
  protected songCount = 0;

  protected get canPause(): boolean {
    const firstSong = this.artistSongs?.albumSongs.find(album => album.songs.length)?.songs[0];
    return !!firstSong && firstSong.id === this.playingSongId;
  }

  ngOnInit(): void {
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => this.detailsRef?.close());
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(status => {
      this.discoveryEnabled = status?.discoveryEnabled !== false;
    });
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      this.playingSongId = event.state === PlaybackState.PLAYING ? event.song?.id : undefined;
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['artistSongs']) {
      this.countryCode = this.countryService.getFlagCode(this.artistSongs?.artist.discoveryData?.effectiveCountryCode);
      this.countryName = this.countryService.getName(this.countryCode);
      this.songCount = this.artistSongs?.albumSongs.reduce((count, album) => count + album.songs.length, 0) ?? 0;
      this.restoreScrollPosition();
    }
  }

  private restoreScrollPosition(): void {
    this.scrollRestore?.destroy();
    this.scrollRestore = this.artistSongs ? afterNextRender({
      write: () => {
        this.scrollRestore = undefined;
        this.scrollElement.nativeElement.scrollTop = this.scrollRestorationService.restoreOffset() ?? this.artistScrollOffset;
      },
    }, {injector: this.injector}) : undefined;
  }

  ngOnDestroy(): void {
    this.scrollRestore?.destroy();
    this.sheetRef?.close();
    this.detailsRef?.close();
  }

  protected showSheet(template: TemplateRef<unknown>): void {
    this.sheetRef = this.offcanvas.open(template, {
      position: 'bottom',
      panelClass: 'h-auto rounded-top-4',
    });
  }

  protected showDetails(template: TemplateRef<unknown>, titleId: string): void {
    if (this.detailsRef) {
      return;
    }
    const panel = this.offcanvas.open(template, {
      position: 'bottom',
      panelClass: 'h-100 border-0',
      ariaLabelledBy: titleId,
      backdrop: false,
      keyboard: false,
    });
    this.detailsRef = panel;
    merge(panel.closed, panel.dismissed).pipe(take(1)).subscribe(() => this.detailsRef = undefined);
  }

  protected saveScrollPosition(): void {
    if (this.artistSongs) {
      const offset = this.scrollElement.nativeElement.scrollTop;
      this.artistScrollOffsetChange.emit(offset);
      this.scrollRestorationService.saveOffset(offset);
    }
  }

  protected changeSort(order: AlbumSortingOrder, panel: NgbActiveOffcanvas): void {
    if (order !== this.sort) {
      this.sortChange.emit(order);
      this.scrollElement.nativeElement.scrollTop = 0;
      this.artistScrollOffsetChange.emit(0);
    }
    panel.close();
  }

  protected playOrPause(): void {
    if (this.canPause) {
      this.playbackService.playOrPause();
    } else {
      this.playRequested.emit();
    }
  }

  protected openArtwork(url: string): void {
    const modalRef = this.modal.open(MobileArtworkComponent, {centered: true});
    const artwork: MobileArtworkComponent = modalRef.componentInstance;
    artwork.url = url;
  }

  protected showNewIndicator(item: Artist | Album): boolean {
    const status = this.installationService.installationStatus;
    return shouldShowNewIndicator(item.updateDate, status) || shouldShowNewIndicator(item.creationDate, status);
  }
}
