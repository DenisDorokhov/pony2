import {
  Component, DestroyRef, EventEmitter, inject, Input, OnChanges, OnDestroy, OnInit, Output, TemplateRef, ViewChild
} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {NgbActiveOffcanvas, NgbOffcanvas, NgbOffcanvasRef} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, take} from 'rxjs';
import {Song} from '../../../domain/library.model';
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
import {MobilePlaylistAddSongComponent} from './mobile-playlist-add-song.component';

@Component({
  imports: [
    ErrorIndicatorComponent, ImageLoaderComponent, NgTemplateOutlet,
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
  private readonly destroyRef = inject(DestroyRef);

  @Input() expanded = false;
  @Output() readonly openPlayer = new EventEmitter<void>();
  @Output() readonly closePlayer = new EventEmitter<void>();

  @ViewChild('player', {static: true})
  private player!: TemplateRef<unknown>;

  private panel: NgbOffcanvasRef | undefined;
  private sheet: NgbOffcanvasRef | undefined;
  private panelClosing = false;
  private queue: Song[] = [];
  private state = PlaybackState.STOPPED;
  private seekProgress: number | undefined;

  protected readonly PlaybackMode = PlaybackMode;
  protected playbackMode = this.playbackService.mode;
  protected song: Song | undefined;
  protected progress = 0;
  protected isLikedSong = false;
  protected favoritePending = false;
  protected actionSong: Song | undefined;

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
    this.playbackService.observeMode().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(mode => this.playbackMode = mode);
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshLikeState());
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
          keyboard: false,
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
    this.sheet?.close();
    if (this.panel && !this.panelClosing) {
      this.panelClosing = true;
      this.seekProgress = undefined;
      this.panel.close();
    }
  }

  protected closePlayerOnEscape(): void {
    if (!this.sheet) {
      this.closePlayer.emit();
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

  protected setPlaybackMode(mode: PlaybackMode, panel: NgbActiveOffcanvas): void {
    this.playbackService.mode = mode;
    panel.close();
  }

  protected showSongActions(template: TemplateRef<unknown>, song: Song, container: HTMLElement): void {
    this.actionSong = song;
    this.showSheet(template, container);
  }

  protected showSheet(template: TemplateRef<unknown>, container: HTMLElement): void {
    this.sheet = this.offcanvas.open(template, {
      container,
      position: 'bottom',
      panelClass: 'h-auto rounded-top-4',
    });
    this.sheet.hidden.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.sheet = undefined);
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

  protected selectPlaylist(song: Song, container: HTMLElement): void {
    this.sheet?.hidden.pipe(take(1), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.expanded) {
        this.sheet = this.offcanvas.open(MobilePlaylistAddSongComponent, {
          container,
          position: 'bottom',
          panelClass: 'h-auto rounded-top-4',
        });
        (this.sheet.componentInstance as MobilePlaylistAddSongComponent).songs = [song];
        this.sheet.hidden.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.sheet = undefined);
      }
    });
    this.sheet?.close();
  }
}
