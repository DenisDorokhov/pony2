import {Component, DestroyRef, inject, OnDestroy, OnInit, TemplateRef} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationEnd, Router, RouterLink, RouterOutlet} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {NgbOffcanvas, NgbOffcanvasRef} from '@ng-bootstrap/ng-bootstrap';
import {filter} from 'rxjs';
import {AuthenticationService} from '../../../service/authentication.service';
import {BrowserNotificationService} from '../../../service/browser-notification.service';
import {LibraryScanService} from '../../../service/library-scan.service';
import {MobileScrollRestorationService} from '../../../service/mobile-scroll-restoration.service';
import {MobileArtistsComponent} from './mobile-artists.component';
import {MobilePlayerComponent} from './mobile-player.component';

@Component({
    imports: [TranslateModule, RouterLink, RouterOutlet, MobileArtistsComponent, MobilePlayerComponent],
    providers: [MobileScrollRestorationService],
    selector: 'pony-mobile-library',
    templateUrl: './mobile-library.component.html',
    styleUrl: './mobile-library.component.scss',
})
export class MobileLibraryComponent implements OnInit, OnDestroy {

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly browserNotificationService = inject(BrowserNotificationService);
  private readonly offcanvas = inject(NgbOffcanvas);
  private readonly destroyRef = inject(DestroyRef);
  private settingsSheet: NgbOffcanvasRef | undefined;

  protected section = '';
  protected requestedArtistFilter: string | undefined;
  protected playerExpanded = false;

  protected get isLibrarySection(): boolean {
    return this.section !== 'search' && this.section !== 'queue';
  }

  protected get isDetailSection(): boolean {
    return this.section === 'artist' || this.section === 'album';
  }

  ngOnInit(): void {
    this.readRoute();
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => {
      this.readRoute();
      this.playerExpanded = false;
      this.settingsSheet?.close();
    });
    this.authenticationService.observeLogout().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(user => {
        console.info(`User ${user?.email} has been logged out.`);
        this.router.navigate(['/login'], {replaceUrl: true});
      });
    this.libraryScanService.updateScanStatistics().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    this.browserNotificationService.requestPermission().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  ngOnDestroy(): void {
    this.settingsSheet?.close();
  }

  private readRoute(): void {
    this.section = this.route.snapshot.firstChild?.url[0]?.path ?? '';
    if (this.section === '') {
      const params = this.route.snapshot.queryParamMap;
      const country = params.get('country');
      this.requestedArtistFilter = country ? `country:${country}` : (params.get('genre') ?? undefined);
    }
  }

  protected showSettings(template: TemplateRef<unknown>): void {
    this.settingsSheet = this.offcanvas.open(template, {
      position: 'bottom',
      panelClass: 'h-auto rounded-top-4',
    });
    this.settingsSheet.hidden.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.settingsSheet = undefined);
  }

  protected signOut(): void {
    this.authenticationService.logout().subscribe();
  }
}
