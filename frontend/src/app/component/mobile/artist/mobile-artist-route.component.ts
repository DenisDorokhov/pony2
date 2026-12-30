import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationEnd, NavigationSkipped, NavigationSkippedCode, Router} from '@angular/router';
import {catchError, EMPTY, filter, map, merge, Observable, switchMap} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {Album, AlbumSongs, Artist, ArtistSongs, PlaylistSongs, Song} from '../../../domain/library.model';
import {AlbumSortingOrder, LibraryService} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {PlaybackMode, PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {MobileAlbumComponent} from '../album/mobile-album.component';
import {MobilePanelId, readMobileNavigationState} from '../mobile-navigation.model';
import {MobileArtistActionsComponent} from './mobile-artist-actions.component';
import {MobileArtistComponent} from './mobile-artist.component';

@Component({
  imports: [MobileAlbumComponent, MobileArtistActionsComponent, MobileArtistComponent],
  templateUrl: './mobile-artist-route.component.html',
  styleUrl: './mobile-artist-route.component.scss',
})
export class MobileArtistRouteComponent implements OnInit {

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected artistSongs: ArtistSongs | undefined;
  protected albumSongs: AlbumSongs | undefined;
  protected initialArtist: Artist | undefined;
  protected initialAlbum: Album | undefined;
  protected albumId: string | null = null;
  protected scrollSongId: string | null = null;
  protected navigationId = 0;
  protected loadingState = LoadingState.LOADING;
  protected sort = AlbumSortingOrder.YEAR_DESCENDING;
  protected artistScrollOffset: number | undefined;
  protected likedAndTopSongs: Song[] = [];
  protected likeCount = 0;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly destroyRef = inject(DestroyRef);
  private requestedSong: {id: string; play: boolean} | undefined;
  private likePlaylist: PlaylistSongs | undefined;

  ngOnInit(): void {
    this.libraryService.observeAlbumSortingOrder().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sort => {
      this.sort = sort;
      if (this.artistSongs) {
        this.libraryService.sortArtistSongs(this.artistSongs);
      }
    });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(likePlaylist => {
      this.likePlaylist = likePlaylist;
      this.updateArtistLikes();
    });
    this.router.events.pipe(
      filter((event): event is NavigationEnd | NavigationSkipped => event instanceof NavigationEnd ||
        (event instanceof NavigationSkipped && event.code === NavigationSkippedCode.IgnoredSameUrlNavigation)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(event => {
      const initialData = this.router.currentNavigation()?.extras.info;
      if (event.id !== this.navigationId && initialData instanceof Song && initialData.album.id === this.albumId) {
        this.navigationId = event.id;
        this.requestedSong = {id: initialData.id, play: false};
        this.updateScrollSong();
      }
    });
    merge(
      this.route.paramMap.pipe(map(() => false)),
      this.libraryService.observeRefreshRequest().pipe(map(() => true)),
    ).pipe(
      switchMap(refresh => this.loadArtistSongs(refresh)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(artistSongs => {
      for (const album of artistSongs.albumSongs) {
        album.songs.sort(Song.compare);
      }
      const albumWasLoaded = !!this.albumSongs;
      this.artistSongs = artistSongs;
      this.updateAlbumSongs();
      this.updateArtistLikes();
      if (!albumWasLoaded) {
        this.updateScrollSong();
      }
      this.loadingState = LoadingState.LOADED;
      this.playRequestedSong();
    });
  }

  private loadArtistSongs(refresh: boolean): Observable<ArtistSongs> {
    const params = this.route.snapshot.paramMap;
    const artistId = params.get('artistId');
    const albumId = params.get('albumId');
    if (!refresh) {
      const navigation = this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation();
      const initialData = navigation?.extras.info;
      const song = initialData instanceof Song ? initialData : undefined;
      const artist = initialData instanceof Artist ? initialData : undefined;
      const album = initialData instanceof Album ? initialData : song?.album;
      this.initialArtist = artistId ? (artist?.id === artistId ? artist : this.libraryService.findCachedArtist(artistId)) : undefined;
      this.initialAlbum = album?.id === albumId ? album : undefined;
      this.requestedSong = song ? {
        id: song.id,
        play: readMobileNavigationState(navigation?.extras.state).playSong === true,
      } : undefined;
      this.navigationId = navigation?.id ?? 0;
      this.albumId = albumId;
      this.updateAlbumSongs();
      if (this.albumSongs || (artistId && this.artistSongs?.artist.id === artistId)) {
        this.updateScrollSong();
        this.playRequestedSong();
        return EMPTY;
      }
      this.loadingState = LoadingState.LOADING;
      this.artistScrollOffset = undefined;
      this.artistSongs = undefined;
      this.albumSongs = undefined;
      this.scrollSongId = null;
      this.updateArtistLikes();
    }
    const request = albumId ? this.libraryService.getArtistSongsByAlbumId(albumId) :
      this.libraryService.getArtistSongs(artistId!);
    return request.pipe(catchError(() => {
      if (this.requestedSong) {
        this.requestedSong.play = false;
      }
      this.loadingState = this.artistSongs ? LoadingState.LOADED : LoadingState.ERROR;
      return EMPTY;
    }));
  }

  private playRequestedSong(): void {
    if (this.requestedSong?.play) {
      this.requestedSong.play = false;
      this.playArtist(this.requestedSong.id);
    }
  }

  private updateAlbumSongs(): void {
    this.albumSongs = this.artistSongs?.albumSongs.find(album => album.album.id === this.albumId);
  }

  private updateArtistLikes(): void {
    if (!this.artistSongs) {
      this.likeCount = 0;
      this.likedAndTopSongs = [];
      return;
    }
    const artistId = this.artistSongs.artist.id;
    const likedSongs = (this.likePlaylist?.songs ?? [])
      .filter(entry => entry.song.album.artist.id === artistId)
      .sort((entry1, entry2) => entry1.creationDate.getTime() - entry2.creationDate.getTime())
      .map(entry => entry.song);
    const likedSongIds = new Set(likedSongs.map(song => song.id));
    const songs = this.collectArtistSongs();
    const topSongs = (this.artistSongs.artist.discoveryData?.topSongIds ?? [])
      .filter(songId => !likedSongIds.has(songId))
      .map(songId => songs.find(song => song.id === songId))
      .filter((song): song is Song => song !== undefined);
    this.likeCount = likedSongs.length;
    this.likedAndTopSongs = [...likedSongs, ...topSongs];
  }

  private updateScrollSong(): void {
    const songs = this.albumSongs?.songs;
    const currentSongId = this.playbackService.currentSong?.id;
    this.scrollSongId = songs?.find(song => song.id === this.requestedSong?.id)?.id ??
      songs?.find(song => song.id === currentSongId)?.id ?? null;
  }

  protected changeSort(sort: AlbumSortingOrder): void {
    this.libraryService.updateAlbumSortingOrder(sort);
  }

  protected playArtist(songId?: string): void {
    const songs = this.collectArtistSongs();
    if (songs.length) {
      const startSongId = songId ?? this.artistSongs?.artist.discoveryData?.topSongIds
        .find(id => songs.some(candidate => candidate.id === id));
      const index = songs.findIndex(candidate => candidate.id === startSongId);
      if (songId !== undefined && (index < 0 || songs[index].album.id !== this.albumId)) {
        return;
      }
      this.playbackService.switchQueue(songs, Math.max(0, index));
    }
  }

  private collectArtistSongs(): Song[] {
    return this.artistSongs?.albumSongs.flatMap(album => album.songs) ?? [];
  }

  protected switchQueue(song: Song): void {
    const songs = this.collectArtistSongs();
    const index = songs.findIndex(next => next.id === song.id);
    if (index >= 0) {
      this.playbackService.switchListQueueTail(songs, index);
    }
  }

  protected playArtistLike(song: Song): void {
    const index = this.likedAndTopSongs.findIndex(next => next.id === song.id);
    if (index >= 0) {
      this.playbackService.switchQueue(this.collectArtistLikesQueue(), index);
    }
  }

  private collectArtistLikesQueue(): Song[] {
    return [...this.likedAndTopSongs, ...this.collectArtistSongs()];
  }

  protected switchArtistLikesQueue(song: Song): void {
    const index = this.likedAndTopSongs.findIndex(next => next.id === song.id);
    if (index >= 0) {
      this.playbackService.switchListQueueTail(this.collectArtistLikesQueue(), index);
    }
  }

  protected get hasArtistSongs(): boolean {
    return !!this.artistSongs?.albumSongs.some(album => album.songs.length);
  }

  protected startArtistShuffle(): void {
    this.playRandomArtistSongAndSwitchMode(PlaybackMode.SHUFFLE);
  }

  protected startArtistRadio(): void {
    this.playRandomArtistSongAndSwitchMode(PlaybackMode.RADIO);
  }

  private playRandomArtistSongAndSwitchMode(mode: PlaybackMode): void {
    const songs = this.collectArtistSongs();
    if (songs.length) {
      const index = Math.floor(Math.random() * songs.length);
      this.playbackService.mode = PlaybackMode.NORMAL;
      this.playbackService.switchQueue(songs, index);
      this.playbackService.mode = mode;
    }
  }
}
