import {Component, EventEmitter, inject, Input, Output} from '@angular/core';
import {TranslateModule} from '@ngx-translate/core';
import {AlbumSongs, Song} from '../../../domain/library.model';
import {UnknownAlbumPipe} from '../../../pipe/unknown-album.pipe';
import {LibraryService} from '../../../service/library.service';
import {MobileOverlayService} from '../../../service/mobile-overlay.service';
import {PlaybackService} from '../../../service/playback.service';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {MobilePanelDirective} from './mobile-panel.directive';
import {MobilePlaylistAddSongComponent} from './mobile-playlist-add-song.component';

@Component({
  imports: [ImageLoaderComponent, MobilePanelDirective, MobilePlaylistAddSongComponent, TranslateModule, UnknownAlbumPipe],
  selector: 'pony-mobile-album-actions',
  templateUrl: './mobile-album-actions.component.html',
  styleUrl: './mobile-album-actions.component.scss',
})
export class MobileAlbumActionsComponent {

  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);

  protected readonly overlay = inject(MobileOverlayService);

  @Input({required: true})
  albumSongs!: AlbumSongs;

  @Output() switchQueueRequested = new EventEmitter<Song>();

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
