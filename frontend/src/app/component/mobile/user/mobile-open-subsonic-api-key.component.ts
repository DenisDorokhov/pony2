import {Component, inject, input} from '@angular/core';
import {NgbActiveOffcanvas} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {NotificationService} from '../../../service/notification.service';

@Component({
  imports: [TranslateModule],
  selector: 'pony-mobile-open-subsonic-api-key',
  templateUrl: './mobile-open-subsonic-api-key.component.html',
  styleUrl: './mobile-open-subsonic-api-key.component.scss',
})
export class MobileOpenSubsonicApiKeyComponent {

  readonly apiKey = input.required<string>();

  protected readonly activeOffcanvas = inject(NgbActiveOffcanvas);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);

  protected readonly canCopy = !!navigator.clipboard?.writeText;

  protected async copyToClipboard(): Promise<void> {
    const title = this.translateService.instant('notification.generateApiKeyTitle');
    try {
      await navigator.clipboard.writeText(this.apiKey());
      this.notificationService.success(title, this.translateService.instant('notification.generateApiKeyText'));
    } catch {
      this.notificationService.error(title, this.translateService.instant('notification.generateApiKeyCopyErrorText'));
    }
  }
}
