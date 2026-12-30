import {Component, computed, DestroyRef, inject, input, model, OnInit, output, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {LoadingState} from '../../../domain/common.model';
import {PlaylistDto} from '../../../domain/library.dto';
import {Playlist, PlaylistSong} from '../../../domain/library.model';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackMode, PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {MobilePanelId} from '../mobile-navigation.model';
import {MobilePanelDirective} from '../mobile-panel.directive';

@Component({
  imports: [ErrorIndicatorComponent, LoadingIndicatorComponent, MobilePanelDirective, TranslateModule],
  selector: 'pony-mobile-playlist-actions',
  templateUrl: './mobile-playlist-actions.component.html',
  styleUrl: './mobile-playlist-actions.component.scss',
})
export class MobilePlaylistActionsComponent implements OnInit {
  readonly playlist = input.required<Playlist>();
  readonly entries = input<PlaylistSong[]>();
  readonly saving = model(false);
  readonly saveFailed = model(false);
  readonly deleted = output<MouseEvent>();

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly PlaylistType = PlaylistDto.Type;
  protected readonly LoadingState = LoadingState;
  protected readonly songs = computed(() => (this.entries() ?? this.loadedEntries()).map(entry => entry.song));
  protected loadingState = LoadingState.LOADED;

  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly loadedEntries = signal<PlaylistSong[]>([]);

  ngOnInit(): void {
    if (this.entries()) {
      return;
    }
    this.loadingState = LoadingState.LOADING;
    this.playlistService.getPlaylist(this.playlist().id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: playlist => {
        this.loadedEntries.set(playlist.songs);
        this.loadingState = LoadingState.LOADED;
      },
      error: () => this.loadingState = LoadingState.ERROR,
    });
  }

  protected shuffle(): void {
    this.playbackService.mode = PlaybackMode.NORMAL;
    this.playbackService.switchQueue(this.songs(), Math.floor(Math.random() * this.songs().length));
    this.playbackService.mode = PlaybackMode.SHUFFLE;
  }

  protected playNext(): void {
    this.playbackService.playListNext(this.songs());
  }

  protected addToQueue(): void {
    this.playbackService.addListToQueue(this.songs());
  }

  protected switchQueue(): void {
    this.playbackService.switchListQueueTail(this.songs());
  }

  protected createQueue(): void {
    this.playbackService.createListQueue(this.songs());
  }

  protected deletePlaylist(event: MouseEvent): void {
    const playlist = this.playlist();
    if (playlist.type !== PlaylistDto.Type.NORMAL || this.saving() ||
      !window.confirm(this.translateService.instant('playlist.deletionConfirmation'))) {
      return;
    }
    this.saving.set(true);
    this.saveFailed.set(false);
    this.playlistService.deleteNormalPlaylist(playlist.id).subscribe({
      next: () => {
        this.notificationService.success(
          this.translateService.instant('playlist.notificationTitle'),
          this.translateService.instant('playlist.notificationTextDeletionSuccess'),
        );
        if (!this.destroyRef.destroyed && this.playlist().id === playlist.id) {
          this.saving.set(false);
          this.deleted.emit(event);
        }
      },
      error: () => {
        if (!this.destroyRef.destroyed && this.playlist().id === playlist.id) {
          this.saving.set(false);
          this.saveFailed.set(true);
        }
      },
    });
  }
}
