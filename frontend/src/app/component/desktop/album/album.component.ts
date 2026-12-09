import {
  Component,
  EventEmitter,
  inject,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output
} from '@angular/core';
import {AlbumSongs, Playlist, Song} from '../../../domain/library.model';
import {SongListComponent} from '../song/song-list.component';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {MenuIconComponent} from '../common/menu-icon.component';
import {LibraryService} from '../../../service/library.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {AlbumDiscoveryTasksComponent} from '../admin/discovery/album-discovery-tasks.component';
import {Subscription} from 'rxjs';
import {UnknownAlbumPipe} from '../../common/unknown-album.pipe';
import {ArtworkComponent} from '../artwork.component';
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
import {PlaylistAddSongComponent} from '../playlist/playlist-add-song.component';
import {PlaylistEditComponent} from '../playlist/playlist-edit.component';
import {PlaybackService} from '../../../service/playback.service';
import {NotificationService} from '../../../service/notification.service';
import {AuthenticationService} from '../../../service/authentication.service';
import {UserDto} from '../../../domain/user.dto';
import {DropdownCloseOnScrollDirective} from '../common/dropdown-close-on-scroll.directive';
import {AlbumEditComponent} from '../admin/album-edit.component';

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
  imports: [TranslateModule, ImageLoaderComponent, MenuIconComponent, SongListComponent, UnknownAlbumPipe, UnknownArtistPipe, NgbDropdown, NgbDropdownButtonItem, NgbDropdownItem, NgbDropdownMenu, NgbDropdownToggle, DropdownCloseOnScrollDirective],
  selector: 'pony-album',
  templateUrl: './album.component.html',
  styleUrls: ['./album.component.scss']
})
export class AlbumComponent implements OnInit, OnDestroy, OnChanges {

  private readonly libraryService = inject(LibraryService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly translateService = inject(TranslateService);
  private readonly installationService = inject(InstallationService);
  private readonly playlistService = inject(PlaylistService);
  private readonly playbackService = inject(PlaybackService);
  private readonly notificationService = inject(NotificationService);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly modal = inject(NgbModal);

  @Input() albumSongs!: AlbumSongs;

  ReleaseType = AlbumDiscoveryDataDto.ReleaseType;

  @Output() switchQueueRequested = new EventEmitter<Song>();

  discs: Disc[] = [];
  duration: string | undefined;
  showNewIndicator = false;
  discoveryEnabled = true;
  topPlaylists: Playlist[] = [];

  private subscriptions: Subscription[] = [];

  ngOnDestroy(): void {
    this.subscriptions.forEach(subscription => subscription.unsubscribe());
  }

  ngOnInit(): void {
    this.subscriptions.push(this.libraryDiscoveryService.observeDiscoveryStatus().subscribe(discoveryStatus =>
      this.discoveryEnabled = discoveryStatus?.discoveryEnabled !== false));
    this.subscriptions.push(this.libraryService.observeScrollToAlbumRequest()
      .subscribe(album => {
        if (album.id === this.albumSongs.album.id) {
          const song = this.discs[0].songs[0];
          this.libraryService.selectSong(song);
          this.libraryService.requestScrollToSong(song);
          this.libraryService.finishScrollToAlbum();
        }
      }));
    this.subscriptions.push(this.playlistService.observePlaylists()
      .subscribe(() => this.topPlaylists = this.playlistService.getTopPlaylists(PlaylistDto.Type.NORMAL)));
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
    const modalRef = this.modal.open(AlbumDiscoveryTasksComponent, {size: 'xl'});
    (modalRef.componentInstance as AlbumDiscoveryTasksComponent).albumId = this.albumSongs.album.id;
  }

  protected editAlbum() {
    const modalRef = this.modal.open(AlbumEditComponent, {scrollable: true});
    (modalRef.componentInstance as AlbumEditComponent).album = this.albumSongs.album;
  }

  download() {
    this.libraryService.downloadAlbum(this.albumSongs.album.id);
  }

  trackByIndex(index: number) {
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

  openArtwork(event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    if (this.albumSongs.album.largeArtworkUrl) {
      const modalRef = this.modal.open(ArtworkComponent, {size: '400px'});
      const userComponent: ArtworkComponent = modalRef.componentInstance;
      userComponent.url = this.albumSongs.album.largeArtworkUrl;
    }
  }

  playNext() {
    this.playbackService.playListNext(this.albumSongs.songs);
  }

  addToQueue() {
    this.playbackService.addListToQueue(this.albumSongs.songs);
  }

  createQueue() {
    this.playbackService.createListQueue(this.albumSongs.songs);
  }

  switchQueue() {
    const firstSong = this.albumSongs.songs[0];
    if (firstSong) {
      this.switchQueueRequested.emit(firstSong);
    }
  }

  switchQueueFromSong(song: Song) {
    this.switchQueueRequested.emit(song);
  }

  addToPlaylist(playlist: Playlist) {
    this.playlistService.addSongsToPlaylist(playlist.id, this.albumSongs.songs.map(song => song.id)).subscribe({
      error: () => this.notificationService.error(
        this.translateService.instant('library.song.addToPlaylistNotificationTitle'),
        this.translateService.instant('library.song.addToPlaylistNotificationTextFailure'),
      ),
    });
  }

  selectOrCreatePlaylist() {
    if (this.topPlaylists.length > 0) {
      const modalRef = this.modal.open(PlaylistAddSongComponent);
      const playlistAddSongComponent: PlaylistAddSongComponent = modalRef.componentInstance;
      playlistAddSongComponent.songs = this.albumSongs.songs;
    } else {
      const modalRef = this.modal.open(PlaylistEditComponent);
      const playlistEditComponent: PlaylistEditComponent = modalRef.componentInstance;
      playlistEditComponent.songs = this.albumSongs.songs;
    }
  }
}
