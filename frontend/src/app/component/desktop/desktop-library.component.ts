import {Component, inject, OnDestroy, OnInit} from '@angular/core';
import {Router} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {Subscription} from 'rxjs';
import {ScanStatisticsDto} from '../../domain/library.dto';
import {AuthenticationService} from '../../service/authentication.service';
import {LibraryScanService} from '../../service/library-scan.service';
import {CommonModule} from '@angular/common';
import {DesktopPlayerComponent} from './desktop-player.component';
import {DesktopToolbarComponent} from './desktop-toolbar.component';
import {DesktopArtistListComponent} from './artist/desktop-artist-list.component';
import {DesktopAlbumListComponent} from './album/desktop-album-list.component';
import {formatDuration, formatFileSize} from '../../utils/format.utils';
import {BrowserNotificationService} from '../../service/browser-notification.service';
import {ThemeService} from '../../service/theme.service';

@Component({
    imports: [TranslateModule, CommonModule, DesktopPlayerComponent, DesktopToolbarComponent, DesktopArtistListComponent, DesktopAlbumListComponent],
    selector: 'pony-desktop-library',
    templateUrl: './desktop-library.component.html',
    styleUrls: ['./desktop-library.component.scss']
})
export class DesktopLibraryComponent implements OnInit, OnDestroy {

  private readonly router = inject(Router);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly translateService = inject(TranslateService);
  private readonly browserNotificationService = inject(BrowserNotificationService);
  protected readonly themeService = inject(ThemeService);

  private loggedOutSubscription: Subscription | undefined;
  private scanStatisticsSubscription: Subscription | undefined;

  scanStatistics: ScanStatisticsDto | undefined | null;
  size: string | undefined;
  duration: string | undefined;

  ngOnInit(): void {
    this.loggedOutSubscription = this.authenticationService.observeLogout()
      .subscribe(user => {
        console.info(`User ${user?.email} has been logged out.`);
        this.router.navigate(['/login'], {replaceUrl: true});
      });
    this.scanStatisticsSubscription = this.libraryScanService.observeScanStatistics()
      .subscribe(scanStatistics => {
        this.scanStatistics = scanStatistics;
        this.size = this.calculateSize();
        this.duration = this.calculateDuration();
      });
    this.libraryScanService.updateScanStatistics().subscribe();
    this.browserNotificationService.requestPermission().subscribe();
  }

  ngOnDestroy(): void {
    this.loggedOutSubscription?.unsubscribe();
    this.scanStatisticsSubscription?.unsubscribe();
  }

  private calculateSize(): string | undefined {
    return this.scanStatistics ? formatFileSize(this.scanStatistics.songSize) : undefined;
  }

  private calculateDuration(): string | undefined {
    return this.scanStatistics ? formatDuration(this.scanStatistics.duration, this.translateService, 'compact') : undefined;
  }
}
