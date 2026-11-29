import {
  Component, DestroyRef, EventEmitter, inject, Input, OnChanges, OnDestroy, OnInit, Output, TemplateRef, ViewChild
} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {NgbDropdownModule, NgbModal, NgbModalRef, NgbOffcanvas, NgbOffcanvasRef} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, merge, take} from 'rxjs';
import {PlaylistDto} from '../../../domain/library.dto';
import {Playlist, Song} from '../../../domain/library.model';
import {UnknownAlbumPipe} from '../../../pipe/unknown-album.pipe';
import {UnknownArtistPipe} from '../../../pipe/unknown-artist.pipe';
import {UnknownSongPipe} from '../../../pipe/unknown-song.pipe';
import {PlaybackEvent, PlaybackState} from '../../../service/audio-player.service';
import {LibraryService} from '../../../service/library.service';
import {NotificationService} from '../../../service/notification.service';
import {PageTitleService} from '../../../service/page-title.service';
import {PlaybackMode, PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {PlaylistAddSongComponent} from '../modal/playlist-add-song.component';
import {PlaylistEditComponent} from '../modal/playlist-edit.component';

@Component({
  imports: [
    ErrorIndicatorComponent, ImageLoaderComponent, NgbDropdownModule, NgTemplateOutlet,
    RouterLink, TranslateModule, UnknownAlbumPipe, UnknownArtistPipe, UnknownSongPipe
  ],
  selector: 'pony-mobile-player',
  templateUrl: './mobile-player.component.html',
  styleUrl: './mobile-player.component.scss'
})
export class MobilePlayerComponent implements OnInit, OnChanges, OnDestroy {

  private readonly playbackService = inject(PlaybackService);
  private readonly libraryService = inject(LibraryService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly pageTitleService = inject(PageTitleService);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);

  @Input() expanded = false;
  @Output() readonly openPlayer = new EventEmitter<void>();
  @Output() readonly closePlayer = new EventEmitter<void>();

  @ViewChild('player', {static: true})
  private player!: TemplateRef<unknown>;

  private panel: NgbOffcanvasRef | undefined;
  private panelClosing = false;
  private dialog: NgbModalRef | undefined;
  private queue: Song[] = [];
  private state = PlaybackState.STOPPED;
  private seekProgress: number | undefined;

  protected readonly modes = [
    {value: PlaybackMode.NORMAL, icon: 'bi-vinyl-fill', label: 'library.toolbar.normalModeButton'},
    {value: PlaybackMode.SHUFFLE, icon: 'bi-shuffle', label: 'library.toolbar.shuffleModeButton'},
    {value: PlaybackMode.RADIO, icon: 'bi-broadcast-pin', label: 'library.toolbar.radioModeButton'},
    {value: PlaybackMode.REPEAT_ONE, icon: 'bi-repeat-1', label: 'library.toolbar.repeatOneModeButton'},
    {value: PlaybackMode.REPEAT_ALL, icon: 'bi-repeat', label: 'library.toolbar.repeatAllModeButton'},
  ];
  protected mode = this.modes[0];
  protected song: Song | undefined;
  protected artworkUrl: string | undefined;
  protected progress = 0;
  protected isLikedSong = false;
  protected favoritePending = false;
  protected topPlaylists: Playlist[] = [];

  protected get isPlaying(): boolean {
    return this.state === PlaybackState.PLAYING;
  }

  protected get isLoading(): boolean {
    return this.state === PlaybackState.LOADING;
  }

  protected get isError(): boolean {
    return this.state === PlaybackState.ERROR;
  }

  protected get isTopTrack(): boolean {
    return !!this.song && this.libraryService.isTopTrack(this.song);
  }

  protected get hasPreviousSong(): boolean {
    return !!this.song || this.playbackService.hasPreviousSong();
  }

  protected get hasNextSong(): boolean {
    return this.playbackService.hasNextSong();
  }

  protected get rangeProgress(): number {
    return this.seekProgress ?? this.progress;
  }

  ngOnInit(): void {
    this.playbackService.observeCurrentSong().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(song => {
      if (song?.id !== this.song?.id) {
        this.seekProgress = undefined;
      }
      this.song = song;
      this.pageTitleService.song = song;
      this.refreshLikeState();
    });
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(event => this.handlePlaybackEvent(event));
    this.playbackService.observeQueue().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(queue => this.queue = queue);
    this.playbackService.observeMode().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(mode => {
      this.mode = this.modes.find(next => next.value === mode) ?? this.modes[0];
    });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshLikeState());
    this.playlistService.observePlaylists().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.topPlaylists = this.playlistService.getTopPlaylists(PlaylistDto.Type.NORMAL);
    });
    this.updatePlayer();
  }

  ngOnChanges(): void {
    if (this.player) {
      this.updatePlayer();
    }
  }

  ngOnDestroy(): void {
    this.hidePlayer();
  }

  private updatePlayer(): void {
    if (this.expanded) {
      if (!this.panel) {
        this.panel = this.offcanvas.open(this.player, {
          position: 'bottom',
          panelClass: 'h-100 border-0',
          ariaLabelledBy: 'mobile-player-title',
          backdrop: false,
          beforeDismiss: () => {
            this.closePlayer.emit();
            return false;
          },
        });
        this.panel.hidden.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
          this.panel = undefined;
          this.panelClosing = false;
          this.updatePlayer();
        });
      }
    } else {
      this.hidePlayer();
    }
  }

  private hidePlayer(): void {
    this.dialog?.close();
    if (this.panel && !this.panelClosing) {
      this.panelClosing = true;
      this.seekProgress = undefined;
      this.panel.close();
    }
  }

  private handlePlaybackEvent(event: PlaybackEvent): void {
    this.state = event.state;
    this.progress = event.progress ?? 0;
    if (this.isLoading || this.isError) {
      this.cancelSeekPreview();
    }
  }

  protected playOrPause(): void {
    if (this.state === PlaybackState.STOPPED) {
      if (this.queue.length) {
        this.playbackService.play(0);
      }
    } else {
      this.playbackService.playOrPause();
    }
  }

  protected switchToPreviousSong(): void {
    this.playbackService.rewindToBeginningOrSwitchToPreviousSong();
  }

  protected switchToNextSong(): void {
    this.playbackService.switchToNextSong();
  }

  protected setPlaybackMode(mode: PlaybackMode): void {
    this.playbackService.mode = mode;
  }

  protected previewSeek(progress: number): void {
    this.seekProgress = progress;
  }

  protected cancelSeekPreview(): void {
    this.seekProgress = undefined;
  }

  protected seek(progress: number): void {
    this.cancelSeekPreview();
    this.progress = progress;
    this.playbackService.seek(progress);
  }

  private refreshLikeState(): void {
    this.isLikedSong = !!this.song && this.playlistService.isLikedSong(this.song.id);
  }

  protected toggleFavorite(song: Song): void {
    if (this.favoritePending) {
      return;
    }
    const liked = this.isLikedSong;
    this.isLikedSong = !liked;
    this.favoritePending = true;
    const request = liked ? this.playlistService.unlikeSong(song.id) : this.playlistService.likeSong(song.id);
    request.pipe(finalize(() => this.favoritePending = false)).subscribe({
      error: () => {
        this.refreshLikeState();
        this.notificationService.error(
          this.translateService.instant(liked ? 'library.song.unlikeNotificationTitle' : 'library.song.likeNotificationTitle'),
          this.translateService.instant(liked ? 'library.song.unlikeNotificationTextFailure' : 'library.song.likeNotificationTextFailure')
        );
      },
    });
  }

  protected openArtwork(template: TemplateRef<unknown>, artworkUrl: string | undefined): void {
    if (artworkUrl) {
      this.artworkUrl = artworkUrl;
      this.trackDialog(this.modal.open(template, {centered: true, ariaLabelledBy: 'mobile-player-artwork-title'}));
    }
  }

  private trackDialog(dialog: NgbModalRef): void {
    this.dialog = dialog;
    merge(dialog.closed, dialog.dismissed).pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialog = undefined);
  }

  protected playNext(song: Song): void {
    this.playbackService.playNext(song);
  }

  protected switchQueue(song: Song): void {
    this.playbackService.switchListQueueTail([song], 0);
  }

  protected addToQueue(song: Song): void {
    this.playbackService.addToQueue(song);
  }

  protected createQueue(song: Song): void {
    this.playbackService.createQueue(song);
  }

  protected download(song: Song): void {
    this.libraryService.downloadSong(song.id);
  }

  protected selectOrCreatePlaylist(song: Song): void {
    if (this.topPlaylists.length > 0) {
      const modalRef = this.modal.open(PlaylistAddSongComponent);
      const component: PlaylistAddSongComponent = modalRef.componentInstance;
      component.songs = [song];
      this.trackDialog(modalRef);
    } else {
      const modalRef = this.modal.open(PlaylistEditComponent);
      const component: PlaylistEditComponent = modalRef.componentInstance;
      component.songs = [song];
      this.trackDialog(modalRef);
    }
  }

  protected addToPlaylist(playlist: Playlist, song: Song): void {
    this.playlistService.addSongToPlaylist(playlist.id, song.id).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant('library.song.addToPlaylistNotificationTitle'),
        this.translateService.instant('library.song.addToPlaylistNotificationTextFailure')
      ),
    });
  }
}
