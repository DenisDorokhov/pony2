import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule} from '@ngx-translate/core';
import {debounceTime, fromEvent, mergeMap, of, Subject} from 'rxjs';
import {distinctUntilChanged, map} from 'rxjs/operators';
import {LibraryService} from '../../service/library.service';
import {Album, Artist, SearchResult, Song} from '../../domain/library.model';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {ScrollingUtils} from '../../utils/scrolling.utils';
import {UnknownSongPipe} from '../common/unknown-song.pipe';
import {UnknownArtistPipe} from '../common/unknown-artist.pipe';
import {ArtistSubtitlePipe} from '../common/artist-subtitle.pipe';
import {UnknownAlbumPipe} from '../common/unknown-album.pipe';
import {PlaylistService} from '../../service/playlist.service';
import scrollIntoElement = ScrollingUtils.scrollIntoElement;
import {DesktopSelectableButtonDirective} from './common/desktop-selectable-button.directive';

class NavigationItem {

  id: string;
  selected = false;
  liked = false;
  activate: () => void;

  constructor(id: string, activate: () => void) {
    this.id = id;
    this.activate = activate;
  }
}

@Component({
  imports: [DesktopSelectableButtonDirective, TranslateModule, ImageLoaderComponent, UnknownArtistPipe, ArtistSubtitlePipe, UnknownAlbumPipe, UnknownSongPipe],
  selector: 'pony-desktop-fast-search',
  templateUrl: './desktop-fast-search.component.html',
  styleUrls: ['./desktop-fast-search.component.scss']
})
export class DesktopFastSearchComponent implements OnInit, AfterViewInit {

  protected open = false;
  protected searchResult: SearchResult | undefined;
  protected idToNavigationItem: Record<string, NavigationItem> = {};

  private readonly libraryService = inject(LibraryService);
  private readonly playlistService = inject(PlaylistService);
  private readonly destroyRef = inject(DestroyRef);
  private navigationItems: NavigationItem[] = [];
  @ViewChild('container') private containerElement!: ElementRef;
  @ViewChild('input') private inputElement!: ElementRef;
  @ViewChild('searchResults') private searchResultsElement!: ElementRef;
  @ViewChildren('links') private linkElements!: QueryList<ElementRef>;

  private inputChangeSubject = new Subject<string>();
  private searchRequestSubject = new Subject<string>();

  private lastSearchQuery: string | undefined;

  ngOnInit(): void {

    this.inputChangeSubject.pipe(
      map(value => value.trim()),
      debounceTime(200),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(query => this.searchRequestSubject.next(query));

    this.searchRequestSubject.pipe(
      mergeMap(query => {
        this.lastSearchQuery = query;
        if (query.length > 1) {
          return this.libraryService.search(query);
        } else {
          return of(undefined);
        }
      }),
      map(searchResult => {
        if (searchResult?.songs.length || searchResult?.albums.length || searchResult?.artists.length) {
          return searchResult;
        } else {
          return undefined;
        }
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(searchResult => {
      this.updateSearchResult(searchResult);
      this.searchResult?.artists.forEach(artist => {
        const navigationItem = new NavigationItem(artist.id, () => this.goToArtist(artist));
        this.navigationItems.push(navigationItem);
        this.idToNavigationItem[navigationItem.id] = navigationItem;
      });
      this.searchResult?.songs.forEach(song => {
        const navigationItem = new NavigationItem(song.id, () => this.goToSong(song));
        navigationItem.liked = this.playlistService.isLikedSong(song.id);
        this.navigationItems.push(navigationItem);
        this.idToNavigationItem[navigationItem.id] = navigationItem;
      });
      this.searchResult?.albums.forEach(album => {
        const navigationItem = new NavigationItem(album.id, () => this.goToAlbum(album));
        this.navigationItems.push(navigationItem);
        this.idToNavigationItem[navigationItem.id] = navigationItem;
      });
      if (this.navigationItems.length > 0) {
        this.selectNavigationItem(0);
      }
    });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlist => {
      this.navigationItems.forEach(navigationItem => navigationItem.liked = false);
      playlist?.songs.forEach(song => {
        const navigationItem = this.idToNavigationItem[song.song.id];
        if (navigationItem) {
          navigationItem.liked = true;
        }
      });
    });

    fromEvent(window.document.body, 'mousedown').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      let checkElement: Node | null = event.target as Node;
      let clickWithinContainer = false;
      do {
        clickWithinContainer = this.containerElement.nativeElement === checkElement;
        checkElement = (checkElement as Node).parentNode;
      } while (!clickWithinContainer && checkElement);
      if (!clickWithinContainer) {
        this.close();
      }
    });

    fromEvent<KeyboardEvent>(window.document.body, 'keydown').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      if (event.ctrlKey && event.shiftKey && event.code === 'KeyF') {
        this.inputElement.nativeElement.focus();
        event.preventDefault();
      }
    });
  }

  ngAfterViewInit(): void {
    fromEvent<FocusEvent>(this.inputElement.nativeElement, 'focus').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      setTimeout(() => this.inputElement.nativeElement.select());
    });
  }

  private close() {
    this.updateSearchResult(undefined);
    this.open = false;
  }

  private updateSearchResult(searchResult: SearchResult | undefined) {
    this.searchResult = searchResult;
    this.navigationItems = [];
    this.idToNavigationItem = {};
    this.searchResultsElement.nativeElement.scrollTop = 0;
    requestAnimationFrame(() => this.searchResultsElement.nativeElement.scrollTop = 0);
  }

  protected onInputChange(event: Event) {
    this.inputChangeSubject.next((event.target as any).value);
  }

  protected onFocusIn() {
    if (!this.open && this.lastSearchQuery) {
      this.searchRequestSubject.next(this.lastSearchQuery);
    }
    this.open = true;
  }

  protected onInputKeyDown(event: KeyboardEvent) {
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
        this.moveNavigationIndex(4, true, false);
        event.preventDefault();
        break;
      case 'PageUp':
        this.moveNavigationIndex(4, false, false);
        event.preventDefault();
        break;
      case 'Enter': {
        if (event.target instanceof HTMLButtonElement) {
          return;
        }
        const selectedIndex = this.indexOfSelectedNavigationItem();
        if (selectedIndex !== undefined) {
          this.navigationItems[selectedIndex].activate();
          this.inputElement.nativeElement.blur();
        }
        event.preventDefault();
        break;
      }
      case 'Escape':
        this.close();
        this.inputElement.nativeElement.blur();
        event.preventDefault();
        break;
    }
  }

  private indexOfSelectedNavigationItem() {
    return this.navigationItems.findIndex(next => next.selected);
  }

  private moveNavigationIndex(value: number, next: boolean, loop = true) {
    const selectedIndex = this.indexOfSelectedNavigationItem();
    let indexToSelect: number | undefined = next ? selectedIndex + value : selectedIndex - value;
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
      this.selectNavigationItem(indexToSelect);
    }
  }

  private selectNavigationItem(index: number) {
    this.navigationItems.forEach(next => next.selected = false);
    this.navigationItems[index].selected = true;
    const selectedElement = this.linkElements.toArray()[index];
    // Element could be not shown yet, therefore undefined is fine.
    if (selectedElement) {
      scrollIntoElement(selectedElement.nativeElement, false);
    }
  }

  protected isTopTrack(song: Song): boolean {
    return this.libraryService.isTopTrack(song);
  }

  protected selectSong(song: Song, event?: MouseEvent) {
    if (event && (event.altKey || event.button !== 0)) {
      return;
    }
    this.selectNavigationItem(this.navigationItems.indexOf(this.idToNavigationItem[song.id]));
  }

  protected goToSong(song: Song, event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    this.libraryService.selectArtistAndMakeDefault(song.album.artist);
    this.libraryService.selectSong(song);
    this.libraryService.requestScrollToSong(song);
    this.close();
  }

  protected selectAlbum(album: Album, event?: MouseEvent) {
    if (event && (event.altKey || event.button !== 0)) {
      return;
    }
    this.selectNavigationItem(this.navigationItems.indexOf(this.idToNavigationItem[album.id]));
  }

  protected goToAlbum(album: Album, event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    this.libraryService.selectArtistAndMakeDefault(album.artist);
    this.libraryService.requestScrollToAlbum(album);
    this.close();
  }

  protected selectArtist(artist: Artist, event?: MouseEvent) {
    if (event && (event.altKey || event.button !== 0)) {
      return;
    }
    this.selectNavigationItem(this.navigationItems.indexOf(this.idToNavigationItem[artist.id]));
  }

  protected goToArtist(artist: Artist, event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    this.libraryService.selectArtistAndMakeDefault(artist);
    this.libraryService.requestScrollToArtist(artist);
    this.close();
  }
}
