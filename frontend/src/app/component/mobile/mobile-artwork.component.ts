import {Component, inject, Input} from '@angular/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {Album, Artist} from '../../domain/library.model';
import {ArtistSubtitlePipe} from '../common/artist-subtitle.pipe';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {UnknownAlbumPipe} from '../common/unknown-album.pipe';
import {UnknownArtistPipe} from '../common/unknown-artist.pipe';

@Component({
  imports: [TranslateModule, ArtistSubtitlePipe, ImageLoaderComponent, UnknownArtistPipe, UnknownAlbumPipe],
  selector: 'pony-mobile-artwork',
  templateUrl: './mobile-artwork.component.html',
  styleUrl: './mobile-artwork.component.scss',
})
export class MobileArtworkComponent {

  @Input()
  url: string | undefined;

  @Input({required: true})
  artist!: Artist;
  @Input()
  album?: Album;

  protected readonly activeModal = inject(NgbActiveModal);
}
