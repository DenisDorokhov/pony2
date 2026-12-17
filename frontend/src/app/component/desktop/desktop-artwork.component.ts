import {Component, inject, Input} from '@angular/core';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {TranslateModule} from '@ngx-translate/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {Album, Artist} from '../../domain/library.model';
import {UnknownAlbumPipe} from '../common/unknown-album.pipe';
import {UnknownArtistPipe} from '../common/unknown-artist.pipe';

@Component({
    imports: [TranslateModule, ImageLoaderComponent, UnknownArtistPipe, UnknownAlbumPipe],
    selector: 'pony-desktop-artwork',
    templateUrl: './desktop-artwork.component.html',
    styleUrls: ['./desktop-artwork.component.scss']
})
export class DesktopArtworkComponent {

  @Input()
  url: string | undefined;

  @Input({required: true})
  artist!: Artist;

  @Input()
  album?: Album;

  protected readonly activeModal = inject(NgbActiveModal);
}
