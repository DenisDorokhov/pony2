import {inject, Injectable} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';
import {NotificationService} from '../notification.service';
import {ponyApi} from './plugin/pony-api.plugin';

@Injectable()
export class NativeFileExportService {

  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);

  async download(path: string): Promise<void> {
    try {
      await ponyApi.exportFile({path});
    } catch {
      this.notificationService.error(this.translateService.instant('library.song.download'),
        this.translateService.instant('shared.errorIndicatorLabel'));
    }
  }
}
