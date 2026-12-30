import {Component, DestroyRef, EventEmitter, inject, Input, OnInit, Output} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule} from '@ngx-translate/core';
import {AlbumSongs, Song} from '../../../domain/library.model';
import {UserDto} from '../../../domain/user.dto';
import {UnknownAlbumPipe} from '../../common/unknown-album.pipe';
import {AuthenticationService} from '../../../service/authentication.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {LibraryService} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {PlaybackService} from '../../../service/playback.service';
import {MobileActionArtworkComponent} from '../mobile-action-artwork.component';
import {MobileMenuButtonComponent} from '../mobile-menu-button.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from '../playlist/mobile-playlist-add-song.component';
import {MobilePanelId} from '../mobile-navigation.model';

@Component({
  imports: [
    MobileActionArtworkComponent, MobileMenuButtonComponent, MobilePanelDirective, MobilePlaylistAddSongComponent,
    TranslateModule, UnknownAlbumPipe,
  ],
  selector: 'pony-mobile-album-actions',
  templateUrl: './mobile-album-actions.component.html',
  styleUrl: './mobile-album-actions.component.scss',
})
export class MobileAlbumActionsComponent implements OnInit {

  @Input({required: true})
  albumSongs!: AlbumSongs;
  @Input() showButton = true;

  @Output() switchQueueRequested = new EventEmitter<Song>();

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected discoveryEnabled = true;

  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly destroyRef = inject(DestroyRef);

  protected get isAdmin(): boolean {
    return this.authenticationService.currentUser?.role === UserDto.Role.ADMIN;
  }

  ngOnInit(): void {
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(status => {
      this.discoveryEnabled = status?.discoveryEnabled !== false;
    });
  }

  protected playNext(): void {
    this.playbackService.playListNext(this.albumSongs.songs);
  }

  protected switchQueue(): void {
    const firstSong = this.albumSongs.songs[0];
    if (firstSong) {
      this.switchQueueRequested.emit(firstSong);
    }
  }

  protected addToQueue(): void {
    this.playbackService.addListToQueue(this.albumSongs.songs);
  }

  protected createQueue(): void {
    const songs = this.albumSongs.songs;
    if (songs.length) {
      this.playbackService.createListQueue(songs);
    }
  }

  protected download(): void {
    this.libraryService.downloadAlbum(this.albumSongs.album.id);
  }
}
