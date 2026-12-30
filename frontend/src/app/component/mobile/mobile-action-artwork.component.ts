import {Component, inject, Input} from '@angular/core';
import {Album, Artist, Song} from '../../domain/library.model';
import {MobileViewOverlayService} from '../../service/mobile/mobile-view-overlay.service';
import {ArtistSubtitlePipe} from '../common/artist-subtitle.pipe';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {UnknownAlbumPipe} from '../common/unknown-album.pipe';
import {UnknownArtistPipe} from '../common/unknown-artist.pipe';
import {UnknownSongPipe} from '../common/unknown-song.pipe';
import {MobileArtworkComponent} from './mobile-artwork.component';
import {MobilePanelId} from './mobile-navigation.model';
import {MobilePanelDirective} from './mobile-panel.directive';

@Component({
  imports: [
    ArtistSubtitlePipe, ImageLoaderComponent, MobileArtworkComponent, MobilePanelDirective,
    UnknownAlbumPipe, UnknownArtistPipe, UnknownSongPipe,
  ],
  selector: 'pony-mobile-action-artwork',
  templateUrl: './mobile-action-artwork.component.html',
  styleUrl: './mobile-action-artwork.component.scss',
})
export class MobileActionArtworkComponent {
  @Input({required: true}) item!: Artist | Album | Song;

  protected readonly Album = Album;
  protected readonly Song = Song;
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
}
