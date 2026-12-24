import {ChangeDetectorRef, Component, DestroyRef, inject, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {moveItemInArray} from '@angular/cdk/drag-drop';
import {ActivatedRoute, RouterLink} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {catchError, distinctUntilChanged, EMPTY, finalize, map, Subject, switchMap} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {PlaylistDto, PlaylistUpdateCommandDto} from '../../../domain/library.dto';
import {Genre, PlaylistSong, PlaylistSongs} from '../../../domain/library.model';
import {UnknownGenrePipe} from '../../common/unknown-genre.pipe';
import {LibraryService} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {MobilePanelId} from '../mobile-navigation.model';
import {MobileScrollRestorationService} from '../../../service/mobile/mobile-scroll-restoration.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaybackService} from '../../../service/playback.service';
import {PlaylistService} from '../../../service/playlist.service';
import {formatDuration} from '../../../utils/format.utils';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobileMenuButtonComponent} from '../mobile-menu-button.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobileSongListComponent} from '../mobile-song-list.component';
import {MobilePlaylistEditComponent} from './mobile-playlist-edit.component';

@Component({
  imports: [
    ErrorIndicatorComponent, LoadingIndicatorComponent, MobileMenuButtonComponent, MobilePanelDirective, MobilePlaylistEditComponent,
    MobileSongListComponent, NoContentIndicatorComponent, RouterLink, TranslateModule, UnknownGenrePipe,
  ],
  selector: 'pony-mobile-playlist',
  templateUrl: './mobile-playlist.component.html',
  styleUrl: './mobile-playlist.component.scss',
})
export class MobilePlaylistComponent implements OnInit {

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly PlaylistType = PlaylistDto.Type;
  protected readonly LoadingState = LoadingState;
  protected loadingState = LoadingState.LOADING;
  protected saving = false;
  protected saveFailed = false;
  protected playlistSongs: PlaylistSongs | undefined;
  protected genres: Genre[] = [];
  protected selectedGenre: Genre | undefined;
  protected genreCounter: Record<string, number> = {};
  protected filteredSongs: PlaylistSong[] = [];
  protected duration = '';

  private readonly route = inject(ActivatedRoute);
  private readonly playlistService = inject(PlaylistService);
  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly translateService = inject(TranslateService);
  private readonly notificationService = inject(NotificationService);
  private readonly mobileScrollRestorationService = inject(MobileScrollRestorationService);
  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild(MobileSongListComponent, {static: true}) private songList!: MobileSongListComponent;

  private readonly playlistRequests = new Subject<string>();
  private playlistId: string | undefined;
  private likePlaylist: PlaylistSongs | undefined;

  ngOnInit(): void {
    this.playlistRequests.pipe(
      switchMap(id => {
        if (id === this.likePlaylist?.playlist.id) {
          this.updatePlaylistSongs(this.likePlaylist);
          return EMPTY;
        }
        return this.playlistService.getPlaylist(id).pipe(catchError(() => {
          if (this.playlistSongs) {
            this.saveFailed = true;
          } else {
            this.loadingState = LoadingState.ERROR;
          }
          return EMPTY;
        }));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(playlist => this.updatePlaylistSongs(playlist));
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlist => {
      this.likePlaylist = playlist;
      if (playlist && playlist.playlist.id === this.playlistId) {
        this.updatePlaylistSongs(playlist);
      }
    });
    this.libraryService.observeGenres().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(genres => this.genres = genres);
    this.route.paramMap.pipe(
      map(params => params.get('playlistId')!),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(id => {
      this.playlistId = id;
      this.selectedGenre = undefined;
      this.playlistSongs = undefined;
      this.filteredSongs = [];
      this.loadingState = LoadingState.LOADING;
      this.saveFailed = false;
      this.playlistRequests.next(id);
    });
    this.playlistService.observePlaylists().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlists => {
      const current = this.playlistSongs?.playlist;
      if (current?.type === PlaylistDto.Type.NORMAL) {
        const updated = playlists.find(playlist => playlist.id === current.id);
        if (updated && (updated.name !== current.name || updated.updateDate?.getTime() !== current.updateDate?.getTime())) {
          this.playlistRequests.next(current.id);
        }
      }
    });
  }

  private updatePlaylistSongs(playlist: PlaylistSongs): void {
    const firstLoad = !this.playlistSongs;
    this.playlistSongs = playlist;
    const durationSeconds = playlist.songs.reduce((total, entry) => total + entry.song.duration, 0);
    this.duration = formatDuration(durationSeconds, this.translateService, 'compact');
    this.genreCounter = {};
    for (const entry of playlist.songs) {
      const genreId = entry.song.genreId;
      this.genreCounter[genreId] = (this.genreCounter[genreId] ?? 0) + 1;
    }
    this.filterSongs();
    this.loadingState = LoadingState.LOADED;
    this.saveFailed = false;
    if (firstLoad) {
      this.songList.restoreOffset(this.mobileScrollRestorationService.restoreOffset() ?? 0);
    }
  }

  private filterSongs(): void {
    const songs = this.playlistSongs?.songs ?? [];
    this.filteredSongs = this.selectedGenre ? songs.filter(entry => entry.song.genreId === this.selectedGenre?.id) : songs;
  }

  protected rememberScroll(offset: number): void {
    if (this.loadingState === LoadingState.LOADED) {
      this.mobileScrollRestorationService.saveOffset(offset);
    }
  }

  protected selectGenre(genre?: Genre): void {
    if (this.selectedGenre?.id !== genre?.id) {
      this.selectedGenre = genre;
      this.filterSongs();
      this.songList.restoreOffset(0);
    }
  }

  protected playPlaylist(): void {
    if (this.filteredSongs.length) {
      this.playbackService.switchQueue(this.filteredSongs.map(entry => entry.song), 0);
    }
  }

  protected moveSong(from: number, to: number): void {
    if (!this.playlistSongs || this.saving || this.selectedGenre || to < 0 || to >= this.playlistSongs.songs.length) {
      return;
    }
    const songs = [...this.playlistSongs.songs];
    moveItemInArray(songs, from, to);
    this.filteredSongs = songs;
    this.saveSongs(songs);
    this.changeDetectorRef.detectChanges();
  }

  protected removeSong(id: string): void {
    if (this.playlistSongs?.playlist.type === PlaylistDto.Type.NORMAL) {
      this.saveSongs(this.playlistSongs.songs.filter(entry => entry.id !== id));
    }
  }

  private saveSongs(songs: PlaylistSong[]): void {
    if (!this.playlistSongs || this.saving) {
      return;
    }
    const playlist = this.playlistSongs.playlist;
    const command: PlaylistUpdateCommandDto = {
      id: playlist.id,
      overrideName: playlist.name!,
      overriddenSongIds: songs.map(entry => ({id: entry.id, songId: entry.song.id})),
    };
    this.saving = true;
    this.saveFailed = false;
    this.playlistService.updatePlaylist(command).pipe(finalize(() => this.saving = false)).subscribe({
      next: updated => {
        if (!this.destroyRef.destroyed && updated.playlist.id === this.playlistId &&
          updated.playlist.type === PlaylistDto.Type.NORMAL) {
          this.updatePlaylistSongs(updated);
        }
      },
      error: () => {
        if (this.playlistId === playlist.id) {
          this.filterSongs();
          this.saveFailed = true;
        }
      },
    });
  }

  protected applyRenamedPlaylist(result: unknown): void {
    if (result instanceof PlaylistSongs && result.playlist.id === this.playlistId) {
      this.updatePlaylistSongs(result);
    }
  }

  protected deletePlaylist(event: MouseEvent): void {
    const playlist = this.playlistSongs?.playlist;
    if (!playlist || playlist.type !== PlaylistDto.Type.NORMAL || this.saving ||
      !window.confirm(this.translateService.instant('playlist.deletionConfirmation'))) {
      return;
    }
    this.saving = true;
    this.saveFailed = false;
    this.playlistService.deleteNormalPlaylist(playlist.id).pipe(finalize(() => this.saving = false)).subscribe({
      next: () => {
        this.notificationService.success(
          this.translateService.instant('playlist.notificationTitle'),
          this.translateService.instant('playlist.notificationTextDeletionSuccess'),
        );
        if (!this.destroyRef.destroyed && this.playlistId === playlist.id) {
          this.mobileViewOverlayService.followLink(event, ['/library/m/playlists'], {replaceUrl: true});
        }
      },
      error: () => this.saveFailed = true,
    });
  }
}
