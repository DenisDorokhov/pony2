import {Component, DestroyRef, ElementRef, inject, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {Subscription} from 'rxjs';
import {AlbumSongs, Artist, ArtistSongs, Genre, PlaylistSongs, Song} from '../../../domain/library.model';
import {AlbumSortingOrder, LibraryService} from '../../../service/library.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {CountryService} from '../../../service/country.service';
import {DesktopArtistDiscoveryTasksComponent} from '../admin/discovery/desktop-artist-discovery-tasks.component';
import {PlaybackMode, PlaybackService} from '../../../service/playback.service';
import {LoadingState} from '../../../domain/common.model';
import {UserDto} from '../../../domain/user.dto';
import {AuthenticationService} from '../../../service/authentication.service';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {DesktopMenuIconComponent} from '../common/desktop-menu-icon.component';
import {DesktopAlbumComponent, Disc} from './desktop-album.component';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {PlaylistService} from '../../../service/playlist.service';
import {
  NgbDropdown,
  NgbDropdownButtonItem,
  NgbDropdownItem,
  NgbDropdownMenu,
  NgbDropdownToggle,
  NgbModal
} from '@ng-bootstrap/ng-bootstrap';
import {DesktopArtistLikesComponent} from '../artist/desktop-artist-likes.component';
import {DesktopArtistBiographyComponent} from '../artist/desktop-artist-biography.component';
import {UnknownGenrePipe} from '../../common/unknown-genre.pipe';
import {DesktopArtistEditComponent} from '../admin/desktop-artist-edit.component';

const MIN_SONGS_PER_COLUMN = 4;

@Component({
  imports: [TranslateModule, LoadingIndicatorComponent, ErrorIndicatorComponent, NoContentIndicatorComponent, DesktopMenuIconComponent, DesktopAlbumComponent, UnknownArtistPipe, UnknownGenrePipe, NgbDropdown, NgbDropdownButtonItem, NgbDropdownItem, NgbDropdownMenu, NgbDropdownToggle],
  selector: 'pony-desktop-album-list',
  templateUrl: './desktop-album-list.component.html',
  styleUrls: ['./desktop-album-list.component.scss']
})
export class DesktopAlbumListComponent implements OnInit {

  protected readonly LoadingState = LoadingState;
  protected readonly AlbumSortingOrder = AlbumSortingOrder;

  protected loadingState = LoadingState.LOADING;
  protected discoveryEnabled = true;
  protected artistSongs!: ArtistSongs;
  protected discsByAlbumId: Record<string, Disc[]> = {};
  protected songColumns = 1;
  protected genreNamesAsString = '';
  protected countryFlagCode: string | undefined;
  protected countryName: string | undefined;
  protected sortingOrder: AlbumSortingOrder | undefined = undefined;

  protected albumCount = 0;
  protected songCount = 0;
  protected likeCount = 0;
  protected likedAndTopTrackCount = 0;

  private readonly libraryService = inject(LibraryService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly countryService = inject(CountryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly translateService = inject(TranslateService);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);

  private genreNames: string[] = [];

  @ViewChild('scrollerElement') private scrollerElement!: ElementRef;

  private likePlaylist: PlaylistSongs | undefined;
  private artistSongsSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(discoveryStatus =>
      this.discoveryEnabled = discoveryStatus?.discoveryEnabled !== false);
    this.libraryService.observeRefreshRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.libraryService.selectedArtist) {
          this.loadArtistSongs(this.libraryService.selectedArtist, true);
        }
      });
    this.libraryService.observeSelectedArtist()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(artist => {
        if (artist) {
          if (this.artistSongs) {
            this.libraryService.deselectSong();
          }
          this.loadArtistSongs(artist);
        }
      });
    this.libraryService.observeArtists()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(artists => {
        if (artists.length == 0) {
          this.loadingState = LoadingState.EMPTY;
        }
      });
    this.libraryService.observeSongPlaybackRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(song => {
        if (this.artistSongs) {
          const songs = this.collectArtistSongs();
          let index = 0;
          if (song) {
            const targetIndex = songs.findIndex(nextSong => nextSong.id === song.id);
            if (targetIndex >= 0) {
              index = targetIndex;
            }
          }
          this.playbackService.switchQueue(songs, index);
        }
      });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(likePlaylist => {
      this.likePlaylist = likePlaylist;
      this.countLikes();
    });
    this.libraryService.observeAlbumSortingOrder().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sortingOrder => {
      const oldSortingOrder = this.sortingOrder;
      this.sortingOrder = sortingOrder;
      if (oldSortingOrder) {
        // Avoid scrolling to top on initial observation.
        this.scrollerElement.nativeElement.scrollTop = 0;
      }
    });
  }

  private collectArtistSongs(): Song[] {
    const songs: Song[] = [];
    this.artistSongs.albumSongs.forEach(albumSongs =>
      albumSongs.songs.forEach(albumSong => songs.push(albumSong)));
    return songs;
  }

  private countLikes() {
    const likedSongs = this.likePlaylist?.songs
      .map(next => next.song)
      .filter(song => song.album.artist.id === this.artistSongs?.artist.id) ?? [];
    const topSongs = this.artistSongs ? this.collectArtistSongs().filter(song => song.isTopTrack) : [];
    this.likeCount = likedSongs.length;
    this.likedAndTopTrackCount = new Set([...likedSongs, ...topSongs].map(song => song.id)).size;
  }

  protected trackByIndex(index: number) {
    return index;
  }

  private loadArtistSongs(artist: Artist, refreshing = false) {
    if (!refreshing) {
      this.loadingState = LoadingState.LOADING;
    }
    if (this.artistSongsSubscription) {
      this.artistSongsSubscription.unsubscribe();
    }
    this.artistSongsSubscription = this.libraryService.getArtistSongs(artist.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: artistSongs => {
          this.albumCount = 0;
          this.songCount = 0;
          this.artistSongs = artistSongs;
          this.discsByAlbumId = {};
          this.songColumns = 1;
          this.countryFlagCode = this.countryService.getFlagCode(artistSongs.artist.discoveryData?.effectiveCountryCode);
          this.countryName = this.countryService.getName(this.countryFlagCode);
          this.genreNames = this.artistSongs.artist.genres.map(genre => {
            if (genre.name) {
              return genre.name;
            }
            return this.translateService.instant('library.genre.unknownLabel');
          });
          this.genreNamesAsString = this.genreNames.join(' · ');
          this.artistSongs.albumSongs.forEach(album => {
            this.albumCount++;
            album.songs.sort(Song.compare);
            album.songs.forEach(() => this.songCount++);
            const discs = this.splitAlbumIntoDiscs(album);
            this.discsByAlbumId[album.album.id] = discs;
            for (const disc of discs) {
              this.songColumns = Math.max(this.songColumns, disc.maxColumns);
            }
          });
          this.countLikes();
          if (
            !refreshing &&
            this.playbackService.currentSong?.album.artist.id === artistSongs.artist.id &&
            !this.libraryService.scrollToSongRequested
          ) {
            this.libraryService.selectSong(this.playbackService.currentSong!);
            this.libraryService.requestScrollToSong(this.playbackService.currentSong!, false);
          }
          this.loadingState = LoadingState.LOADED;
        },
        error: () => {
          if (!refreshing) {
            this.loadingState = LoadingState.ERROR;
          }
        }
      });
  }

  private splitAlbumIntoDiscs(albumSongs: AlbumSongs): Disc[] {
    const songsByDisc = new Map<number, Song[]>();
    for (const song of albumSongs.songs) {
      const discNumber = song.discNumber || 1;
      let songs = songsByDisc.get(discNumber);
      if (!songs) {
        songs = [];
        songsByDisc.set(discNumber, songs);
      }
      songs.push(song);
    }
    const artistName = albumSongs.album.artist.name?.trim().toLowerCase();
    const discs: Disc[] = [];
    for (const [discNumber, songs] of songsByDisc) {
      discs.push({
        discNumber: discNumber === 1 && songsByDisc.size === 1 ? undefined : discNumber,
        showArtist: songs.some(song => song.artistName != null && song.artistName.trim().toLowerCase() !== artistName),
        songs,
        maxColumns: this.calculateMaxColumns(songs.length)
      });
    }
    return discs.sort((a, b) => (a.discNumber ?? 1) - (b.discNumber ?? 1));
  }

  private calculateMaxColumns(songCount: number): number {
    // Narrower layouts can use any smaller column count, so stop at the first invalid split.
    for (let columns = 2; columns <= songCount; columns++) {
      const rows = Math.ceil(songCount / columns);
      const lastColumnSongs = songCount - rows * (columns - 1);
      if (rows < MIN_SONGS_PER_COLUMN || lastColumnSongs < MIN_SONGS_PER_COLUMN - 1) {
        return columns - 1;
      }
    }
    return 1;
  }

  protected switchQueue(song: Song) {
    const songs = this.collectArtistSongs();
    const index = songs.findIndex(nextSong => nextSong.id === song.id);
    this.playbackService.switchListQueueTail(songs, index);
  }

  protected get isAdmin(): boolean {
    return this.authenticationService.currentUser?.role === UserDto.Role.ADMIN;
  }

  protected startArtistShuffle() {
    this.playRandomArtistSongAndSwitchMode(PlaybackMode.SHUFFLE);
  }

  protected startArtistRadio() {
    this.playRandomArtistSongAndSwitchMode(PlaybackMode.RADIO);
  }

  private playRandomArtistSongAndSwitchMode(mode: PlaybackMode) {
    const songs = this.collectArtistSongs();
    if (songs.length === 0) {
      return;
    }
    const index = Math.floor(Math.random() * songs.length);
    this.playbackService.mode = PlaybackMode.NORMAL;
    this.playbackService.switchQueue(songs, index);
    this.playbackService.mode = mode;
  }

  protected openArtistDiscoveryTasks() {
    const modalRef = this.modal.open(DesktopArtistDiscoveryTasksComponent, {size: 'xl'});
    (modalRef.componentInstance as DesktopArtistDiscoveryTasksComponent).artistId = this.artistSongs.artist.id;
  }

  protected editArtist() {
    const modalRef = this.modal.open(DesktopArtistEditComponent, {scrollable: true});
    (modalRef.componentInstance as DesktopArtistEditComponent).artist = this.artistSongs.artist;
  }

  protected openArtistBiography() {
    const modalRef = this.modal.open(DesktopArtistBiographyComponent, {size: 'lg', scrollable: true, centered: true});
    (modalRef.componentInstance as DesktopArtistBiographyComponent).artistId = this.artistSongs.artist.id;
  }

  protected openArtistLikes() {
    const modalRef = this.modal.open(DesktopArtistLikesComponent, {size: 'lg'});
    const desktopArtistLikesComponent: DesktopArtistLikesComponent = modalRef.componentInstance;
    desktopArtistLikesComponent.artistSongs = this.artistSongs;
  }

  protected onCountryClick(countryCode: string) {
    this.libraryService.requestFilterByCountry(countryCode);
  }

  protected onGenreClick(genre: Genre, event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    this.libraryService.requestFilterByGenre(genre);
  }

  protected setSortingOrder(sortingOrder: AlbumSortingOrder) {
    this.libraryService.updateAlbumSortingOrder(sortingOrder);
    this.libraryService.sortArtistSongs(this.artistSongs);
  }
}
