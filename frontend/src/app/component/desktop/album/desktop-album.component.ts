import {
  Component,
  DestroyRef,
  EventEmitter,
  inject,
  Input,
  OnChanges,
  OnInit,
  Output
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {AlbumSongs, Playlist, Song} from '../../../domain/library.model';
import {DesktopSongListComponent} from '../song/desktop-song-list.component';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {DesktopMenuIconComponent} from '../common/desktop-menu-icon.component';
import {LibraryService} from '../../../service/library.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {DesktopAlbumDiscoveryTasksComponent} from '../admin/discovery/desktop-album-discovery-tasks.component';
import {UnknownAlbumPipe} from '../../common/unknown-album.pipe';
import {DesktopArtworkComponent} from '../desktop-artwork.component';
import {
  NgbDropdown,
  NgbDropdownButtonItem,
  NgbDropdownItem,
  NgbDropdownMenu,
  NgbDropdownToggle,
  NgbModal
} from '@ng-bootstrap/ng-bootstrap';
import {formatDuration} from '../../../utils/format.utils';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {shouldShowNewIndicator} from '../../../utils/indicator.utils';
import {InstallationService} from '../../../service/installation.service';
import {AlbumDiscoveryDataDto, PlaylistDto} from '../../../domain/library.dto';
import {PlaylistService} from '../../../service/playlist.service';
import {DesktopPlaylistAddSongComponent} from '../playlist/desktop-playlist-add-song.component';
import {DesktopPlaylistEditComponent} from '../playlist/desktop-playlist-edit.component';
import {PlaybackService} from '../../../service/playback.service';
import {NotificationService} from '../../../service/notification.service';
import {AuthenticationService} from '../../../service/authentication.service';
import {UserDto} from '../../../domain/user.dto';
import {DesktopDropdownCloseOnScrollDirective} from '../common/desktop-dropdown-close-on-scroll.directive';
import {DesktopAlbumEditComponent} from '../admin/desktop-album-edit.component';

interface Disc {
  discNumber: number | undefined;
  showArtist: boolean;
  songs: Song[];
}

function compareDiscs(disc1: Disc, disc2: Disc) {
  if ((disc1.discNumber ?? 0) > (disc2.discNumber ?? 0)) {
    return 1;
  } else {
    return -1;
  }
}

function nullSafeNormalizedEquals(value1: string | undefined, value2: string | undefined): boolean {
  if (value1 == null && value2 == null) {
    return true;
  }
  if (value1 == null || value2 == null) {
    return false;
  }
  const normalizedValue1 = value1.trim().toLowerCase();
  const normalizedValue2 = value2.trim().toLowerCase();
  return normalizedValue1 === normalizedValue2;
}

@Component({
  imports: [TranslateModule, ImageLoaderComponent, DesktopMenuIconComponent, DesktopSongListComponent, UnknownAlbumPipe, UnknownArtistPipe, NgbDropdown, NgbDropdownButtonItem, NgbDropdownItem, NgbDropdownMenu, NgbDropdownToggle, DesktopDropdownCloseOnScrollDirective],
  selector: 'pony-desktop-album',
  templateUrl: './desktop-album.component.html',
  styleUrls: ['./desktop-album.component.scss']
})
export class DesktopAlbumComponent implements OnInit, OnChanges {

  @Input() albumSongs!: AlbumSongs;
  @Output() switchQueueRequested = new EventEmitter<Song>();

  protected ReleaseType = AlbumDiscoveryDataDto.ReleaseType;
  protected discs: Disc[] = [];
  protected duration: string | undefined;
  protected showNewIndicator = false;
  protected discoveryEnabled = true;
  protected topPlaylists: Playlist[] = [];

  private readonly libraryService = inject(LibraryService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly translateService = inject(TranslateService);
  private readonly installationService = inject(InstallationService);
  private readonly playlistService = inject(PlaylistService);
  private readonly playbackService = inject(PlaybackService);
  private readonly notificationService = inject(NotificationService);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(discoveryStatus =>
      this.discoveryEnabled = discoveryStatus?.discoveryEnabled !== false);
    this.libraryService.observeScrollToAlbumRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(album => {
        if (album.id === this.albumSongs.album.id) {
          const song = this.discs[0].songs[0];
          this.libraryService.selectSong(song);
          this.libraryService.requestScrollToSong(song);
          this.libraryService.finishScrollToAlbum();
        }
      });
    this.playlistService.observePlaylists()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.topPlaylists = this.playlistService.getTopPlaylists(PlaylistDto.Type.NORMAL));
  }

  ngOnChanges() {
    this.splitAlbumsIntoDiscs();
    this.duration = formatDuration(this.albumSongs.songs.reduce((result: number, song: Song) => result + song.duration, 0), this.translateService, 'compact');
    this.showNewIndicator = shouldShowNewIndicator(this.albumSongs.album.updateDate, this.installationService.installationStatus) ||
      shouldShowNewIndicator(this.albumSongs.album.creationDate, this.installationService.installationStatus);
  }

  protected get isAdmin(): boolean {
    return this.authenticationService.currentUser?.role === UserDto.Role.ADMIN;
  }

  protected openAlbumDiscoveryTasks() {
    const modalRef = this.modal.open(DesktopAlbumDiscoveryTasksComponent, {size: 'xl'});
    (modalRef.componentInstance as DesktopAlbumDiscoveryTasksComponent).albumId = this.albumSongs.album.id;
  }

  protected editAlbum() {
    const modalRef = this.modal.open(DesktopAlbumEditComponent, {scrollable: true});
    (modalRef.componentInstance as DesktopAlbumEditComponent).album = this.albumSongs.album;
  }

  protected download() {
    this.libraryService.downloadAlbum(this.albumSongs.album.id);
  }

  protected trackByIndex(index: number) {
    return index;
  }

  private splitAlbumsIntoDiscs() {

    const discToSongs = new Map<number, Song[]>();
    this.albumSongs.songs.forEach(song => {
      const discNumber = song.discNumber && song.discNumber !== 0 ? song.discNumber : 1;
      let discSongs = discToSongs.get(discNumber);
      if (!discSongs) {
        discSongs = [];
      }
      discSongs.push(song);
      discToSongs.set(discNumber, discSongs);
    });

    this.discs = [];
    discToSongs.forEach((discSongs, discNumber) => {
      const disc: Disc = {
        discNumber: (discNumber !== 1 || discToSongs.size !== 1 ? discNumber : undefined),
        showArtist: false,
        songs: discSongs
      };
      disc.songs.sort(Song.compare);
      disc.songs.forEach(song => {
        if (!disc.showArtist) {
          disc.showArtist = song.artistName !== undefined && !nullSafeNormalizedEquals(song.artistName, this.albumSongs.album.artist.name);
        }
      });
      this.discs.push(disc);
    });
    this.discs.sort(compareDiscs);
  }

  protected openArtwork(event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    if (this.albumSongs.album.largeArtworkUrl) {
      const modalRef = this.modal.open(DesktopArtworkComponent, {size: '400px'});
      const desktopArtworkComponent: DesktopArtworkComponent = modalRef.componentInstance;
      desktopArtworkComponent.url = this.albumSongs.album.largeArtworkUrl;
    }
  }

  protected playNext() {
    this.playbackService.playListNext(this.albumSongs.songs);
  }

  protected addToQueue() {
    this.playbackService.addListToQueue(this.albumSongs.songs);
  }

  protected createQueue() {
    this.playbackService.createListQueue(this.albumSongs.songs);
  }

  protected switchQueue() {
    const firstSong = this.albumSongs.songs[0];
    if (firstSong) {
      this.switchQueueRequested.emit(firstSong);
    }
  }

  protected switchQueueFromSong(song: Song) {
    this.switchQueueRequested.emit(song);
  }

  protected addToPlaylist(playlist: Playlist) {
    this.playlistService.addSongsToPlaylist(playlist.id, this.albumSongs.songs.map(song => song.id)).subscribe({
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
      desktopPlaylistAddSongComponent.songs = this.albumSongs.songs;
    } else {
      const modalRef = this.modal.open(DesktopPlaylistEditComponent);
      const desktopPlaylistEditComponent: DesktopPlaylistEditComponent = modalRef.componentInstance;
      desktopPlaylistEditComponent.songs = this.albumSongs.songs;
    }
  }
}
