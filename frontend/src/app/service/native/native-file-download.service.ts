import {inject, Injectable} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';
import {NotificationService} from '../notification.service';
import {ponyFiles} from './plugin/pony-files.plugin';

@Injectable()
export class NativeFileDownloadService {

  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);

  async download(path: string): Promise<void> {
    try {
      await ponyFiles.save({path});
    } catch {
      this.notificationService.error(this.translateService.instant('library.song.download'),
        this.translateService.instant('shared.errorIndicatorLabel'));
    }
  }
}
