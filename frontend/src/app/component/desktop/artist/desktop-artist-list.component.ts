import {
  afterNextRender,
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationEnd, Router} from '@angular/router';
import {filter, fromEvent} from 'rxjs';
import {Artist, Genre} from '../../../domain/library.model';
import {ArtistSortingOrder, LibraryService} from '../../../service/library.service';
import {CountryService} from '../../../service/country.service';
import {LoadingState} from '../../../domain/common.model';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {CommonModule} from '@angular/common';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {DesktopArtistComponent} from './desktop-artist.component';
import {
  NgbDropdown,
  NgbDropdownButtonItem,
  NgbDropdownItem,
  NgbDropdownMenu,
  NgbDropdownToggle
} from '@ng-bootstrap/ng-bootstrap';
import {shouldShowNewIndicator} from '../../../utils/indicator.utils';
import {ScrollingUtils} from '../../../utils/scrolling.utils';
import {InstallationService} from '../../../service/installation.service';
import {keyboardLayoutInsensitiveMatch} from '../../../utils/search.utils';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import scrollIntoElement = ScrollingUtils.scrollIntoElement;

const NAVIGATION_ID_ALL_ARTISTS = 'all';
const NAVIGATION_ID_UPDATED_ARTISTS = 'updated';
const NAVIGATION_ID_UNKNOWN_COUNTRY = 'country:unknown';

export class NavigationItem {

  id: string;
  title: string;
  menuEntry: string;
  countryCode: string | undefined;
  separatorBefore = false;
  active = false;

  constructor(id: string, menuEntry: string, title: string, countryCode?: string) {
    this.id = id;
    this.menuEntry = menuEntry;
    this.title = title;
    this.countryCode = countryCode;
  }
}

@Component({
  imports: [CommonModule, TranslateModule, LoadingIndicatorComponent, ErrorIndicatorComponent, NoContentIndicatorComponent, DesktopArtistComponent, NgbDropdown, NgbDropdownToggle, NgbDropdownMenu, NgbDropdownButtonItem, NgbDropdownItem, CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport],
  selector: 'pony-desktop-artist-list',
  templateUrl: './desktop-artist-list.component.html',
  styleUrls: ['./desktop-artist-list.component.scss']
})
export class DesktopArtistListComponent implements OnInit, AfterViewInit {

  protected readonly LoadingState = LoadingState;
  protected readonly ArtistSortingOrder = ArtistSortingOrder;

  protected readonly rowHeight = DesktopArtistComponent.HEIGHT;
  protected readonly viewPortPadding = 8;

  protected loadingState = LoadingState.LOADING;
  protected filteredArtists: Artist[] = [];
  protected filterGenre = '';
  protected sortingOrder: ArtistSortingOrder | undefined = undefined;

  protected navigationItems: NavigationItem[] = [];
  protected selectedNavigationItem!: NavigationItem;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly libraryService = inject(LibraryService);
  private readonly countryService = inject(CountryService);
  private readonly translateService = inject(TranslateService);
  private readonly installationService = inject(InstallationService);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private artists: Artist[] = [];
  private genres: Genre[] = [];
  private genreCounter: Record<string, number> = {};
  private countryCounter: Record<string, number> = {};
  @ViewChild('filterInputElement') private filterInputElement!: ElementRef;
  @ViewChild(CdkVirtualScrollViewport) private viewPort!: CdkVirtualScrollViewport;
  @ViewChild(NgbDropdown) private filterDropdown!: NgbDropdown;
  @ViewChildren('navigationItemElement') private navigationItemElements!: QueryList<ElementRef>;

  constructor() {
    this.navigationItems = [this.allArtistsNavigationItem(), this.updatedArtistsNavigationItem()];
    this.selectedNavigationItem = this.navigationItems[0];
  }

  ngOnInit(): void {
    this.libraryService.observeGenres().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(genres => {
      // Move the unknown genre to the end of the list.
      this.genres = [...genres].sort((left, right) => Number(left.name == null) - Number(right.name == null));
      const oldSelectedNavigationItem = this.selectedNavigationItem;
      this.reloadNavigationItems();
      this.filterArtists(oldSelectedNavigationItem.id !== this.selectedNavigationItem.id);
    });
    this.libraryService.observeArtists().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(artists => {
      this.artists = artists;
      this.reloadGenreCounter();
      this.reloadCountryCounter();
      this.reloadNavigationItems();
      this.filterArtists();
      if (artists.length > 0) {
        this.loadingState = LoadingState.LOADED;
      } else {
        this.loadingState = LoadingState.EMPTY;
        this.libraryService.deselectArtist();
        this.libraryService.deselectSong();
      }
      this.selectArtistFromRoute(this.routeArtist);
    });
    this.libraryService.observeSelectedArtist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(artist => {
      const routeArtist = this.routeArtist;
      if (artist && routeArtist && artist.id !== routeArtist.id) {
        this.router.navigate(['/library/d/artist', artist.id]);
      }
    });
    this.router.events.pipe(filter(event => event instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const routeArtist = this.routeArtist;
        if (!routeArtist || !Artist.equals(routeArtist, this.libraryService.selectedArtist)) {
          this.selectArtistFromRoute(routeArtist);
        }
      });
    this.libraryService.observeArtistSortingOrder().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sortingOrder => {
      const oldSortingOrder = this.sortingOrder;
      this.sortingOrder = sortingOrder;
      // Avoid scrolling to top on initial observation.
      if (oldSortingOrder) {
        if (this.sortingOrder === ArtistSortingOrder.MODIFICATION_DESCENDING) {
          this.viewPort.scrollToOffset(0);
        } else {
          this.scrollToSelectedArtist();
        }
      }
    });
    this.libraryService.observeFilterByGenreRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(genre => {
      const navigationItems = this.navigationItems.filter(navigationItem => navigationItem.id === genre!.id);
      if (navigationItems.length > 0) {
        this.executeNavigationItem(navigationItems[0]);
      }
    });
    this.libraryService.observeFilterByCountryRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(countryCode => {
      this.filterGenre = '';
      this.reloadNavigationItems();
      const navigationItem = this.navigationItems.find(item => item.countryCode === countryCode);
      if (navigationItem) {
        this.executeNavigationItem(navigationItem);
      }
    });
    this.libraryService.observeScrollToArtistRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(artist => {
      this.scrollToArtist(artist);
      this.libraryService.finishScrollToArtist();
    });
    this.libraryService.observeScrollToAlbumRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(album => {
      this.scrollToArtist(album.artist);
    });
    this.libraryService.observeScrollToSongRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(request => {
      if (request.scrollToArtist) {
        this.scrollToArtist(request.song.album.artist);
      }
    });
    fromEvent<KeyboardEvent>(window.document.body, 'keydown').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      if (event.ctrlKey && event.shiftKey && event.code === 'KeyG') {
        this.filterDropdown.open();
        this.filterInputElement.nativeElement.focus();
        event.preventDefault();
      }
    });
  }

  private get routeArtist(): Artist | undefined {
    const artistId = this.route.snapshot.firstChild?.paramMap.get('artistId');
    return this.artists.find(artist => artist.id === artistId);
  }

  private selectArtistFromRoute(artist: Artist | undefined): void {
    const oldSelectedArtist = this.libraryService.selectedArtist;
    if (artist) {
      const selectedSong = this.libraryService.selectedSong;
      if (selectedSong && selectedSong.album.artist.id !== artist.id) {
        this.libraryService.deselectSong();
        this.libraryService.finishScrollToSong();
      }
      this.libraryService.selectArtistAndMakeDefault(artist);
    } else {
      artist = this.libraryService.selectDefaultArtist(this.artists);
      if (artist) {
        this.router.navigate(['/library/d/artist', artist.id], {replaceUrl: true});
      } else if (this.route.snapshot.firstChild?.paramMap.has('artistId')) {
        this.router.navigate(['/library/d'], {replaceUrl: true});
      }
    }
    if (artist && !Artist.equals(artist, oldSelectedArtist)) {
      this.libraryService.requestScrollToArtist(artist);
    }
  }

  ngAfterViewInit(): void {
    fromEvent<FocusEvent>(this.filterInputElement.nativeElement, 'focus').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      setTimeout(() => this.filterInputElement.nativeElement.select());
    });
  }

  protected trackByArtist(_: number, artist: Artist) {
    return artist.id;
  }

  private reloadGenreCounter() {
    this.genreCounter = {};
    for (const artist of this.artists) {
      for (const genre of artist.genres) {
        if (this.genreCounter[genre.id] === undefined) {
          this.genreCounter[genre.id] = 0;
        }
        this.genreCounter[genre.id]++;
      }
    }
  }

  private reloadCountryCounter() {
    this.countryCounter = {};
    for (const artist of this.artists) {
      const countryCode = this.countryService.getFlagCode(artist.discoveryData?.effectiveCountryCode);
      if (countryCode) {
        this.countryCounter[countryCode] = (this.countryCounter[countryCode] ?? 0) + 1;
      }
    }
  }

  private reloadNavigationItems() {
    const oldActiveNavigationItemId = this.navigationItems.filter(item => item.active)[0]?.id;
    this.navigationItems = [];
    this.navigationItems.push(this.allArtistsNavigationItem());
    this.navigationItems.push(this.updatedArtistsNavigationItem());
    const idToNavigationItem: Record<string, NavigationItem> = {};
    this.navigationItems.forEach(navigationItem =>
      idToNavigationItem[navigationItem.id] = navigationItem);
    const countryNavigationItems = Object.keys(this.countryCounter)
      .map(countryCode => {
        const countryName = this.countryService.getName(countryCode)!;
        return new NavigationItem(
          'country:' + countryCode,
          this.translateService.instant('library.artist.countryNavigationLabel', {
            countryName,
            'artistCount': this.countryCounter[countryCode]
          }),
          countryName,
          countryCode
        );
      })
      .sort((left, right) => left.title.localeCompare(right.title));
    const unknownCountryArtistCount = this.artists.filter(artist =>
      !this.countryService.getFlagCode(artist.discoveryData?.effectiveCountryCode)).length;
    if (countryNavigationItems.length > 0 && unknownCountryArtistCount > 0) {
      const unknownCountryName = this.translateService.instant('library.artist.unknownCountryLabel');
      countryNavigationItems.push(new NavigationItem(
        NAVIGATION_ID_UNKNOWN_COUNTRY,
        this.translateService.instant('library.artist.countryNavigationLabel', {
          'countryName': unknownCountryName,
          'artistCount': unknownCountryArtistCount
        }),
        unknownCountryName
      ));
    }
    this.genres.forEach(genre => {
      const genreName = genre.name ?? this.translateService.instant('library.genre.unknownLabel');
      const navigationItem = new NavigationItem(
        genre.id,
        this.translateService.instant('library.artist.genreNavigationLabel', {
          genreName,
          'artistCount': this.genreCounter[genre.id]
        }),
        genreName
      );
      idToNavigationItem[navigationItem.id] = navigationItem;
    });
    this.genres.filter(genre => {
      const genreNameNormalized = genre.name ?? this.translateService.instant('library.genre.unknownLabel');
      return keyboardLayoutInsensitiveMatch(this.filterGenre, genreNameNormalized);
    }).forEach((genre, index) => {
      const navigationItem = idToNavigationItem[genre.id];
      navigationItem.separatorBefore = index === 0;
      this.navigationItems.push(navigationItem);
    });
    countryNavigationItems.forEach(navigationItem =>
      idToNavigationItem[navigationItem.id] = navigationItem);
    countryNavigationItems.filter(navigationItem =>
      keyboardLayoutInsensitiveMatch(this.filterGenre, navigationItem.title)
    ).forEach((navigationItem, index) => {
      navigationItem.separatorBefore = index === 0;
      this.navigationItems.push(navigationItem);
    });
    const oldSelectedNavigationItemId = this.selectedNavigationItem.id;
    this.selectedNavigationItem = idToNavigationItem[oldSelectedNavigationItemId] ?? this.navigationItems[0];
    this.navigationItems.forEach(navigationItem =>
      navigationItem.active = navigationItem.id === oldActiveNavigationItemId);
  }

  private allArtistsNavigationItem() {
    return new NavigationItem(
      NAVIGATION_ID_ALL_ARTISTS,
      this.translateService.instant('library.artist.allArtistsLabel', {'artistCount': this.artists.length}),
      this.translateService.instant('library.artist.allArtistsTitleLabel')
    );
  }

  private updatedArtistsNavigationItem() {
    return new NavigationItem(
      NAVIGATION_ID_UPDATED_ARTISTS,
      this.translateService.instant('library.artist.updatedArtistsLabel', {
        'artistCount': this.artists.filter(artist =>
          shouldShowNewIndicator(artist.updateDate, this.installationService.installationStatus) ||
          shouldShowNewIndicator(artist.creationDate, this.installationService.installationStatus)).length
      }),
      this.translateService.instant('library.artist.updatedArtistsTitleLabel')
    );
  }

  private filterArtists(scrollToSelectedArtist = false) {
    if (this.selectedNavigationItem.id === NAVIGATION_ID_ALL_ARTISTS) {
      this.filteredArtists = this.artists;
    } else if (this.selectedNavigationItem.id === NAVIGATION_ID_UPDATED_ARTISTS) {
      this.filteredArtists = this.artists.filter(artist =>
        shouldShowNewIndicator(artist.updateDate, this.installationService.installationStatus) ||
        shouldShowNewIndicator(artist.creationDate, this.installationService.installationStatus));
    } else if (this.selectedNavigationItem.id === NAVIGATION_ID_UNKNOWN_COUNTRY) {
      this.filteredArtists = this.artists.filter(artist =>
        !this.countryService.getFlagCode(artist.discoveryData?.effectiveCountryCode));
    } else if (this.selectedNavigationItem.countryCode) {
      this.filteredArtists = this.artists.filter(artist =>
        this.countryService.getFlagCode(artist.discoveryData?.effectiveCountryCode) === this.selectedNavigationItem.countryCode);
    } else {
      this.filteredArtists = this.artists.filter(artist =>
        artist.genres.findIndex(artistGenre =>
          artistGenre.id === this.selectedNavigationItem.id) > -1
      );
    }
    if (scrollToSelectedArtist) {
      this.scrollToSelectedArtist();
    }
  }

  private scrollToSelectedArtist() {
    const selectedArtist = this.libraryService.selectedArtist;
    if (selectedArtist && this.filteredArtists.findIndex(artist => artist.id === selectedArtist.id) > -1) {
      this.scrollToArtist(selectedArtist);
    } else {
      this.viewPort?.scrollToOffset(0);
    }
  }

  private scrollToArtist(artist: Artist) {
    afterNextRender(() => {
      const index = this.filteredArtists.findIndex(next => next.id === artist.id);
      if (index >= 0 && this.viewPort) {
        const rowCenter = this.viewPortPadding + (index + 0.5) * this.rowHeight;
        const viewportHeight = this.viewPort.scrollable.measureViewportSize('vertical');
        this.viewPort.scrollToOffset(Math.max(0, rowCenter - viewportHeight / 2));
        this.viewPort.checkViewportSize();
      }
    }, {injector: this.injector});
  }

  protected onNavigationDropdownOpenChange(open: boolean) {
    if (open) {
      setTimeout(() => this.filterInputElement.nativeElement.focus(), 50);
      const selectedIndex = this.navigationItems.findIndex(item => item.id === this.selectedNavigationItem.id);
      for (let i = 0; i < this.navigationItems.length; i++) {
        this.navigationItems[i].active = i === selectedIndex;
      }
      const selectedElement = this.navigationItemElements.toArray()[selectedIndex];
      if (selectedElement) {
        setTimeout(() =>
          ScrollingUtils.scrollIntoElement(selectedElement.nativeElement, true));
      }
    } else {
      this.filterGenre = '';
      this.reloadNavigationItems();
    }
  }

  protected executeNavigationItem(navigationItem: NavigationItem) {
    this.selectedNavigationItem = navigationItem;
    this.filterArtists();
    this.scrollToSelectedArtist();
    this.filterDropdown.close();
  }

  protected filterGenres(value: string) {
    this.filterInputElement.nativeElement.focus();
    this.filterGenre = value;
    this.reloadNavigationItems();
    if (keyboardLayoutInsensitiveMatch(this.filterGenre, this.navigationItems[0].title)) {
      this.activateNavigationItem(0);
    } else if (keyboardLayoutInsensitiveMatch(this.filterGenre, this.navigationItems[1].title)) {
      this.activateNavigationItem(1);
    } else {
      this.activateNavigationItem(this.filterGenre.trim().length > 0 && this.navigationItems.length > 2 ? 2 : 0);
    }
  }

  protected clearGenreFilter() {
    this.filterInputElement.nativeElement.focus();
    this.filterGenre = '';
    this.reloadNavigationItems();
    setTimeout(() => {
      const selectedIndex = this.navigationItems.findIndex(item => item.id === this.selectedNavigationItem.id);
      if (selectedIndex >= 0) {
        this.activateNavigationItem(selectedIndex, true);
      }
    });
  }

  protected onFilterKeyDown(event: KeyboardEvent) {
    switch (event.key) {
      case 'ArrowDown':
        this.moveNavigationIndex(1, true);
        event.preventDefault();
        break;
      case 'ArrowUp':
        this.moveNavigationIndex(1, false);
        event.preventDefault();
        break;
      case 'PageDown':
        this.moveNavigationIndex(7, true, false);
        event.preventDefault();
        break;
      case 'PageUp':
        this.moveNavigationIndex(7, false, false);
        event.preventDefault();
        break;
      case 'Home':
        this.activateNavigationItem(0);
        event.preventDefault();
        break;
      case 'End':
        this.activateNavigationItem(this.navigationItems.length - 1);
        event.preventDefault();
        break;
      case 'Enter': {
        const selectedIndex = this.indexOfActiveNavigationItem();
        if (selectedIndex >= 0) {
          this.executeNavigationItem(this.navigationItems[selectedIndex]);
        }
        event.preventDefault();
        break;
      }
    }
  }

  private indexOfActiveNavigationItem(): number {
    return this.navigationItems.findIndex(next => next.active);
  }

  private moveNavigationIndex(value: number, next: boolean, loop = true) {
    let selectedIndex = this.indexOfActiveNavigationItem();
    if (selectedIndex < 0) {
      selectedIndex = this.navigationItems.findIndex(item => item.id === this.selectedNavigationItem.id);
    }
    let indexToSelect: number = next ? selectedIndex + value : selectedIndex - value;
    if (indexToSelect < 0) {
      if (loop) {
        indexToSelect = this.navigationItems.length - 1;
      } else {
        indexToSelect = 0;
      }
    }
    if (indexToSelect > this.navigationItems.length - 1) {
      if (loop) {
        indexToSelect = 0;
      } else {
        indexToSelect = this.navigationItems.length - 1;
      }
    }
    if (indexToSelect >= 0) {
      this.activateNavigationItem(indexToSelect);
    }
  }

  protected activateNavigationItem(index: number, scrollToCenter = false) {
    this.navigationItems.forEach(next => next.active = false);
    this.navigationItems[index].active = true;
    setTimeout(() => {
      const selectedElement = this.navigationItemElements.toArray()[index];
      scrollIntoElement(selectedElement.nativeElement, scrollToCenter);
    });
  }

  protected resetNavigation(event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    this.executeNavigationItem(this.navigationItems[0]);
  }

  protected setSortingOrder(sortingOrder: ArtistSortingOrder) {
    this.libraryService.updateArtistSortingOrder(sortingOrder);
  }
}
