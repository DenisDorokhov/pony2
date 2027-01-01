import {Component, DestroyRef, ElementRef, inject, Input, NgZone, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {
  catchError, concat, distinctUntilChanged, EMPTY, filter, finalize, fromEvent, map, Subject, Subscription, switchMap, takeUntil, timer
} from 'rxjs';
import {LoadingState} from '../../domain/common.model';
import {Album, Artist, ArtistSongs, SearchResult, Song} from '../../domain/library.model';
import {UnknownAlbumPipe} from '../common/unknown-album.pipe';
import {UnknownArtistPipe} from '../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../common/unknown-song.pipe';
import {LibraryService} from '../../service/library.service';
import {MobileViewOverlayService} from '../../service/mobile/mobile-view-overlay.service';
import {NotificationService} from '../../service/notification.service';
import {PlaybackMode, PlaybackService} from '../../service/playback.service';
import {PlaylistService} from '../../service/playlist.service';
import {isAndroid} from '../../utils/platform.utils';
import {ArtistSubtitlePipe} from '../common/artist-subtitle.pipe';
import {ErrorIndicatorComponent} from '../common/error-indicator.component';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {LoadingIndicatorComponent} from '../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../common/no-content-indicator.component';
import {MobileActionArtworkComponent} from './mobile-action-artwork.component';
import {MobileMenuButtonComponent} from './mobile-menu-button.component';
import {MobilePanelId} from './mobile-navigation.model';
import {MobilePanelDirective} from './mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from './playlist/mobile-playlist-add-song.component';

@Component({
  imports: [
    RouterLink, TranslateModule, ArtistSubtitlePipe, ImageLoaderComponent, LoadingIndicatorComponent,
    ErrorIndicatorComponent, NoContentIndicatorComponent, UnknownArtistPipe, UnknownAlbumPipe, UnknownSongPipe,
    MobileActionArtworkComponent, MobileMenuButtonComponent, MobilePanelDirective, MobilePlaylistAddSongComponent,
  ],
  selector: 'pony-mobile-search',
  templateUrl: './mobile-search.component.html',
  styleUrl: './mobile-search.component.scss',
})
export class MobileSearchComponent implements OnInit {

  protected readonly LoadingState = LoadingState;
  protected readonly Artist = Artist;
  protected readonly Song = Song;
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly pendingFavorites = new Set<string>();
  protected actionItem: Artist | Album | Song | undefined;
  protected resultPress: {timer: Subscription; triggered: boolean} | undefined;
  protected playlistSongs: Song[] = [];
  protected query = '';
  protected loadingState: LoadingState | undefined;
  protected searchResult: SearchResult | undefined;
  protected likedSongIds = new Set<string>();

  private readonly libraryService = inject(LibraryService);
  private readonly notificationService = inject(NotificationService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly translateService = inject(TranslateService);
  private readonly ngZone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly queryChanges = new Subject<string>();
  private readonly searchClosed = new Subject<void>();
  private queryInputElement?: HTMLInputElement;
  private scrollOffset = 0;
  private _active = false;

  @ViewChild('results', {static: true})
  private results!: ElementRef<HTMLElement>;

  @ViewChild('queryInput')
  private set queryInput(element: ElementRef<HTMLInputElement> | undefined) {
    this.queryInputElement = element?.nativeElement;
    if (this.loadingState !== LoadingState.LOADED) {
      this.queryInputElement?.focus();
    }
  }

  @Input()
  get active(): boolean {
    return this._active;
  }

  set active(active: boolean) {
    if (!active) {
      this.cancelResultPress();
      this.searchClosed.next();
      if (this.results?.nativeElement.clientHeight) {
        this.scrollOffset = this.results.nativeElement.scrollTop;
      }
    }
    this._active = active;
    if (active && this.scrollOffset) {
      requestAnimationFrame(() => {
        if (this.active) {
          this.results.nativeElement.scrollTop = this.scrollOffset;
        }
      });
    }
  }

  ngOnInit(): void {
    this.ngZone.runOutsideAngular(() => this.observeResultSwipes());
    const refresh = isAndroid() ? this.libraryService.observeRefreshRequest().pipe(filter(() => this.active)) : EMPTY;
    this.queryChanges.pipe(
      map(query => query.trim()),
      distinctUntilChanged(),
      switchMap(query => {
        this.cancelResultPress();
        this.searchResult = undefined;
        if (query.length < 2) {
          this.loadingState = undefined;
          return EMPTY;
        }
        this.loadingState = LoadingState.LOADING;
        return concat(timer(200), refresh).pipe(
          switchMap(() => this.libraryService.search(query).pipe(
            catchError(() => {
              this.loadingState = LoadingState.ERROR;
              return EMPTY;
            }),
          )),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(result => {
      this.searchResult = result;
      this.loadingState = result.artists.length || result.songs.length || result.albums.length ?
        LoadingState.LOADED : LoadingState.EMPTY;
    });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlist => {
      this.likedSongIds = new Set(playlist?.songs.map(entry => entry.song.id));
    });
  }

  private observeResultSwipes(): void {
    let startPoint: {x: number; y: number} | undefined;
    fromEvent<TouchEvent>(this.results.nativeElement, 'touchstart', {passive: true})
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({touches}) => {
        startPoint = this.loadingState === LoadingState.LOADED && touches.length === 1 ?
          {x: touches[0].clientX, y: touches[0].clientY} : undefined;
        if (!startPoint) {
          this.cancelResultPress();
        }
      });
    fromEvent<TouchEvent>(this.results.nativeElement, 'touchmove', {passive: true})
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({touches}) => {
        if (!startPoint || touches.length !== 1) {
          return;
        }
        const verticalSwipe = this.isVerticalSwipe(startPoint, touches[0]);
        if (this.resultPress && !this.resultPress.triggered &&
            (verticalSwipe || Math.hypot(touches[0].clientX - startPoint.x, touches[0].clientY - startPoint.y) > 10)) {
          this.cancelResultPress();
        }
        if (verticalSwipe) {
          startPoint = undefined;
          this.queryInputElement?.blur();
        }
      });
  }

  private isVerticalSwipe(start: {x: number; y: number}, current: Touch): boolean {
    const minSwipeDistance = 8;
    const distanceX = Math.abs(current.clientX - start.x);
    const distanceY = Math.abs(current.clientY - start.y);
    return distanceY >= minSwipeDistance && distanceY > distanceX;
  }

  protected search(query: string): void {
    this.query = query;
    this.queryChanges.next(query);
  }

  protected isTopTrack(song: Song): boolean {
    return this.libraryService.isTopTrack(song);
  }

  protected startResultPress(event: TouchEvent, item: Artist | Album | Song): void {
    this.cancelResultPress();
    if (event.touches.length !== 1) {
      return;
    }
    this.resultPress = {
      triggered: false,
      timer: timer(500).pipe(
        takeUntil(fromEvent(this.results.nativeElement, 'scroll')),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => {
        this.resultPress!.triggered = true;
        this.showActions(item);
      }),
    };
  }

  protected endResultPress(event: TouchEvent): void {
    if (this.resultPress?.triggered) {
      event.preventDefault();
    }
    this.cancelResultPress();
  }

  protected cancelResultPress(): void {
    this.resultPress?.timer.unsubscribe();
    this.resultPress = undefined;
  }

  protected async showActions(item: Artist | Album | Song): Promise<void> {
    if (await this.mobileViewOverlayService.show(MobilePanelId.SEARCH_ACTIONS)) {
      this.actionItem = item;
    }
  }

  protected toggleFavorite(song: Song): void {
    const liked = this.likedSongIds.has(song.id);
    this.pendingFavorites.add(song.id);
    const request = liked ? this.playlistService.unlikeSong(song.id) : this.playlistService.likeSong(song.id);
    request.pipe(finalize(() => this.pendingFavorites.delete(song.id))).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTitle' : 'library.song.likeNotificationTitle'),
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTextFailure' : 'library.song.likeNotificationTextFailure'),
      ),
    });
  }

  protected play(item: Artist | Album): void {
    this.withArtistQueue(item, (songs, index) => this.playbackService.switchQueue(songs, index));
  }

  private withArtistQueue(item: Artist | Album | Song, action: (songs: Song[], index: number) => void): void {
    this.loadArtistSongs(item instanceof Song ? item.album : item, artistSongs => {
      const songs = artistSongs.albumSongs.flatMap(album => album.songs.sort(Song.compare));
      let index: number;
      if (item instanceof Artist) {
        const topSongId = artistSongs.artist.discoveryData?.topSongIds.find(id => songs.some(song => song.id === id));
        index = Math.max(0, songs.findIndex(song => song.id === topSongId));
      } else if (item instanceof Album) {
        index = songs.findIndex(song => song.album.id === item.id);
      } else {
        index = songs.findIndex(song => song.album.id === item.album.id && song.id === item.id);
      }
      if (songs[index]) {
        action(songs, index);
      } else {
        this.showActionError('mobile.noSongs');
      }
    });
  }

  private loadArtistSongs(item: Artist | Album, action: (artistSongs: ArtistSongs) => void): void {
    const request = item instanceof Artist ? this.libraryService.getArtistSongs(item.id) :
      this.libraryService.getArtistSongsByAlbumId(item.id);
    request.pipe(takeUntil(this.searchClosed), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: action,
      error: () => this.showActionError('shared.errorIndicatorLabel'),
    });
  }

  private showActionError(message: string): void {
    this.notificationService.error(this.translateService.instant('mobile.search'), this.translateService.instant(message));
  }

  protected startArtistRadio(artist: Artist): void {
    this.playRandomArtistSongAndSwitchMode(artist, PlaybackMode.RADIO);
  }

  private playRandomArtistSongAndSwitchMode(artist: Artist, mode: PlaybackMode): void {
    this.withArtistQueue(artist, songs => {
      this.playbackService.mode = PlaybackMode.NORMAL;
      this.playbackService.switchQueue(songs, Math.floor(Math.random() * songs.length));
      this.playbackService.mode = mode;
    });
  }

  protected startArtistShuffle(artist: Artist): void {
    this.playRandomArtistSongAndSwitchMode(artist, PlaybackMode.SHUFFLE);
  }

  protected playNext(item: Song | Album): void {
    this.withSongs(item, songs => this.playbackService.playListNext(songs));
  }

  private withSongs(item: Song | Album, action: (songs: Song[]) => void): void {
    if (item instanceof Song) {
      action([item]);
      return;
    }
    this.loadArtistSongs(item, artistSongs => {
      const songs = artistSongs.albumSongs.find(album => album.album.id === item.id)?.songs;
      if (songs?.length) {
        action(songs.sort(Song.compare));
      } else {
        this.showActionError('mobile.noSongs');
      }
    });
  }

  protected addToQueue(item: Song | Album): void {
    this.withSongs(item, songs => this.playbackService.addListToQueue(songs));
  }

  protected switchQueue(item: Song | Album): void {
    this.withArtistQueue(item, (songs, index) => this.playbackService.switchListQueueTail(songs, index));
  }

  protected createQueue(item: Song | Album): void {
    this.withSongs(item, songs => this.playbackService.createListQueue(songs));
  }

  protected download(item: Song | Album): void {
    if (item instanceof Song) {
      this.libraryService.downloadSong(item.id);
    } else {
      this.libraryService.downloadAlbum(item.id);
    }
  }

  protected addToPlaylist(item: Song | Album): void {
    this.withSongs(item, songs => {
      if (this.mobileViewOverlayService.has(MobilePanelId.SEARCH_ACTIONS) && this.actionItem === item) {
        this.playlistSongs = songs;
        this.mobileViewOverlayService.replace(MobilePanelId.SEARCH_PLAYLIST);
      }
    });
  }
}
