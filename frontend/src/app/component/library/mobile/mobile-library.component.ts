import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {Router} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {AuthenticationService} from '../../../service/authentication.service';
import {BrowserNotificationService} from '../../../service/browser-notification.service';
import {LibraryScanService} from '../../../service/library-scan.service';

@Component({
    imports: [TranslateModule],
    selector: 'pony-mobile-library',
    templateUrl: './mobile-library.component.html',
})
export class MobileLibraryComponent implements OnInit {

  private readonly router = inject(Router);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly browserNotificationService = inject(BrowserNotificationService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.authenticationService.observeLogout().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(user => {
        console.info(`User ${user?.email} has been logged out.`);
        this.router.navigate(['/login'], {replaceUrl: true});
      });
    this.libraryScanService.updateScanStatistics().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    this.browserNotificationService.requestPermission().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  signOut() {
    this.authenticationService.logout().subscribe();
  }
}
