import {Component, inject, Input} from '@angular/core';
import {ImageLoaderComponent} from '../common/image-loader.component';
import {TranslateModule} from '@ngx-translate/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';

@Component({
    imports: [TranslateModule, ImageLoaderComponent],
    selector: 'pony-desktop-artwork',
    templateUrl: './desktop-artwork.component.html',
    styleUrls: ['./desktop-artwork.component.scss']
})
export class DesktopArtworkComponent {

  @Input()
  url: string | undefined;

  protected readonly activeModal = inject(NgbActiveModal);
}
