import {Component, DestroyRef, ElementRef, EventEmitter, inject, Input, OnDestroy, OnInit, Output, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CdkDrag, CdkDragDrop, CdkDropList} from '@angular/cdk/drag-drop';
import {
  CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport
} from '@angular/cdk/scrolling';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize} from 'rxjs';
import {PlaybackHistorySong, PlaylistSong, Song} from '../../../domain/library.model';
import {UnknownAlbumPipe} from '../../../pipe/unknown-album.pipe';
import {UnknownArtistPipe} from '../../../pipe/unknown-artist.pipe';
import {UnknownSongPipe} from '../../../pipe/unknown-song.pipe';
import {PlaybackState} from '../../../service/audio-player.service';
import {LibraryService} from '../../../service/library.service';
import {MobileOverlayService} from '../../../service/mobile-overlay.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {formatTimeDifference} from '../../../utils/format.utils';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {MobilePanelDirective} from './mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from './mobile-playlist-add-song.component';
import {MobileTouchPressDirective} from './mobile-touch-press.directive';

@Component({
  imports: [
    CdkDrag, CdkDropList, CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport,
    ImageLoaderComponent, MobilePanelDirective, MobilePlaylistAddSongComponent, MobileTouchPressDirective,
    TranslateModule, UnknownAlbumPipe, UnknownArtistPipe, UnknownSongPipe,
  ],
  selector: 'pony-mobile-song-list',
  templateUrl: './mobile-song-list.component.html',
  styleUrl: './mobile-song-list.component.scss',
})
export class MobileSongListComponent implements OnInit, OnDestroy {

  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly libraryService = inject(LibraryService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly overlays = inject(MobileOverlayService);

  @Input() entries: (PlaylistSong | PlaybackHistorySong)[] = [];
  @Input() active = true;
  @Input() showPlayedAt = false;
  @Input() reorderable = false;
  @Input() removable = false;
  @Input() saving = false;

  @Output() songRemoved = new EventEmitter<string>();
  @Output() songMoved = new EventEmitter<{from: number; to: number}>();
  @Output() scrolled = new EventEmitter<number>();

  @ViewChild('scroller', {static: true}) private scroller!: ElementRef<HTMLElement>;
  @ViewChild(CdkVirtualScrollViewport, {static: true}) private viewport!: CdkVirtualScrollViewport;

  private scrollFrame: number | undefined;
  private drag: {entries: (PlaylistSong | PlaybackHistorySong)[]; index: number} | undefined;
  private favoriteIds = new Set<string>();

  protected readonly rowHeight = 52;
  protected readonly dragDelay = {touch: 250, mouse: 0};
  protected readonly pendingFavorites = new Map<string, boolean>();
  protected currentSongId: string | undefined;
  protected isPlaying = false;
  protected actionEntry: PlaylistSong | PlaybackHistorySong | undefined;

  ngOnInit(): void {
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      this.currentSongId = event.song?.id;
      this.isPlaying = event.state === PlaybackState.PLAYING || event.state === PlaybackState.LOADING;
    });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlist => {
      this.favoriteIds = new Set(playlist?.songs.map(entry => entry.song.id));
    });
  }

  ngOnDestroy(): void {
    if (this.scrollFrame !== undefined) {
      cancelAnimationFrame(this.scrollFrame);
    }
  }

  restoreOffset(offset: number): void {
    if (this.scrollFrame !== undefined) {
      cancelAnimationFrame(this.scrollFrame);
    }
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = undefined;
      this.viewport.checkViewportSize();
      this.scroller.nativeElement.scrollTop = offset;
    });
  }

  protected trackByEntry(_: number, entry: PlaylistSong | PlaybackHistorySong): string {
    return entry.id;
  }

  protected formatPlayedAt(entry: PlaybackHistorySong): string {
    return formatTimeDifference((Date.now() - entry.creationDate.getTime()) / 1000, this.translateService);
  }

  protected playOrPause(index: number): void {
    if (this.entries[index]?.song.id === this.currentSongId) {
      this.playbackService.playOrPause();
    } else {
      this.playbackService.switchQueue(this.entries.map(entry => entry.song), index);
    }
  }

  protected isTopTrack(song: Song): boolean {
    return this.libraryService.isTopTrack(song);
  }

  protected isFavorite(song: Song): boolean {
    return this.pendingFavorites.get(song.id) ?? this.favoriteIds.has(song.id);
  }

  protected toggleFavorite(song: Song): void {
    if (this.saving || this.pendingFavorites.has(song.id)) {
      return;
    }
    const liked = this.favoriteIds.has(song.id);
    this.pendingFavorites.set(song.id, !liked);
    const request = liked ? this.playlistService.unlikeSong(song.id) : this.playlistService.likeSong(song.id);
    request.pipe(finalize(() => this.pendingFavorites.delete(song.id))).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTitle' : 'library.song.likeNotificationTitle'),
        this.translateService.instant(liked ? 'library.song.unlikeNotificationTextFailure' : 'library.song.likeNotificationTextFailure'),
      ),
    });
  }

  protected async showSongActions(entry: PlaylistSong | PlaybackHistorySong): Promise<void> {
    if (await this.overlays.show('list-song-actions')) {
      this.actionEntry = entry;
    }
  }

  protected playNext(song: Song): void {
    this.playbackService.playNext(song);
  }

  protected addToQueue(song: Song): void {
    this.playbackService.addToQueue(song);
  }

  protected switchQueue(entryId: string): void {
    const index = this.entries.findIndex(entry => entry.id === entryId);
    if (index >= 0) {
      this.playbackService.switchListQueueTail(this.entries.map(entry => entry.song), index);
    }
  }

  protected createQueue(song: Song): void {
    this.playbackService.createQueue(song);
  }

  protected download(song: Song): void {
    this.libraryService.downloadSong(song.id);
  }

  protected startDrag(index: number): void {
    this.drag = {entries: this.entries, index};
  }

  protected dropSong(event: CdkDragDrop<(PlaylistSong | PlaybackHistorySong)[]>): void {
    const drag = this.drag;
    this.drag = undefined;
    if (drag?.entries === this.entries && this.reorderable && !this.saving && !this.pendingFavorites.size &&
      event.isPointerOverContainer && event.event.type !== 'touchcancel' && event.currentIndex !== event.previousIndex) {
      const to = drag.index - event.previousIndex + event.currentIndex;
      this.songMoved.emit({from: drag.index, to});
    }
  }

  protected onWheel(event: WheelEvent): void {
    if (this.drag) {
      event.preventDefault();
    }
  }
}
