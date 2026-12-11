import {Component, inject, Input} from '@angular/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {ImageLoaderComponent} from '../common/image-loader.component';

@Component({
  imports: [TranslateModule, ImageLoaderComponent],
  selector: 'pony-mobile-artwork',
  templateUrl: './mobile-artwork.component.html',
  styleUrl: './mobile-artwork.component.scss',
})
export class MobileArtworkComponent {

  @Input()
  url: string | undefined;

  protected readonly activeModal = inject(NgbActiveModal);
}
