import {HttpClient} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {BehaviorSubject, forkJoin, Observable, Subject} from 'rxjs';
import {distinctUntilChanged, filter, map, tap} from 'rxjs/operators';
import {Album, AlbumSongs, Artist, ArtistBiography, ArtistSongs, Genre, SearchResult, Song} from '../domain/library.model';
import {AuthenticationService} from './authentication.service';
import {
  ArtistDetailsDto,
  ArtistBiographyDto,
  ArtistSongsDto,
  GenreDto,
  RandomSongsRequestDto,
  SearchResultDto,
  SongDetailsDto
} from '../domain/library.dto';
import {InstallationService} from './installation.service';
import {UserDto} from '../domain/user.dto';
import {NativeFileDownloadService} from './native/native-file-download.service';

export interface SongSelection {
  song: Song;
  play: boolean;
}

export interface ScrollToSongRequest {
  song: Song;
  scrollToArtist: boolean;
}

export enum ArtistSortingOrder {
  NAME_ASCENDING = 'NAME_ASCENDING',
  NAME_DESCENDING = 'NAME_DESCENDING',
  MODIFICATION_ASCENDING = 'MODIFICATION_ASCENDING',
  MODIFICATION_DESCENDING = 'MODIFICATION_DESCENDING',
}

export enum AlbumSortingOrder {
  YEAR_ASCENDING = 'YEAR_ASCENDING',
  YEAR_DESCENDING = 'YEAR_DESCENDING',
  NAME_ASCENDING = 'NAME_ASCENDING',
  NAME_DESCENDING = 'NAME_DESCENDING',
  MODIFICATION_ASCENDING = 'MODIFICATION_ASCENDING',
  MODIFICATION_DESCENDING = 'MODIFICATION_DESCENDING',
}

const DEFAULT_ARTIST_SORTING_ORDER = ArtistSortingOrder.NAME_ASCENDING;
const DEFAULT_ALBUM_SORTING_ORDER = AlbumSortingOrder.YEAR_DESCENDING;

const LOCAL_STORAGE_KEY_DEFAULT_ARTIST_ID = 'pony2.LibraryService.defaultArtistId';
const LOCAL_STORAGE_KEY_ARTIST_SORTING_ORDER = 'pony2.LibraryService.artistSortingOrder';
const LOCAL_STORAGE_KEY_ALBUM_SORTING_ORDER = 'pony2.LibraryService.albumSortingOrder';

@Injectable({
  providedIn: 'root'
})
export class LibraryService {

  private readonly authenticationService = inject(AuthenticationService);
  private readonly installationService = inject(InstallationService);
  private readonly httpClient = inject(HttpClient);
  private readonly nativeFileDownloadService = inject(NativeFileDownloadService, {optional: true});

  private genresSubject = new BehaviorSubject<Genre[]>([]);
  private artistsSubject = new BehaviorSubject<Artist[]>([]);
  private artistsById = new Map<string, Artist>();

  private selectedArtistSubject = new BehaviorSubject<Artist | undefined>(undefined);
  private selectedSongSubject = new BehaviorSubject<SongSelection | undefined>(undefined);

  private scrollToArtistRequestSubject = new BehaviorSubject<Artist | undefined>(undefined);
  private scrollToAlbumRequestSubject = new BehaviorSubject<Album | undefined>(undefined);
  private scrollToSongRequestSubject = new BehaviorSubject<ScrollToSongRequest | undefined>(undefined);

  private sortingOrderArtistSubject = new BehaviorSubject<ArtistSortingOrder>(DEFAULT_ARTIST_SORTING_ORDER);
  private sortingOrderAlbumSubject = new BehaviorSubject<AlbumSortingOrder>(DEFAULT_ALBUM_SORTING_ORDER);

  private refreshRequestSubject = new Subject<void>();
  private songPlaybackRequestSubject = new Subject<Song | undefined>();
  private filterByGenreRequestSubject = new Subject<Genre | undefined>();
  private filterByCountryRequestSubject = new Subject<string>();

  private appInForeground = true;

  constructor() {
    this.authenticationService.observeLogout().subscribe(() => {
      this.artistsById.clear();
      this.artistsSubject.next([]);
      this.genresSubject.next([]);
      this.selectedArtistSubject.next(undefined);
      this.selectedSongSubject.next(undefined);
      this.scrollToArtistRequestSubject.next(undefined);
      this.scrollToAlbumRequestSubject.next(undefined);
      this.scrollToSongRequestSubject.next(undefined);
      this.sortingOrderArtistSubject.next(DEFAULT_ARTIST_SORTING_ORDER);
      this.sortingOrderAlbumSubject.next(DEFAULT_ALBUM_SORTING_ORDER);
    });
    this.authenticationService.observeAuthentication().pipe(filter(user => user !== undefined))
      .subscribe(user => {
        const artistSortingOrder = this.findLocalStorageItem(this.resolveArtistSortingOrderLocalStorageKey(user)) as ArtistSortingOrder | undefined;
        const albumSortingOrder = this.findLocalStorageItem(this.resolveAlbumSortingOrderLocalStorageKey(user)) as AlbumSortingOrder | undefined;
        this.sortingOrderArtistSubject.next(artistSortingOrder || DEFAULT_ARTIST_SORTING_ORDER);
        this.sortingOrderAlbumSubject.next(albumSortingOrder || DEFAULT_ALBUM_SORTING_ORDER);
      });
    this.observeRefreshRequest().subscribe(() => {
      this.requestGenres().subscribe();
      this.requestArtists().subscribe();
    });
    window.addEventListener('blur', () => {
      this.appInForeground = false;
    });
    window.addEventListener('focus', () => {
      if (!this.appInForeground && this.installationService.installationStatus?.installed && this.authenticationService.isAuthenticated) {
        this.requestRefresh();
      }
      this.appInForeground = true;
    });
  }

  private storeDefaultArtistId(artistId: string | undefined, user: UserDto | undefined) {
    this.storeLocalStorageItem(this.resolveDefaultArtistLocalStorageKey(user), artistId);
  }

  private storeLocalStorageItem(localStorageKey: string | undefined, value: string | undefined) {
    if (localStorageKey) {
      if (value) {
        window.localStorage.setItem(localStorageKey, value);
      } else {
        window.localStorage.removeItem(localStorageKey);
      }
    }
  }

  private storeArtistSortingOrder(sortingOrder: ArtistSortingOrder | undefined, user: UserDto | undefined) {
    this.storeLocalStorageItem(this.resolveArtistSortingOrderLocalStorageKey(user), sortingOrder);
    this.sortingOrderArtistSubject.next(sortingOrder ?? DEFAULT_ARTIST_SORTING_ORDER);
  }

  private resolveArtistSortingOrderLocalStorageKey(user: UserDto | undefined): string | undefined {
    if (user) {
      return LOCAL_STORAGE_KEY_ARTIST_SORTING_ORDER + '.' + user!.id;
    }
    return undefined;
  }

  private storeAlbumSortingOrder(sortingOrder: AlbumSortingOrder | undefined, user: UserDto | undefined) {
    this.storeLocalStorageItem(this.resolveAlbumSortingOrderLocalStorageKey(user), sortingOrder);
    this.sortingOrderAlbumSubject.next(sortingOrder ?? DEFAULT_ALBUM_SORTING_ORDER);
  }

  private resolveAlbumSortingOrderLocalStorageKey(user: UserDto | undefined): string | undefined {
    if (user) {
      return LOCAL_STORAGE_KEY_ALBUM_SORTING_ORDER + '.' + user!.id;
    }
    return undefined;
  }

  get defaultArtistId(): string | undefined {
    const localStorageKey = this.resolveDefaultArtistLocalStorageKey(this.authenticationService.currentUser);
    return this.findLocalStorageItem(localStorageKey);
  }

  private findLocalStorageItem(localStorageKey: string | undefined): string | undefined {
    if (localStorageKey) {
      return window.localStorage.getItem(localStorageKey) ?? undefined;
    } else {
      return undefined;
    }
  }

  private resolveDefaultArtistLocalStorageKey(user: UserDto | undefined): string | undefined {
    if (user) {
      return LOCAL_STORAGE_KEY_DEFAULT_ARTIST_ID + '.' + user!.id;
    }
    return undefined;
  }

  initialize(): Observable<void> {
    return forkJoin({
      likePlaylist: this.requestGenres(),
      playlists: this.requestArtists()
    }).pipe(
      map(() => undefined),
    );
  }

  observeGenres(): Observable<Genre[]> {
    return this.genresSubject.asObservable();
  }

  requestGenres(): Observable<Genre[]> {
    return this.httpClient.get<GenreDto[]>('/api/library/genres')
      .pipe(
        map(genreDtos => genreDtos.map(genreDto => new Genre(genreDto))),
        tap(genres => this.genresSubject.next(genres)),
      );
  }

  observeArtists(): Observable<Artist[]> {
    return this.artistsSubject.asObservable();
  }

  findCachedArtist(artistId: string): Artist | undefined {
    return this.artistsById.get(artistId);
  }

  isTopTrack(song: Song): boolean {
    const artist = this.artistsById.get(song.album.artist.id);
    if (artist) {
      // Missing discovery data in the cache must override stale top-track data in the song after discovery is disabled.
      return artist.discoveryData?.topSongIds.includes(song.id) ?? false;
    }
    return song.isTopTrack;
  }

  requestArtists(): Observable<Artist[]> {
    return this.httpClient.get<ArtistDetailsDto[]>('/api/library/artists')
      .pipe(
        map(artistDtos => artistDtos.map(artistDto => new Artist(artistDto.artist, artistDto.discoveryData))),
        tap(artists => {
          this.sortArtists(artists);
          this.artistsById = new Map(artists.map(artist => [artist.id, artist]));
          this.artistsSubject.next(artists);
        }),
      );
  }

  sortArtists(artists: Artist[]) {
    const sortingOrder = this.sortingOrderArtistSubject.getValue();
    switch (sortingOrder) {
      case ArtistSortingOrder.NAME_ASCENDING:
        artists.sort(Artist.compareByName);
        break;
      case ArtistSortingOrder.NAME_DESCENDING:
        artists.sort(Artist.compareByName);
        artists.reverse();
        break;
      case ArtistSortingOrder.MODIFICATION_ASCENDING:
        artists.sort(Artist.compareByModificationDate);
        break;
      case ArtistSortingOrder.MODIFICATION_DESCENDING:
        artists.sort(Artist.compareByModificationDate);
        artists.reverse();
        break;
    }
  }

  getArtistSongs(artist: string): Observable<ArtistSongs> {
    return this.getArtistSongsFromUrl(`/api/library/artistSongs/${artist}`);
  }

  getArtistSongsByAlbumId(albumId: string): Observable<ArtistSongs> {
    return this.getArtistSongsFromUrl(`/api/library/artistSongs/byAlbum/${albumId}`);
  }

  private getArtistSongsFromUrl(url: string): Observable<ArtistSongs> {
    return this.httpClient.get<ArtistSongsDto>(url)
      .pipe(
        map(artistSongsDto => {
          const artistSongs = new ArtistSongs(artistSongsDto);
          this.sortArtistSongs(artistSongs);
          return artistSongs;
        }),
      );
  }

  getArtistBiography(artistId: string): Observable<ArtistBiography> {
    return this.httpClient.get<ArtistBiographyDto>(`/api/library/artistBiography/${artistId}`)
      .pipe(map(dto => new ArtistBiography(dto)));
  }

  sortArtistSongs(artistSongs: ArtistSongs) {
    const sortingOrder = this.sortingOrderAlbumSubject.getValue();
    artistSongs.albumSongs = [...artistSongs.albumSongs];
    switch (sortingOrder) {
      case AlbumSortingOrder.NAME_ASCENDING:
        artistSongs.albumSongs.sort(AlbumSongs.compareByName);
        break;
      case AlbumSortingOrder.NAME_DESCENDING:
        artistSongs.albumSongs.sort(AlbumSongs.compareByName);
        artistSongs.albumSongs.reverse();
        break;
      case AlbumSortingOrder.YEAR_ASCENDING:
        artistSongs.albumSongs.sort(AlbumSongs.compareByYear);
        break;
      case AlbumSortingOrder.YEAR_DESCENDING:
        artistSongs.albumSongs.sort(AlbumSongs.compareByYear);
        artistSongs.albumSongs.reverse();
        break;
      case AlbumSortingOrder.MODIFICATION_ASCENDING:
        artistSongs.albumSongs.sort(AlbumSongs.compareByModificationDate);
        break;
      case AlbumSortingOrder.MODIFICATION_DESCENDING:
        artistSongs.albumSongs.sort(AlbumSongs.compareByModificationDate);
        artistSongs.albumSongs.reverse();
        break;
    }
  }

  getSongs(songIds: string[]): Observable<Song[]> {
    return this.httpClient.post<SongDetailsDto[]>('/api/library/songs/fetchByIds', songIds)
      .pipe(
        map(songDetails =>
          songDetails.map(songDetails =>
            this.songDetailsToSong(songDetails)))
      );
  }

  private songDetailsToSong(songDetails: SongDetailsDto): Song {
    return new Song(
      songDetails.song,
      new Album(
        songDetails.albumDetails.album,
        new Artist(songDetails.albumDetails.artist)
      )
    );
  }

  getRandomSongs(request: RandomSongsRequestDto): Observable<Song[]> {
    return this.httpClient.post<SongDetailsDto[]>('/api/library/fetchRandomSongs', request)
      .pipe(
        map(songDetails =>
          songDetails.map(songDetails =>
            this.songDetailsToSong(songDetails)))
      );
  }

  requestRefresh() {
    this.refreshRequestSubject.next();
  }

  observeRefreshRequest(): Observable<void> {
    return this.refreshRequestSubject.asObservable();
  }

  get selectedArtist(): Artist | undefined {
    return this.selectedArtistSubject.value;
  }

  observeSelectedArtist(): Observable<Artist | undefined> {
    return this.selectedArtistSubject.asObservable()
      .pipe(distinctUntilChanged(Artist.equals));
  }

  selectDefaultArtist(artists: Artist[]): Artist | undefined {
    if (artists.length > 0) {
      const defaultArtistId = this.defaultArtistId;
      const defaultArtist = artists
        .find(artist => artist.id === defaultArtistId);
      if (defaultArtist) {
        this.selectArtistAndMakeDefault(defaultArtist);
        return defaultArtist;
      } else {
        this.selectArtistAndMakeDefault(artists[0]);
        return artists[0];
      }
    }
    return undefined;
  }

  selectArtistAndMakeDefault(artist: Artist) {
    this.selectedArtistSubject.next(artist);
    this.storeDefaultArtistId(artist ? artist.id : undefined, this.authenticationService.currentUser);
  }

  deselectArtist() {
    this.selectedArtistSubject.next(undefined);
  }

  get selectedSong(): Song | undefined {
    return this.selectedSongSubject.value?.song;
  }

  observeSelectedSong(): Observable<SongSelection | undefined> {
    return this.selectedSongSubject.asObservable()
      .pipe(distinctUntilChanged((songSelection1, songSelection2) =>
        Song.equals(songSelection1?.song, songSelection2?.song) && songSelection1?.play === songSelection2?.play
      ));
  }

  finishSongSelection() {
    if (this.selectedSongSubject.value) {
      // Avoid repeated playback after behavior subject re-dispatch.
      this.selectedSongSubject.value.play = false;
    }
  }

  selectSong(song: Song, play = false) {
    this.selectedSongSubject.next({ song, play });
  }

  deselectSong() {
    this.selectedSongSubject.next(undefined);
  }

  observeSongPlaybackRequest(): Observable<Song | undefined> {
    return this.songPlaybackRequestSubject.asObservable();
  }

  requestSongPlayback(song?: Song) {
    this.songPlaybackRequestSubject.next(song);
  }

  observeFilterByGenreRequest(): Observable<Genre | undefined> {
    return this.filterByGenreRequestSubject.asObservable();
  }

  requestFilterByGenre(genre: Genre) {
    this.filterByGenreRequestSubject.next(genre);
  }

  observeFilterByCountryRequest(): Observable<string> {
    return this.filterByCountryRequestSubject.asObservable();
  }

  requestFilterByCountry(countryCode: string) {
    this.filterByCountryRequestSubject.next(countryCode);
  }

  observeScrollToArtistRequest(): Observable<Artist> {
    return this.scrollToArtistRequestSubject.asObservable()
      .pipe(filter(artist => artist !== undefined));
  }

  requestScrollToArtist(artist: Artist) {
    this.scrollToArtistRequestSubject.next(artist);
  }

  finishScrollToArtist() {
    this.scrollToArtistRequestSubject.next(undefined);
  }

  observeScrollToAlbumRequest(): Observable<Album> {
    return this.scrollToAlbumRequestSubject.asObservable()
      .pipe(filter(album => album !== undefined));
  }

  requestScrollToAlbum(album: Album) {
    this.scrollToAlbumRequestSubject.next(album);
  }

  finishScrollToAlbum() {
    this.scrollToAlbumRequestSubject.next(undefined);
  }

  observeScrollToSongRequest(): Observable<ScrollToSongRequest> {
    return this.scrollToSongRequestSubject.asObservable()
      .pipe(filter(request => request !== undefined));
  }

  requestScrollToSong(song: Song, scrollToArtist = true) {
    this.scrollToSongRequestSubject.next({song, scrollToArtist});
  }

  finishScrollToSong() {
    this.scrollToSongRequestSubject.next(undefined);
  }

  get scrollToSongRequested(): boolean {
    return this.scrollToSongRequestSubject.getValue() !== undefined;
  }

  search(query: string): Observable<SearchResult> {
    return this.httpClient.get<SearchResultDto>('/api/library/search', { params: {query} })
      .pipe(
        map(searchResultDto => new SearchResult(searchResultDto))
      );
  }

  reBuildSearchIndex(): Observable<void> {
    return this.httpClient.post<void>('/api/admin/library/reBuildSearchIndex', null);
  }

  reGenerateArtworkThumbnails(): Observable<void> {
    return this.httpClient.post<void>('/api/admin/library/reGenerateArtworkThumbnails', null);
  }

  cleanDiscoveryData(deleteOverrides: boolean): Observable<void> {
    return this.httpClient.delete<void>('/api/admin/discovery/data', {params: {deleteOverrides}});
  }

  clearDiscoveryCache(region?: string): Observable<void> {
    return this.httpClient.delete<void>('/api/admin/discovery/cache', {
      params: region ? {region} : {}
    });
  }

  observeArtistSortingOrder(): Observable<ArtistSortingOrder> {
    return this.sortingOrderArtistSubject.asObservable()
      .pipe(distinctUntilChanged());
  }

  updateArtistSortingOrder(sortingOrder: ArtistSortingOrder) {
    const oldSortingOrder = this.sortingOrderArtistSubject.getValue();
    this.storeArtistSortingOrder(sortingOrder, this.authenticationService.currentUser);
    if (oldSortingOrder !== sortingOrder) {
      const artists = [...this.artistsSubject.getValue()];
      this.sortArtists(artists);
      this.artistsSubject.next(artists);
    }
  }

  observeAlbumSortingOrder(): Observable<AlbumSortingOrder> {
    return this.sortingOrderAlbumSubject.asObservable()
      .pipe(distinctUntilChanged());
  }

  updateAlbumSortingOrder(sortingOrder: AlbumSortingOrder) {
    this.storeAlbumSortingOrder(sortingOrder, this.authenticationService.currentUser);
  }

  downloadSong(id: string) {
    this.downloadFile(`/api/file/export/song/${id}`);
  }

  private downloadFile(path: string) {
    if (this.nativeFileDownloadService) {
      void this.nativeFileDownloadService.download(path);
    } else {
      window.open(path, '_blank', '');
    }
  }

  downloadAlbum(id: string) {
    this.downloadFile(`/api/file/export/album/${id}`);
  }

  downloadLlmEvaluation() {
    window.open('/api/admin/llm/evaluation', '_blank', '');
  }
}
