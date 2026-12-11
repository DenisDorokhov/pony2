import {Component, inject, Input} from '@angular/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {NotificationService} from '../../../service/notification.service';

@Component({
  imports: [
    TranslateModule
  ],
  selector: 'pony-desktop-open-subsonic-api-key',
  templateUrl: './desktop-open-subsonic-api-key.component.html',
  styleUrls: ['./desktop-open-subsonic-api-key.component.scss']
})
export class DesktopOpenSubsonicApiKeyComponent {

  @Input()
  apiKey!: string;

  protected readonly activeModal = inject(NgbActiveModal);

  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);

  protected isCopyToClipboardAvailable() {
    return navigator?.clipboard?.writeText;
  }

  protected copyToClipboard() {
    navigator.clipboard.writeText(this.apiKey).then(
      () => {
        this.notificationService.success(
          this.translateService.instant('notification.generateApiKeyTitle'),
          this.translateService.instant('notification.generateApiKeyText')
        );
      },
      () => {
        this.notificationService.error(
          this.translateService.instant('notification.generateApiKeyTitle'),
          this.translateService.instant('notification.generateApiKeyCopyErrorText')
        );
      },
    );
  }
}
