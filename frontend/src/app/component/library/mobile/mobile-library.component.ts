import {Location, NgTemplateOutlet} from '@angular/common';
import {afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationEnd, NavigationStart, Router, RouterLink, RouterOutlet} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {catchError, combineLatest, distinctUntilChanged, EMPTY, filter, map, startWith, tap} from 'rxjs';
import {UserDto} from '../../../domain/user.dto';
import {AuthenticationService} from '../../../service/authentication.service';
import {BrowserNotificationService} from '../../../service/browser-notification.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {LibraryScanService} from '../../../service/library-scan.service';
import {MobileOverlayService} from '../../../service/mobile-overlay.service';
import {MobileScrollRestorationService} from '../../../service/mobile-scroll-restoration.service';
import {ThemeService} from '../../../service/theme.service';
import {MobileArtistsComponent} from './mobile-artists.component';
import {MobileHistoryComponent} from './mobile-history.component';
import {MobilePlayerComponent} from './mobile-player.component';
import {MobilePlaylistsComponent} from './mobile-playlists.component';
import {MobileSearchComponent} from './mobile-search.component';

@Component({
    imports: [
      NgTemplateOutlet, TranslateModule, RouterLink, RouterOutlet, MobileArtistsComponent, MobileHistoryComponent,
      MobilePlayerComponent, MobilePlaylistsComponent, MobileSearchComponent,
    ],
    providers: [MobileOverlayService, MobileScrollRestorationService],
    selector: 'pony-mobile-library',
    templateUrl: './mobile-library.component.html',
    styleUrl: './mobile-library.component.scss',
})
export class MobileLibraryComponent implements OnInit {

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly browserNotificationService = inject(BrowserNotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  protected readonly themeService = inject(ThemeService);

  @ViewChild('settingsScroll')
  private settingsScroll?: ElementRef<HTMLElement>;
  private settingsMenuOffset = 0;

  protected section = '';
  protected settingsChild = '';
  protected settingsBack: {path?: string; label: string} | undefined;
  protected settingsBackState: {taskListOffset?: number; userListOffset?: number} | undefined;
  protected requestedArtistFilter: string | undefined;
  protected scanRunning = false;
  protected discoveryEnabled = true;
  protected discoveryRunning = false;
  protected scanToDiscoveryTransition = false;

  protected get isLibrarySection(): boolean {
    return this.section !== 'search' && this.section !== 'queue' && this.section !== 'settings';
  }

  protected get isDetailSection(): boolean {
    return this.section === 'artist' || this.section === 'album' || this.section === 'playlist' ||
      (this.section === 'settings' && this.settingsChild !== '');
  }

  protected get isAdmin(): boolean {
    return this.authenticationService.currentUser?.role === UserDto.Role.ADMIN;
  }

  ngOnInit(): void {
    this.readRoute();
    this.router.events.pipe(
      tap(event => {
        if (event instanceof NavigationStart && this.section === 'settings' && !this.settingsChild) {
          this.settingsMenuOffset = this.settingsScroll?.nativeElement.scrollTop ?? 0;
        }
      }),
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
      const child = this.route.snapshot.firstChild;
      const detailRoute = child?.url[0]?.path === 'settings' ? child.firstChild?.firstChild : child;
      if (detailRoute?.data['discoveryScreen'] === true) {
        this.router.navigate(['/library/m/settings'], {replaceUrl: true});
      }
    });
    this.authenticationService.observeLogout().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(user => {
        console.info(`User ${user?.email} has been logged out.`);
        this.router.navigate(['/login'], {replaceUrl: true});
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
    const child = this.route.snapshot.firstChild;
    this.section = child?.url[0]?.path ?? '';
    const settingsRoute = this.section === 'settings' ? child?.firstChild : undefined;
    this.settingsChild = settingsRoute?.url[0]?.path ?? (settingsRoute?.firstChild ? 'system' : '');
    const detailRoute = this.section === 'settings' ? settingsRoute?.firstChild : child;
    const state = this.location.getState() as {taskListOffset?: number; userListOffset?: number; returnToUsers?: boolean} | null;
    this.settingsBackState = undefined;
    if (detailRoute?.paramMap.has('discoveryTaskId') && state?.taskListOffset !== undefined) {
      this.settingsBackState = {taskListOffset: state.taskListOffset};
    } else if (state?.returnToUsers && state.userListOffset !== undefined) {
      this.settingsBackState = {userListOffset: state.userListOffset};
    }
    const back: {path?: string; up?: number; label: string} | undefined = detailRoute?.data['settingsBack'];
    if (back?.up && detailRoute) {
      const parentPath = detailRoute.pathFromRoot.flatMap(route => route.url.map(segment => segment.path)).slice(0, -back.up);
      this.settingsBack = {path: '/' + parentPath.join('/'), label: back.label};
    } else {
      this.settingsBack = back;
    }
    if (this.section === 'settings' || this.settingsBack) {
      const currentPath = this.router.url.split(/[?#]/, 1)[0];
      const previousPath = this.router.lastSuccessfulNavigation()?.previousNavigation?.finalUrl?.toString().split(/[?#]/, 1)[0];
      if (currentPath !== previousPath) {
        afterNextRender({
          write: () => this.settingsScroll?.nativeElement.scrollTo({top: this.settingsChild ? 0 : this.settingsMenuOffset}),
        }, {injector: this.injector});
      }
    }
    if (this.section === '') {
      const params = this.route.snapshot.queryParamMap;
      const country = params.get('country');
      this.requestedArtistFilter = country ? `country:${country}` : (params.get('genre') ?? undefined);
    }
  }
}
