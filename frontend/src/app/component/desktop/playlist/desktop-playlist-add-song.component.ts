import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {Component, inject, Input, OnInit} from '@angular/core';
import {LoadingState} from '../../../domain/common.model';
import {
  NgbActiveModal,
  NgbDropdown,
  NgbDropdownButtonItem,
  NgbDropdownItem,
  NgbDropdownMenu,
  NgbDropdownToggle,
  NgbModal
} from '@ng-bootstrap/ng-bootstrap';
import {PlaylistService} from '../../../service/playlist.service';
import {Playlist, Song} from '../../../domain/library.model';
import {NotificationService} from '../../../service/notification.service';
import {DesktopPlaylistEditComponent} from './desktop-playlist-edit.component';
import {FormsModule} from '@angular/forms';
import {PlaylistDto} from '../../../domain/library.dto';

@Component({
  imports: [TranslateModule, ErrorIndicatorComponent, LoadingIndicatorComponent, FormsModule, NgbDropdown, NgbDropdownButtonItem, NgbDropdownItem, NgbDropdownMenu, NgbDropdownToggle],
  selector: 'pony-desktop-playlist-add-song',
  templateUrl: './desktop-playlist-add-song.component.html',
  styleUrls: ['./desktop-playlist-add-song.component.scss']
})
export class DesktopPlaylistAddSongComponent implements OnInit {

  @Input()
  songs!: Song[];

  protected readonly activeModal = inject(NgbActiveModal);
  protected readonly LoadingState = LoadingState;
  protected loadingState = LoadingState.LOADING;
  protected savingState = LoadingState.EMPTY;
  protected playlists: Playlist[] = [];
  protected selectedPlaylist: Playlist | undefined;

  private readonly playlistService = inject(PlaylistService);
  private readonly translateService = inject(TranslateService);
  private readonly notificationService = inject(NotificationService);
  private readonly modal = inject(NgbModal);

  ngOnInit(): void {
    this.reload();
  }

  private reload() {
    this.loadingState = LoadingState.LOADING;
    this.playlistService.requestPlaylists().subscribe({
      next: playlists => {
        this.playlists = playlists.filter(next => next.type === PlaylistDto.Type.NORMAL);
        this.selectedPlaylist = this.playlists.length > 0 ? this.playlists[0] : undefined;
        this.loadingState = LoadingState.LOADED;
      },
      error: () => this.loadingState = LoadingState.ERROR,
    });
  }

  protected save() {
    this.savingState = LoadingState.LOADING;
    this.playlistService.addSongsToPlaylist(this.selectedPlaylist!.id, this.songs.map(song => song.id)).subscribe({
      next: () => {
        this.savingState = LoadingState.LOADED;
        this.activeModal.close();
      },
      error: () => {
        this.savingState = LoadingState.LOADED;
        this.notificationService.error(
          this.translateService.instant('playlistAddSong.notificationTitle'),
          this.translateService.instant('playlistAddSong.notificationTextFailure'),
        );
      }
    });
  }

  protected createPlaylist() {
    const modalRef = this.modal.open(DesktopPlaylistEditComponent);
    const desktopPlaylistEditComponent: DesktopPlaylistEditComponent = modalRef.componentInstance;
    desktopPlaylistEditComponent.songs = this.songs;
    modalRef.closed.subscribe((playlist: Playlist | undefined) => {
      if (playlist) {
        this.activeModal.close();
      }
    });
  }

  protected selectPlaylist(playlist: Playlist) {
    this.selectedPlaylist = playlist;
  }
}
