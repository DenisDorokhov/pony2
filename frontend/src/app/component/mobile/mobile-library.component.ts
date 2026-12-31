import {NgTemplateOutlet} from '@angular/common';
import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink, RouterOutlet} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {catchError, combineLatest, distinctUntilChanged, EMPTY, filter, map, startWith, tap} from 'rxjs';
import {UserDto} from '../../domain/user.dto';
import {AuthenticationService} from '../../service/authentication.service';
import {BrowserNotificationService} from '../../service/browser-notification.service';
import {LibraryDiscoveryService} from '../../service/library-discovery.service';
import {LibraryScanService} from '../../service/library-scan.service';
import {MobileViewOverlayService} from '../../service/mobile/mobile-view-overlay.service';
import {MobileScrollRestorationService} from '../../service/mobile/mobile-scroll-restoration.service';
import {ponyActivity} from '../../service/native/plugin/pony-activity.plugin';
import {ThemeService} from '../../service/theme.service';
import {isAndroid} from '../../utils/platform.utils';
import {MobileArtistsComponent} from './artist/mobile-artists.component';
import {MobileHistoryComponent} from './mobile-history.component';
import {MobileLibraryRouteData, MobileLibrarySection, MobileNavigationState} from './mobile-navigation.model';
import {MobilePlayerComponent} from './mobile-player.component';
import {MobilePlaylistsComponent} from './playlist/mobile-playlists.component';
import {MobileSearchComponent} from './mobile-search.component';

@Component({
    imports: [
      NgTemplateOutlet, TranslateModule, RouterLink, RouterOutlet, MobileArtistsComponent, MobileHistoryComponent,
      MobilePlayerComponent, MobilePlaylistsComponent, MobileSearchComponent,
    ],
    providers: [MobileViewOverlayService, MobileScrollRestorationService],
    selector: 'pony-mobile-library',
    templateUrl: './mobile-library.component.html',
    styleUrl: './mobile-library.component.scss',
})
export class MobileLibraryComponent implements OnInit {

  protected readonly themeService = inject(ThemeService);
  protected readonly MobileLibrarySection = MobileLibrarySection;
  protected readonly tabNavigationState: MobileNavigationState = {mobileTabNavigation: true};

  protected section: MobileLibrarySection | undefined = MobileLibrarySection.ARTISTS;
  protected hasRoutedPage = false;
  protected requestedArtistFilter: string | undefined;
  protected scanRunning = false;
  protected discoveryEnabled = true;
  protected discoveryRunning = false;
  protected scanToDiscoveryTransition = false;

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly browserNotificationService = inject(BrowserNotificationService);
  private readonly destroyRef = inject(DestroyRef);

  protected get isLibrarySection(): boolean {
    return this.section !== MobileLibrarySection.SEARCH &&
      this.section !== MobileLibrarySection.QUEUE &&
      this.section !== MobileLibrarySection.SETTINGS;
  }

  protected get isAdmin(): boolean {
    return this.authenticationService.currentUser?.role === UserDto.Role.ADMIN;
  }

  ngOnInit(): void {
    this.readRoute();
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      map(event => event.urlAfterRedirects.split('#', 1)[0]),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.readRoute());
    this.libraryScanService.observeScanJobProgress().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(progress => {
      this.scanToDiscoveryTransition = progress === null && this.scanRunning && this.discoveryEnabled;
      this.scanRunning = !!progress;
    });
    combineLatest([
      this.libraryDiscoveryService.observeDiscoveryStatus().pipe(tap(status => {
        this.discoveryEnabled = status?.discoveryEnabled !== false;
        this.discoveryRunning = !!status?.progress;
        this.scanToDiscoveryTransition = false;
      })),
      this.router.events.pipe(filter(event => event instanceof NavigationEnd), startWith(undefined)),
    ]).pipe(
      filter(([status]) => status?.discoveryEnabled === false),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => {
      const data: MobileLibraryRouteData | undefined = this.getActivePageRoute()?.data;
      if (data?.discoveryScreen === true) {
        this.router.navigate(['/library/m/settings'], {replaceUrl: true});
      }
    });
    this.authenticationService.observeLogout().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(async user => {
        console.info(`User ${user?.email} has been logged out.`);
        const navigated = await this.router.navigate(['/login'], {replaceUrl: true});
        if (navigated && isAndroid()) {
          ponyActivity.clearNavigationHistory().catch(error => console.warn('Could not clear Android navigation history.', error));
        }
      });
    this.libraryScanService.updateScanStatistics().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    this.browserNotificationService.requestPermission().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  protected startScanJob(): void {
    if (this.scanRunning) {
      this.router.navigate(['/library/m/settings/scanning']);
    } else if (this.discoveryRunning) {
      this.router.navigate(['/library/m/settings/discovery']);
    } else {
      this.libraryScanService.startScanJob().pipe(
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => this.router.navigate(['/library/m/settings/scanning']));
    }
  }

  private readRoute(): void {
    const sectionPath = this.route.snapshot.firstChild?.url[0]?.path ?? MobileLibrarySection.ARTISTS;
    this.section = Object.values(MobileLibrarySection).find(section => section === sectionPath);
    this.hasRoutedPage = !!this.getActivePageRoute()?.component;
    if (this.section === MobileLibrarySection.ARTISTS) {
      const params = this.route.snapshot.queryParamMap;
      const country = params.get('country');
      this.requestedArtistFilter = country ? `country:${country}` : (params.get('genre') ?? undefined);
    }
  }

  private getActivePageRoute(): ActivatedRouteSnapshot | null {
    let page = this.route.snapshot.firstChild;
    while (page?.firstChild) {
      page = page.firstChild;
    }
    return page;
  }
}
