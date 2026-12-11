import {afterNextRender, Component, DestroyRef, inject, Input, OnInit, viewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {DesktopLargeSongComponent} from '../song/desktop-large-song.component';
import {ArtistSongs, Song} from '../../../domain/library.model';
import {PlaylistService} from '../../../service/playlist.service';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {PlaybackService} from '../../../service/playback.service';
import {PlaybackEvent} from '../../../service/audio-player.service';
import {LibraryService} from '../../../service/library.service';
import {NotificationService} from '../../../service/notification.service';

@Component({
  imports: [TranslateModule, DesktopLargeSongComponent, CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport],
  selector: 'pony-desktop-artist-likes',
  templateUrl: './desktop-artist-likes.component.html',
  styleUrls: ['./desktop-artist-likes.component.scss']
})
export class DesktopArtistLikesComponent implements OnInit {

  @Input()
  artistSongs!: ArtistSongs;

  protected readonly activeModal = inject(NgbActiveModal);
  protected readonly rowHeight = DesktopLargeSongComponent.HEIGHT;
  protected readonly viewPortPadding = 16;
  protected songs: Song[] = [];
  protected likeCount = 0;
  protected lastPlaybackEvent: PlaybackEvent | undefined;
  protected selectedIndex = -1;

  private readonly playlistService = inject(PlaylistService);
  private readonly playbackService = inject(PlaybackService);
  private readonly libraryService = inject(LibraryService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly viewport = viewChild.required(CdkVirtualScrollViewport);

  constructor() {
    afterNextRender(() => {
      const currentSongId = this.lastPlaybackEvent?.song?.id;
      const index = this.songs.findIndex(song => song.id === currentSongId);
      if (index >= 0) {
        const viewport = this.viewport();
        const rowCenter = this.viewPortPadding + (index + 0.5) * this.rowHeight;
        const viewportHeight = viewport.scrollable.measureViewportSize('vertical');
        viewport.scrollToOffset(Math.max(0, rowCenter - viewportHeight / 2));
        viewport.checkViewportSize();
      }
    });
  }

  ngOnInit(): void {
    const artistSongs = this.artistSongs.albumSongs.flatMap(albumSongs => albumSongs.songs);
    const topSongs = (this.artistSongs.artist.discoveryData?.topSongIds ?? [])
      .map(songId => artistSongs.find(song => song.id === songId))
      .filter((song): song is Song => song !== undefined);
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(likePlaylist => {
      const likedSongs = [...likePlaylist ? likePlaylist.songs : []]
        .sort((song1, song2) => song1.creationDate.getTime() - song2.creationDate.getTime())
        .map(next => next.song)
        .filter(song => song.album.artist.id === this.artistSongs.artist.id);
      const likedSongIds = new Set(likedSongs.map(song => song.id));
      this.likeCount = likedSongs.length;
      this.songs = [...likedSongs, ...topSongs.filter(song => !likedSongIds.has(song.id))];
    });
    this.playbackService.observePlaybackEvent()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(playbackEvent => this.lastPlaybackEvent = playbackEvent);
  }

  protected switchQueue(index: number) {
    this.playbackService.switchQueue(this.collectSongs(), index);
  }

  private collectSongs(): Song[] {
    const songs: Song[] = [...this.songs];
    this.artistSongs.albumSongs.forEach(albumSongs =>
      albumSongs.songs.forEach(albumSong => songs.push(albumSong)));
    return songs;
  }

  protected switchQueueTail(index: number) {
    this.playbackService.switchListQueueTail(this.collectSongs(), index);
  }

  protected selectIndex(i: number) {
    this.selectedIndex = i;
  }

  protected onPlaybackClick(index: number) {
    if (this.songs[index].id === this.lastPlaybackEvent?.song?.id) {
      this.playbackService.playOrPause();
    } else {
      this.switchQueue(index);
    }
  }

  protected goToSong(song: Song) {
    this.libraryService.selectArtistAndMakeDefault(song.album.artist);
    this.libraryService.selectSong(song);
    this.libraryService.requestScrollToSong(song);
    this.activeModal.close();
  }

  protected onRemovalRequested(song: Song) {
    this.playlistService.unlikeSong(song.id).subscribe({
      error: () => {
        this.notificationService.error(
          this.translateService.instant('library.song.unlikeNotificationTitle'),
          this.translateService.instant('library.song.unlikeNotificationTextFailure')
        );
      }
    });
  }
}
