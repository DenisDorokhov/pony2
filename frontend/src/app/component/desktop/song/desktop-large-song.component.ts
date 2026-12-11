import {Component, DestroyRef, EventEmitter, inject, Input, OnInit, Output} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../../common/unknown-song.pipe';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {UnknownAlbumPipe} from '../../common/unknown-album.pipe';
import {UnknownGenrePipe} from '../../common/unknown-genre.pipe';
import {Playlist, Song} from '../../../domain/library.model';
import {PlaybackState} from '../../../service/audio-player.service';
import {
  NgbDropdown,
  NgbDropdownButtonItem,
  NgbDropdownItem,
  NgbDropdownMenu,
  NgbDropdownToggle,
  NgbModal
} from '@ng-bootstrap/ng-bootstrap';
import {PlaylistService} from '../../../service/playlist.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistDto} from '../../../domain/library.dto';
import {DesktopPlaylistAddSongComponent} from '../playlist/desktop-playlist-add-song.component';
import {DesktopPlaylistEditComponent} from '../playlist/desktop-playlist-edit.component';
import {LibraryService} from '../../../service/library.service';
import {DesktopDropdownCloseOnScrollDirective} from '../common/desktop-dropdown-close-on-scroll.directive';
import {DesktopSelectableButtonDirective} from '../common/desktop-selectable-button.directive';

@Component({
  imports: [
    DesktopSelectableButtonDirective,
    TranslateModule,
    UnknownArtistPipe,
    UnknownSongPipe,
    ImageLoaderComponent,
    UnknownAlbumPipe,
    UnknownGenrePipe,
    NgbDropdown,
    NgbDropdownButtonItem,
    NgbDropdownItem,
    NgbDropdownMenu,
    NgbDropdownToggle,
    DesktopDropdownCloseOnScrollDirective
  ],
  selector: 'pony-desktop-large-song',
  templateUrl: './desktop-large-song.component.html',
  styleUrls: ['./desktop-large-song.component.scss']
})
export class DesktopLargeSongComponent implements OnInit {

  static readonly HEIGHT = 76;
  @Input()
  index!: number;
  @Input()
  overrideIndex: number | undefined;
  @Input()
  selected = false;
  @Input()
  isCurrentSong = false;
  @Input()
  removable = true;
  @Output()
  selectionRequested = new EventEmitter<number>();

  @Output()
  doubleClick = new EventEmitter<number>();
  @Output()
  playOrPauseRequested = new EventEmitter<number>();
  @Output()
  goToSongRequested = new EventEmitter<number>();
  @Output()
  removalRequested = new EventEmitter<number>();
  @Output()
  switchQueueRequested = new EventEmitter<number>();

  protected readonly PlaybackState = PlaybackState;
  protected playbackState: PlaybackState | undefined;
  protected isMouseOver = false;
  protected isLikedSong = false;
  protected topPlaylists: Playlist[] = [];

  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly playbackService = inject(PlaybackService);
  private readonly libraryService = inject(LibraryService);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);
  private _song!: Song;

  protected get isTopTrack(): boolean {
    return this.libraryService.isTopTrack(this.song);
  }

  get song(): Song {
    return this._song;
  }

  @Input()
  set song(song: Song) {
    this._song = song;
    this.refreshLikeState();
  }

  ngOnInit(): void {
    this.playbackService.observePlaybackEvent()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(playbackEvent => this.playbackState = playbackEvent.state);
    this.playlistService.observeLikePlaylist()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshLikeState());
    this.playlistService.observePlaylists()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.topPlaylists = this.playlistService.getTopPlaylists(PlaylistDto.Type.NORMAL));
  }

  private refreshLikeState() {
    this.isLikedSong = !this.song || this.playlistService.isLikedSong(this.song.id);
  }

  protected onMouseMove() {
    this.isMouseOver = true;
  }

  protected onMouseLeave() {
    this.isMouseOver = false;
  }

  protected onPlaybackClick() {
    this.playOrPauseRequested.emit(this.index);
  }

  protected goToSong() {
    this.goToSongRequested.emit(this.index);
  }

  protected removeSong() {
    this.removalRequested.emit(this.index);
  }

  protected select() {
    this.selectionRequested.emit(this.index);
  }

  protected onDoubleClick(event: MouseEvent) {
    let checkElement: Node | null = event.target as Node;
    let isButtonClick = false;
    do {
      isButtonClick = checkElement instanceof HTMLButtonElement && !checkElement.classList.contains('song-link');
      checkElement = (checkElement as Node).parentNode;
    } while (!isButtonClick && checkElement);
    if (!isButtonClick && !event.altKey) {
      this.doubleClick.emit(this.index);
    }
  }

  protected onMouseDown(event: MouseEvent) {
    if (event.altKey) {
      event.stopPropagation();
      return;
    }
    if (event.button !== 0) {
      return;
    }
    this.select();
    // Disable text selection on double click.
    if (event.detail > 1) {
      event.preventDefault();
    }
  }

  protected onLikeClick() {
    if (this.isLikedSong) {
      this.isLikedSong = false;
      this.playlistService.unlikeSong(this.song.id).subscribe({
        error: () => {
          this.isLikedSong = true;
          this.notificationService.error(
            this.translateService.instant('library.song.unlikeNotificationTitle'),
            this.translateService.instant('library.song.unlikeNotificationTextFailure')
          );
        }
      });
    } else {
      this.isLikedSong = true;
      this.playlistService.likeSong(this.song.id).subscribe({
        error: () => {
          this.isLikedSong = false;
          this.notificationService.error(
            this.translateService.instant('library.song.likeNotificationTitle'),
            this.translateService.instant('library.song.likeNotificationTextFailure')
          );
        }
      });
    }
  }

  protected playNext() {
    this.playbackService.playNext(this.song);
  }

  protected addToQueue() {
    this.playbackService.addToQueue(this.song);
  }

  protected createQueue() {
    this.playbackService.createQueue(this.song);
  }

  protected switchQueue() {
    this.switchQueueRequested.emit(this.index);
  }

  protected addToPlaylist(playlist: Playlist) {
    this.playlistService.addSongToPlaylist(playlist.id, this.song.id).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant('library.song.addToPlaylistNotificationTitle'),
        this.translateService.instant('library.song.addToPlaylistNotificationTextFailure'),
      ),
    });
  }

  protected selectOrCreatePlaylist() {
    if (this.topPlaylists.length > 0) {
      const modalRef = this.modal.open(DesktopPlaylistAddSongComponent);
      const desktopPlaylistAddSongComponent: DesktopPlaylistAddSongComponent = modalRef.componentInstance;
      desktopPlaylistAddSongComponent.songs = [this.song];
    } else {
      const modalRef = this.modal.open(DesktopPlaylistEditComponent);
      const desktopPlaylistEditComponent: DesktopPlaylistEditComponent = modalRef.componentInstance;
      desktopPlaylistEditComponent.songs = [this.song];
    }
  }

  protected download() {
    this.libraryService.downloadSong(this.song!.id);
  }
}
