import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NgbActiveOffcanvas} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {finalize, Subscription, timer} from 'rxjs';
import {Song} from '../../domain/library.model';
import {UnknownAlbumPipe} from '../common/unknown-album.pipe';
import {UnknownArtistPipe} from '../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../common/unknown-song.pipe';
import {PlaybackEvent, PlaybackState} from '../../service/audio-player.service';
import {LibraryService} from '../../service/library.service';
import {MobileViewOverlayService} from '../../service/mobile/mobile-view-overlay.service';
import {NotificationService} from '../../service/notification.service';
import {PageTitleService} from '../../service/page-title.service';
import {PlaybackMode, PlaybackService} from '../../service/playback.service';
import {PlaylistService} from '../../service/playlist.service';
import {dominantImageColor} from '../../utils/image-color.utils';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {MobileActionArtworkComponent} from './mobile-action-artwork.component';
import {MobileMenuButtonComponent} from './mobile-menu-button.component';
import {MobilePanelDirective} from './mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from './playlist/mobile-playlist-add-song.component';
import {MobilePanelId} from './mobile-navigation.model';

@Component({
  imports: [
    ImageLoaderComponent, MobileActionArtworkComponent, MobileMenuButtonComponent, MobilePanelDirective, MobilePlaylistAddSongComponent, NgTemplateOutlet,
    TranslateModule, UnknownAlbumPipe, UnknownArtistPipe, UnknownSongPipe
  ],
  selector: 'pony-mobile-player',
  templateUrl: './mobile-player.component.html',
  styleUrl: './mobile-player.component.scss'
})
export class MobilePlayerComponent implements OnInit {

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly PlaybackMode = PlaybackMode;
  protected playbackMode: PlaybackMode;
  protected song: Song | undefined;
  protected artworkColor: string | undefined;
  protected miniArtworkColor: string | undefined;
  protected selectedSong: Song | undefined;
  protected songPress: {x: number; y: number; timer: Subscription; triggered: boolean} | undefined;
  protected progress = 0;
  protected isLikedSong = false;
  protected favoritePending = false;

  private readonly playbackService = inject(PlaybackService);
  private readonly libraryService = inject(LibraryService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly pageTitleService = inject(PageTitleService);
  private readonly destroyRef = inject(DestroyRef);
  private queue: Song[] = [];
  private state = PlaybackState.STOPPED;
  private seekProgress: number | undefined;
  private seekTouchId: number | undefined;

  constructor() {
    this.playbackMode = this.playbackService.mode;
  }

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
        this.cancelSeekPreview();
      }
      if (song?.album.artworkId !== this.song?.album.artworkId) {
        this.artworkColor = undefined;
        this.miniArtworkColor = undefined;
      }
      this.song = song;
      this.pageTitleService.song = song;
      this.refreshLikeState();
    });
    this.playbackService.observePlaybackEvent().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(event => this.handlePlaybackEvent(event));
    this.playbackService.observeQueue().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(queue => this.queue = queue);
    this.playbackService.observeMode().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(mode => this.playbackMode = mode);
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshLikeState());
  }

  protected colorFromArtwork(image: HTMLImageElement): string | undefined {
    const color = dominantImageColor(image);
    return color ? `rgb(${color.join(',')})` : undefined;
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

  protected startSongPress(event: TouchEvent, song: Song): void {
    this.cancelSongPress();
    if (event.touches.length !== 1) {
      return;
    }
    const expanded = this.mobileViewOverlayService.has(MobilePanelId.PLAYER);
    this.songPress = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      triggered: false,
      timer: timer(500).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
        this.songPress!.triggered = true;
        if (this.song?.id === song.id && this.mobileViewOverlayService.has(MobilePanelId.PLAYER) === expanded) {
          this.showSongActions(this.song);
        }
      }),
    };
  }

  protected moveSongPress(event: TouchEvent): void {
    if (!this.songPress || this.songPress.triggered) {
      return;
    }
    if (event.touches.length !== 1 ||
        Math.hypot(event.touches[0].clientX - this.songPress.x, event.touches[0].clientY - this.songPress.y) > 10) {
      this.cancelSongPress();
    }
  }

  protected endSongPress(event: TouchEvent): void {
    if (this.songPress?.triggered) {
      event.preventDefault();
    }
    this.cancelSongPress();
  }

  protected cancelSongPress(): void {
    this.songPress?.timer.unsubscribe();
    this.songPress = undefined;
  }

  protected async showSongActions(song: Song): Promise<void> {
    if (await this.mobileViewOverlayService.show(MobilePanelId.PLAYER_SONG_ACTIONS)) {
      this.selectedSong = song;
    }
  }

  protected previewSeek(progress: number): void {
    this.seekProgress = progress;
  }

  protected seekByTouch(event: TouchEvent, range: HTMLInputElement): void {
    if (range.disabled) {
      return;
    }
    event.preventDefault();
    if (event.type === 'touchstart') {
      this.seekTouchId ??= event.changedTouches.item(0)?.identifier;
    }
    const touch = Array.from(event.changedTouches).find(touch => touch.identifier === this.seekTouchId);
    if (!touch) {
      return;
    }
    const progress = this.touchSeekProgress(touch.clientX, range);
    if (event.type === 'touchend') {
      this.seek(progress);
    } else {
      this.previewSeek(progress);
    }
  }

  private touchSeekProgress(clientX: number, range: HTMLInputElement): number {
    const bounds = range.getBoundingClientRect();
    // Bootstrap's slider thumb is 1rem wide.
    const thumbRadius = parseFloat(getComputedStyle(range.ownerDocument.documentElement).fontSize) / 2;
    const offset = getComputedStyle(range).direction === 'rtl' ? bounds.right - clientX : clientX - bounds.left;
    const progress = (offset - thumbRadius) / Math.max(1, bounds.width - 2 * thumbRadius);
    const step = Number(range.step);
    return Math.max(0, Math.min(1, Math.round(progress / step) * step));
  }

  protected cancelSeekPreview(): void {
    this.seekProgress = undefined;
    this.seekTouchId = undefined;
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
}
