import {NgTemplateOutlet} from '@angular/common';
import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, NavigationEnd, Router, RouterLink, RouterOutlet} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {distinctUntilChanged, filter, map} from 'rxjs';
import {AuthenticationService} from '../../../service/authentication.service';
import {BrowserNotificationService} from '../../../service/browser-notification.service';
import {LibraryScanService} from '../../../service/library-scan.service';
import {MobileOverlayService} from '../../../service/mobile-overlay.service';
import {MobileScrollRestorationService} from '../../../service/mobile-scroll-restoration.service';
import {MobileArtistsComponent} from './mobile-artists.component';
import {MobileHistoryComponent} from './mobile-history.component';
import {MobilePanelDirective} from './mobile-panel.directive';
import {MobilePlayerComponent} from './mobile-player.component';
import {MobilePlaylistsComponent} from './mobile-playlists.component';
import {MobileSearchComponent} from './mobile-search.component';

@Component({
    imports: [
      NgTemplateOutlet, TranslateModule, RouterLink, RouterOutlet, MobileArtistsComponent, MobileHistoryComponent,
      MobilePanelDirective, MobilePlayerComponent, MobilePlaylistsComponent, MobileSearchComponent,
    ],
    providers: [MobileOverlayService, MobileScrollRestorationService],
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

  protected readonly overlays = inject(MobileOverlayService);

  protected section = '';
  protected requestedArtistFilter: string | undefined;

  protected get isLibrarySection(): boolean {
    return this.section !== 'search' && this.section !== 'queue';
  }

  protected get isDetailSection(): boolean {
    return this.section === 'artist' || this.section === 'album' || this.section === 'playlist';
  }

  ngOnInit(): void {
    this.readRoute();
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      map(event => event.urlAfterRedirects.split('#', 1)[0]),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.readRoute());
    this.authenticationService.observeLogout().pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(user => {
        console.info(`User ${user?.email} has been logged out.`);
        this.router.navigate(['/login'], {replaceUrl: true});
      });
    this.libraryScanService.updateScanStatistics().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    this.browserNotificationService.requestPermission().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  private readRoute(): void {
    this.section = this.route.snapshot.firstChild?.url[0]?.path ?? '';
    if (this.section === '') {
      const params = this.route.snapshot.queryParamMap;
      const country = params.get('country');
      this.requestedArtistFilter = country ? `country:${country}` : (params.get('genre') ?? undefined);
    }
  }

  protected signOut(): void {
    this.authenticationService.logout().subscribe();
  }
}
