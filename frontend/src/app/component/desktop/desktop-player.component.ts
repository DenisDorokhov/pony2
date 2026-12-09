import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {fromEvent} from 'rxjs';
import {CuePlaybackState, PlaybackService} from '../../service/playback.service';
import {Playlist, Song} from '../../domain/library.model';
import {LibraryService} from '../../service/library.service';
import {PageTitleService} from '../../service/page-title.service';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {isMobileBrowser} from '../../utils/mobile.utils';
import {PlaybackEvent, PlaybackState} from '../../service/audio-player.service';
import {PlaylistService} from '../../service/playlist.service';
import {NotificationService} from '../../service/notification.service';
import {DesktopArtworkComponent} from './desktop-artwork.component';
import {NgbDropdown, NgbDropdownItem, NgbDropdownMenu, NgbDropdownToggle, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {PlaylistDto} from '../../domain/library.dto';
import {DesktopPlaylistAddSongComponent} from './playlist/desktop-playlist-add-song.component';
import {DesktopPlaylistEditComponent} from './playlist/desktop-playlist-edit.component';
import {DesktopSelectableButtonDirective} from './common/desktop-selectable-button.directive';
import {DesktopMenuIconComponent} from './common/desktop-menu-icon.component';

@Component({
  imports: [DesktopSelectableButtonDirective, ImageLoaderComponent, TranslateModule, NgbDropdown, NgbDropdownMenu, NgbDropdownToggle, NgbDropdownItem, DesktopMenuIconComponent],
  selector: 'pony-desktop-player',
  templateUrl: './desktop-player.component.html',
  styleUrls: ['./desktop-player.component.scss']
})
export class DesktopPlayerComponent implements OnInit {

  private static readonly KEYBOARD_SHORTCUT_IGNORED_ELEMENTS = new Set([
    'INPUT', 'LABEL', 'SELECT', 'TEXTAREA', 'BUTTON', 'FIELDSET', 'LEGEND', 'DATALIST', 'OUTPUT', 'OPTION', 'OPTGROUP',
  ]);

  private readonly playbackService = inject(PlaybackService);
  private readonly libraryService = inject(LibraryService);
  private readonly translateService = inject(TranslateService);
  private readonly pageTitleService = inject(PageTitleService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);

  song: Song | undefined;
  songTitle: string | undefined;
  artworkUrl: string | undefined;
  isPlaying = false;
  isLoading = false;
  isError = false;
  hasPreviousSong = false;
  hasNextSong = false;
  progress = 0.0; // 0.0 - 1.0
  mouseProgress: number | undefined; // 0.0 - 1.0
  cueProgress: number | undefined; // 0.0 - 1.0
  loopStartProgress: number | undefined; // 0.0 - 1.0
  loopWidthProgress: number | undefined; // 0.0 - 1.0
  formattedProgress: string | undefined;
  formattedDuration: string | undefined;
  formattedMousePosition: string | undefined;
  queue: Song[] = [];
  isLikedSong = false;
  topPlaylists: Playlist[] = [];

  get isTopTrack(): boolean {
    return !!this.song && this.libraryService.isTopTrack(this.song);
  }

  ngOnInit(): void {
    this.playbackService.observeCurrentSong()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(song => this.handleSongSwitch(song));
    this.playbackService.observePlaybackEvent()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(playbackEvent => this.handlePlaybackEvent(playbackEvent));
    this.playbackService.observeCuePlaybackState()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(cuePlaybackState => this.handleCuePlaybackState(cuePlaybackState));
    this.playbackService.observeQueue()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(queue => {
        this.queue = queue;
        this.hasPreviousSong = this.playbackService.hasPreviousSong() || this.queue.length > 0;
        this.hasNextSong = this.playbackService.hasNextSong();
      });
    this.playbackService.observeMode()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.hasPreviousSong = this.playbackService.hasPreviousSong() || this.queue.length > 0;
        this.hasNextSong = this.playbackService.hasNextSong();
      });
    fromEvent<KeyboardEvent>(window.document.body, 'keydown').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      if (!this.shouldHandleKeyboardShortcut()) {
        return;
      }
      if (event.code === 'Space') {
        this.playbackService.playOrStopAtCue();
        event.preventDefault();
      } else if (event.key === 'ArrowRight') {
        if (this.playbackService.hasNextSong()) {
          this.playbackService.switchToNextSong();
        }
        event.preventDefault();
      } else if (event.key === 'ArrowLeft') {
        if (this.playbackService.hasPreviousSong()) {
          this.playbackService.rewindToBeginningOrSwitchToPreviousSong();
        }
        event.preventDefault();
      } else if (event.key === 'Escape' && !this.hasOpenKeyboardDismissibleOverlay()) {
        this.playbackService.clearCueAndLoop();
      }
    });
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

  switchToPreviousSong() {
    this.playbackService.rewindToBeginningOrSwitchToPreviousSong();
  }

  playOrPause() {
    if (this.playbackService.lastPlaybackEvent.state === PlaybackState.STOPPED) {
      this.libraryService.requestSongPlayback();
    } else {
      this.playbackService.playOrStopAtCue();
    }
  }

  switchToNextSong() {
    this.playbackService.switchToNextSong();
  }

  seek(event: MouseEvent) {
    const song = this.playbackService.lastPlaybackEvent.song;
    if (song) {
      const progress = this.resolveMouseProgress(event);
      if (event.ctrlKey || event.metaKey) {
        this.playbackService.clearLoopOrCue();
        event.preventDefault();
      } else if (event.altKey) {
        this.playbackService.setCueProgress(progress);
        event.preventDefault();
      } else if (event.shiftKey) {
        this.playbackService.setLoopEndProgress(progress);
        event.preventDefault();
      } else {
        this.seekToProgress(song, progress);
      }
    }
  }

  selectCurrentSong(event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    const song = this.playbackService.lastPlaybackEvent.song;
    if (song) {
      this.libraryService.selectArtistAndMakeDefault(song.album.artist);
      this.libraryService.selectSong(song);
      this.libraryService.requestScrollToSong(song);
    }
  }

  private handlePlaybackEvent(playbackEvent: PlaybackEvent) {
    this.isPlaying = playbackEvent.state === PlaybackState.LOADING || playbackEvent.state === PlaybackState.PLAYING;
    this.isLoading = playbackEvent.state === PlaybackState.LOADING;
    this.isError = playbackEvent.state === PlaybackState.ERROR;
    this.progress = playbackEvent.progress || 0;
    this.formattedProgress = playbackEvent.song ? playbackEvent.song.getRelativeDurationInMinutes(this.progress) : '0:00';
    this.formattedDuration = playbackEvent.song ? playbackEvent.song.durationInMinutes : '0:00';
  }

  private handleCuePlaybackState(cuePlaybackState: CuePlaybackState) {
    if (cuePlaybackState.songId === this.playbackService.lastPlaybackEvent.song?.id) {
      this.cueProgress = cuePlaybackState.cueProgress;
      if (
        this.cueProgress !== undefined &&
        cuePlaybackState.loopEndProgress !== undefined &&
        cuePlaybackState.loopEndProgress > this.cueProgress
      ) {
        this.loopStartProgress = this.cueProgress;
        this.loopWidthProgress = cuePlaybackState.loopEndProgress - this.cueProgress;
      } else {
        this.loopStartProgress = undefined;
        this.loopWidthProgress = undefined;
      }
    } else {
      this.cueProgress = undefined;
      this.loopStartProgress = undefined;
      this.loopWidthProgress = undefined;
    }
  }

  private shouldHandleKeyboardShortcut(): boolean {
    return !document.activeElement ||
      !DesktopPlayerComponent.KEYBOARD_SHORTCUT_IGNORED_ELEMENTS.has(document.activeElement.tagName);
  }

  private hasOpenKeyboardDismissibleOverlay(): boolean {
    return document.querySelector('ngb-modal-window, ngb-offcanvas-panel, .modal.show, .dropdown-menu.show') !== null;
  }

  private handleSongSwitch(song: Song | undefined) {
    this.hasPreviousSong = this.playbackService.hasPreviousSong() || this.queue.length > 0;
    this.hasNextSong = this.playbackService.hasNextSong();
    this.song = song;
    this.pageTitleService.song = song;
    if (song) {
      let artistName = song.displayArtistName;
      let songName = song ? song.name : undefined;
      if (!artistName) {
        artistName = this.translateService.instant('library.artist.unknownLabel');
      }
      if (!songName) {
        songName = this.translateService.instant('library.song.unknownLabel');
      }
      this.songTitle = this.translateService.instant('player.songTitle', {artistName, songName});
      this.artworkUrl = song.album.largeArtworkUrl;
    } else {
      this.songTitle = this.translateService.instant('player.noSongTitle');
      this.artworkUrl = undefined;
    }
    this.refreshLikeState();
  }

  onProgressMouseMove(event: MouseEvent) {
    if (isMobileBrowser()) {
      return;
    }
    const song = this.playbackService.lastPlaybackEvent.song;
    if (song) {
      this.mouseProgress = this.resolveMouseProgress(event);
      this.formattedMousePosition = song.getRelativeDurationInMinutes(this.mouseProgress);
    } else {
      this.mouseProgress = undefined;
      this.formattedMousePosition = undefined;
    }
  }

  onProgressMouseLeave() {
    if (isMobileBrowser()) {
      return;
    }
    this.mouseProgress = undefined;
    this.formattedMousePosition = undefined;
  }

  onLikeClick() {
    if (this.isLikedSong) {
      this.isLikedSong = false;
      this.playlistService.unlikeSong(this.song!.id).subscribe({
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
      this.playlistService.likeSong(this.song!.id).subscribe({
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

  openArtwork(event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    if (this.artworkUrl) {
      const modalRef = this.modal.open(DesktopArtworkComponent, {size: '400px'});
      const desktopArtworkComponent: DesktopArtworkComponent = modalRef.componentInstance;
      desktopArtworkComponent.url = this.artworkUrl;
    }
  }

  playNext() {
    this.playbackService.playNext(this.song!);
  }

  addToQueue() {
    this.playbackService.addToQueue(this.song!);
  }

  createQueue() {
    this.playbackService.createQueue(this.song!);
  }

  switchQueue() {
    this.playbackService.switchListQueueTail([this.song!], 0);
  }

  selectOrCreatePlaylist() {
    if (this.topPlaylists.length > 0) {
      const modalRef = this.modal.open(DesktopPlaylistAddSongComponent);
      const desktopPlaylistAddSongComponent: DesktopPlaylistAddSongComponent = modalRef.componentInstance;
      desktopPlaylistAddSongComponent.songs = [this.song!];
    } else {
      const modalRef = this.modal.open(DesktopPlaylistEditComponent);
      const desktopPlaylistEditComponent: DesktopPlaylistEditComponent = modalRef.componentInstance;
      desktopPlaylistEditComponent.songs = [this.song!];
    }
  }

  addToPlaylist(playlist: Playlist) {
    this.playlistService.addSongToPlaylist(playlist.id, this.song!.id).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant('library.song.addToPlaylistNotificationTitle'),
        this.translateService.instant('library.song.addToPlaylistNotificationTextFailure'),
      ),
    });
  }

  download() {
    this.libraryService.downloadSong(this.song!.id);
  }

  private seekToProgress(song: Song, progress: number) {
    this.progress = progress || 0;
    this.isLoading = true;
    this.formattedProgress = song.getRelativeDurationInMinutes(this.progress);
    this.playbackService.seek(this.progress);
  }

  private resolveMouseProgress(event: MouseEvent): number {
    const progressBar = event.currentTarget as Element;
    if (progressBar.clientWidth === 0) {
      return 0;
    }
    const progressBarRect = progressBar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - progressBarRect.left) / progressBar.clientWidth));
  }
}
