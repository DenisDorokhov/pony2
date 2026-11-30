import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationEnd, Router, RouterLink, RouterOutlet} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {NgbDropdownModule} from '@ng-bootstrap/ng-bootstrap';
import {filter} from 'rxjs';
import {AuthenticationService} from '../../../service/authentication.service';
import {BrowserNotificationService} from '../../../service/browser-notification.service';
import {LibraryScanService} from '../../../service/library-scan.service';
import {MobileArtistsComponent} from './mobile-artists.component';
import {MobilePlayerComponent} from './mobile-player.component';

@Component({
    imports: [TranslateModule, RouterLink, RouterOutlet, NgbDropdownModule, MobileArtistsComponent, MobilePlayerComponent],
    selector: 'pony-mobile-library',
    templateUrl: './mobile-library.component.html',
    styleUrl: './mobile-library.component.scss',
})
export class MobileLibraryComponent implements OnInit {

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly browserNotificationService = inject(BrowserNotificationService);
  private readonly destroyRef = inject(DestroyRef);

  protected section = this.route.firstChild?.routeConfig?.path ?? '';
  protected playerExpanded = false;

  protected get isLibrarySection(): boolean {
    return this.section !== 'search' && this.section !== 'queue';
  }

  ngOnInit(): void {
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => {
      this.section = this.route.firstChild?.routeConfig?.path ?? '';
      this.playerExpanded = false;
    });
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
