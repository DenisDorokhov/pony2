import {afterNextRender, AfterViewInit, Component, DestroyRef, ElementRef, inject, Injector, Input, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {NgbActiveOffcanvas} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {combineLatest, distinctUntilChanged} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {ScanStatisticsDto} from '../../../domain/library.dto';
import {Artist, Genre} from '../../../domain/library.model';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {PlaybackState} from '../../../service/audio-player.service';
import {CountryService} from '../../../service/country.service';
import {InstallationService} from '../../../service/installation.service';
import {LibraryScanService} from '../../../service/library-scan.service';
import {ArtistSortingOrder, LibraryService} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {MobilePanelId} from '../mobile-navigation.model';
import {PlaybackService} from '../../../service/playback.service';
import {shouldShowNewIndicator} from '../../../utils/indicator.utils';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobilePanelDirective} from '../mobile-panel.directive';

const ALL_ARTISTS = 'all';
const UPDATED_ARTISTS = 'updated';
const UNKNOWN_COUNTRY = 'country:unknown';

interface ArtistFilterOption {
  id: string;
  title: string;
  artistCount: number;
  countryCode?: string;
}

@Component({
  imports: [
    CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport, FormsModule, TranslateModule,
    ErrorIndicatorComponent, ImageLoaderComponent, LoadingIndicatorComponent, MobilePanelDirective, NoContentIndicatorComponent, RouterLink, UnknownArtistPipe
  ],
  selector: 'pony-mobile-artists',
  templateUrl: './mobile-artists.component.html',
  styleUrl: './mobile-artists.component.scss'
})
export class MobileArtistsComponent implements OnInit, AfterViewInit {

  private readonly libraryService = inject(LibraryService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly countryService = inject(CountryService);
  private readonly installationService = inject(InstallationService);
  private readonly playbackService = inject(PlaybackService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;

  protected readonly ArtistSortingOrder = ArtistSortingOrder;
  protected readonly LoadingState = LoadingState;
  protected readonly rowHeight = 51;

  @ViewChild(CdkVirtualScrollViewport, {static: true})
  private viewport!: CdkVirtualScrollViewport;

  @ViewChild(CdkVirtualScrollableElement, {static: true})
  private artistScroll!: CdkVirtualScrollableElement;

  @ViewChild('filterButton')
  private filterButton?: ElementRef<HTMLButtonElement>;

  private artists: Artist[] = [];
  private sortingOrder = ArtistSortingOrder.NAME_ASCENDING;
  private scrollOffset = 0;
  private scrollToCurrentArtistPending = true;
  private _active = true;
  private pendingFilter: string | undefined;

  protected loadingState = LoadingState.LOADING;
  protected scanStatistics: ScanStatisticsDto | null | undefined;
  protected commonOptions: ArtistFilterOption[] = [];
  protected genreOptions: ArtistFilterOption[] = [];
  protected countryOptions: ArtistFilterOption[] = [];
  protected selectedFilter: ArtistFilterOption | undefined;
  protected filteredArtists: Artist[] = [];
  protected currentArtistId: string | undefined;
  protected isPlaying = false;
  protected filterQuery = '';
  protected draftFilterId = ALL_ARTISTS;
  protected draftSortingOrder = ArtistSortingOrder.NAME_ASCENDING;

  @Input()
  get active(): boolean {
    return this._active;
  }

  set active(active: boolean) {
    if (this._active === active) {
      return;
    }
    if (!active && this.artistScroll?.getElementRef().nativeElement.clientHeight) {
      this.scrollOffset = this.artistScroll.measureScrollOffset('top');
    }
    this._active = active;
    if (active) {
      this.restoreScrollPosition();
    }
  }

  @Input()
  set requestedFilter(id: string | undefined) {
    this.pendingFilter = id;
    this.applyRequestedFilter();
  }

  protected get hasFilter(): boolean {
    return this.selectedFilter !== undefined && this.selectedFilter.id !== ALL_ARTISTS;
  }

  protected get isSortedByUpdate(): boolean {
    return this.sortingOrder === ArtistSortingOrder.MODIFICATION_DESCENDING
      || this.sortingOrder === ArtistSortingOrder.MODIFICATION_ASCENDING;
  }

  protected get draftFilter(): ArtistFilterOption | undefined {
    return this.findFilterOption(this.draftFilterId);
  }

  protected get visibleFilterGroups() {
    const query = this.filterQuery.trim().toLocaleLowerCase();
    return [
      {label: '', options: this.commonOptions},
      {label: 'mobile.genres', options: this.genreOptions},
      {label: 'mobile.countries', options: this.countryOptions},
    ].map(({label, options}) => ({
      label,
      options: options.filter(option => option.title.toLocaleLowerCase().includes(query)),
    })).filter(group => group.options.length > 0);
  }

  ngOnInit(): void {
    this.playbackService.observePlaybackEvent().pipe(
      distinctUntilChanged((previous, current) =>
        previous.state === current.state && previous.song?.album.artist.id === current.song?.album.artist.id),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({state, song}) => {
      this.isPlaying = state === PlaybackState.PLAYING;
      this.currentArtistId = state === PlaybackState.LOADING || this.isPlaying || state === PlaybackState.PAUSED
        ? song?.album.artist.id
        : undefined;
    });
    combineLatest([this.libraryService.observeArtists(), this.libraryService.observeGenres()])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ([artists, genres]) => {
          this.artists = artists;
          this.loadingState = artists.length ? LoadingState.LOADED : LoadingState.EMPTY;
          this.reloadFilterOptions(genres);
          if (!this.applyRequestedFilter()) {
            this.selectFilter(this.selectedFilter?.id ?? ALL_ARTISTS);
          }
        },
        error: () => this.loadingState = LoadingState.ERROR,
      });
    this.libraryService.observeArtistSortingOrder().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(order => {
      this.sortingOrder = order;
    });
    this.libraryScanService.observeScanStatistics().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(statistics => {
      this.scanStatistics = statistics;
    });
  }

  ngAfterViewInit(): void {
    this.artistScroll.elementScrolled().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.active && this.artistScroll.getElementRef().nativeElement.clientHeight) {
        this.scrollOffset = this.artistScroll.measureScrollOffset('top');
      }
    });
  }

  protected trackByArtist(_: number, artist: Artist): string {
    return artist.id;
  }

  protected artistCountry(artist: Artist): string | undefined {
    return this.countryService.getName(this.artistCountryCode(artist));
  }

  private artistCountryCode(artist: Artist): string | undefined {
    return this.countryService.getFlagCode(artist.discoveryData?.effectiveCountryCode);
  }

  protected showNewIndicator(artist: Artist): boolean {
    const status = this.installationService.installationStatus;
    return shouldShowNewIndicator(artist.updateDate, status) || shouldShowNewIndicator(artist.creationDate, status);
  }

  protected initializeFilters(): void {
    this.draftFilterId = this.selectedFilter?.id ?? ALL_ARTISTS;
    this.draftSortingOrder = this.sortingOrder;
  }

  protected applyFilters(panel: NgbActiveOffcanvas): void {
    const filterChanged = this.draftFilterId !== this.selectedFilter?.id;
    const sortingChanged = this.draftSortingOrder !== this.sortingOrder;
    if (filterChanged || sortingChanged) {
      this.selectFilter(this.draftFilterId);
      this.libraryService.updateArtistSortingOrder(this.draftSortingOrder);
      if (filterChanged || this.draftSortingOrder !== ArtistSortingOrder.MODIFICATION_DESCENDING) {
        this.scrollToCurrentArtist();
      } else {
        this.resetScrollPosition();
      }
    }
    panel.close();
  }

  protected chooseFilter(id: string, panel?: NgbActiveOffcanvas): void {
    this.draftFilterId = id;
    panel?.close();
  }

  protected resetFilter(panel?: NgbActiveOffcanvas): void {
    this.chooseFilter(ALL_ARTISTS, panel);
  }

  protected clearFilter(): void {
    this.selectFilter(ALL_ARTISTS);
    this.scrollToCurrentArtist();
  }

  protected clearSorting(): void {
    this.libraryService.updateArtistSortingOrder(ArtistSortingOrder.NAME_ASCENDING);
    this.scrollToCurrentArtist();
    this.filterButton?.nativeElement.focus({preventScroll: true});
  }

  private reloadFilterOptions(genres: Genre[]): void {
    const genreCounts = new Map<string, number>();
    const countryCounts = new Map<string, number>();
    let updatedCount = 0;
    let unknownCountryCount = 0;
    for (const artist of this.artists) {
      for (const genre of artist.genres) {
        genreCounts.set(genre.id, (genreCounts.get(genre.id) ?? 0) + 1);
      }
      const countryCode = this.artistCountryCode(artist);
      if (countryCode) {
        countryCounts.set(countryCode, (countryCounts.get(countryCode) ?? 0) + 1);
      } else {
        unknownCountryCount++;
      }
      if (this.showNewIndicator(artist)) {
        updatedCount++;
      }
    }
    this.commonOptions = [
      {
        id: ALL_ARTISTS,
        title: this.translateService.instant('library.artist.allArtistsTitleLabel'),
        artistCount: this.artists.length,
      },
      {
        id: UPDATED_ARTISTS,
        title: this.translateService.instant('library.artist.updatedArtistsTitleLabel'),
        artistCount: updatedCount,
      },
    ];
    this.genreOptions = [...genres]
      .sort((left, right) => Number(left.name == null) - Number(right.name == null))
      .map(genre => {
        const genreName = genre.name ?? this.translateService.instant('library.genre.unknownLabel');
        return {
          id: genre.id,
          title: genreName,
          artistCount: genreCounts.get(genre.id) ?? 0,
        };
      });
    this.countryOptions = [...countryCounts]
      .map(([countryCode, artistCount]) => {
        const countryName = this.countryService.getName(countryCode)!;
        return {
          id: 'country:' + countryCode,
          title: countryName,
          countryCode,
          artistCount,
        };
      })
      .sort((left, right) => left.title.localeCompare(right.title));
    if (this.countryOptions.length && unknownCountryCount) {
      const countryName = this.translateService.instant('library.artist.unknownCountryLabel');
      this.countryOptions.push({
        id: UNKNOWN_COUNTRY,
        title: countryName,
        artistCount: unknownCountryCount,
      });
    }
  }

  private findFilterOption(id: string): ArtistFilterOption | undefined {
    return [...this.commonOptions, ...this.genreOptions, ...this.countryOptions]
      .find(option => option.id === id) ?? this.commonOptions[0];
  }

  private selectFilter(id: string): void {
    this.selectedFilter = this.findFilterOption(id);
    const wasEmpty = this.filteredArtists.length === 0;
    this.filteredArtists = this.filterArtists();
    if (wasEmpty && this.filteredArtists.length) {
      this.restoreScrollPosition();
    }
  }

  private applyRequestedFilter(): boolean {
    const id = this.pendingFilter;
    if (!id || ![...this.genreOptions, ...this.countryOptions].some(option => option.id === id)) {
      return false;
    }
    this.pendingFilter = undefined;
    this.selectFilter(id);
    this.scrollToCurrentArtist();
    return true;
  }

  private filterArtists(): Artist[] {
    const filter = this.selectedFilter;
    if (!filter || filter.id === ALL_ARTISTS) {
      return this.artists;
    }
    if (filter.id === UPDATED_ARTISTS) {
      return this.artists.filter(artist => this.showNewIndicator(artist));
    }
    if (filter.id === UNKNOWN_COUNTRY) {
      return this.artists.filter(artist => !this.artistCountryCode(artist));
    }
    if (filter.countryCode) {
      return this.artists.filter(artist => this.artistCountryCode(artist) === filter.countryCode);
    }
    return this.artists.filter(artist => artist.genres.some(genre => genre.id === filter.id));
  }

  private resetScrollPosition(): void {
    this.scrollToCurrentArtistPending = false;
    this.scrollOffset = 0;
    this.viewport.scrollToOffset(0);
    this.restoreScrollPosition();
  }

  private scrollToCurrentArtist(): void {
    this.scrollToCurrentArtistPending = true;
    this.restoreScrollPosition();
  }

  private restoreScrollPosition(): void {
    afterNextRender(() => {
      const viewportSize = this.artistScroll.measureViewportSize('vertical');
      if (!this.active || viewportSize === 0) {
        return;
      }
      if (this.scrollToCurrentArtistPending) {
        this.scrollToCurrentArtistPending = false;
        this.scrollOffset = this.currentArtistScrollOffset(viewportSize);
      }
      this.viewport.scrollToOffset(this.scrollOffset);
      this.viewport.checkViewportSize();
    }, {injector: this.injector});
  }

  private currentArtistScrollOffset(viewportSize: number): number {
    const index = this.filteredArtists.findIndex(artist => artist.id === this.currentArtistId);
    if (index < 0) {
      return 0;
    }
    const rowCenter = this.viewport.measureViewportOffset() + (index + 0.5) * this.rowHeight;
    return Math.max(0, rowCenter - viewportSize / 2);
  }
}
