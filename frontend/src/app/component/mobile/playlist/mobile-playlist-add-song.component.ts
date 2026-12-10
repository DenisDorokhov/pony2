import {Component, DestroyRef, inject, Input, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {NgbActiveOffcanvas} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {LoadingState} from '../../../domain/common.model';
import {PlaylistDto} from '../../../domain/library.dto';
import {Playlist, Song} from '../../../domain/library.model';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {MobilePanelId} from '../mobile-navigation.model';
import {NotificationService} from '../../../service/notification.service';
import {PlaylistService} from '../../../service/playlist.service';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobilePlaylistEditComponent} from './mobile-playlist-edit.component';

@Component({
  imports: [TranslateModule, FormsModule, ErrorIndicatorComponent, LoadingIndicatorComponent, MobilePanelDirective, MobilePlaylistEditComponent],
  selector: 'pony-mobile-playlist-add-song',
  templateUrl: './mobile-playlist-add-song.component.html',
  styleUrl: './mobile-playlist-add-song.component.scss',
})
export class MobilePlaylistAddSongComponent implements OnInit {

  protected readonly activeOffcanvas = inject(NgbActiveOffcanvas);
  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;

  private readonly playlistService = inject(PlaylistService);
  private readonly translateService = inject(TranslateService);
  private readonly notificationService = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  @Input({required: true}) songs!: Song[];

  protected readonly LoadingState = LoadingState;
  protected loadingState = LoadingState.LOADING;
  protected saving = false;
  protected playlists: Playlist[] = [];
  protected selectedPlaylist: Playlist | undefined;

  ngOnInit(): void {
    this.playlistService.requestPlaylists().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: playlists => {
        this.playlists = playlists.filter(playlist => playlist.type === PlaylistDto.Type.NORMAL);
        this.selectedPlaylist = this.playlists[0];
        this.loadingState = LoadingState.LOADED;
      },
      error: () => this.loadingState = LoadingState.ERROR,
    });
  }

  protected save(): void {
    if (!this.selectedPlaylist || this.saving) {
      return;
    }
    this.saving = true;
    this.playlistService.addSongsToPlaylist(this.selectedPlaylist.id, this.songs.map(song => song.id)).subscribe({
      next: () => this.activeOffcanvas.close(),
      error: () => {
        this.saving = false;
        this.notificationService.error(
          this.translateService.instant('playlistAddSong.notificationTitle'),
          this.translateService.instant('playlistAddSong.notificationTextFailure'),
        );
      },
    });
  }
}
