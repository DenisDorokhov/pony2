import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {UserDto} from '../../domain/user.dto';
import {AuthenticationService} from '../../service/authentication.service';
import {LibraryDiscoveryService} from '../../service/library-discovery.service';
import {LibraryScanService} from '../../service/library-scan.service';
import {ThemeService} from '../../service/theme.service';
import {mobileSystemSections} from './admin/mobile-system.routes';
import {MobileNavigationState, MobileSystemSection} from './mobile-navigation.model';

@Component({
  imports: [RouterLink, TranslateModule],
  selector: 'pony-mobile-settings',
  templateUrl: './mobile-settings.component.html',
  styleUrl: './mobile-settings.component.scss',
})
export class MobileSettingsComponent implements OnInit {

  protected readonly themeService = inject(ThemeService);
  protected readonly adminRole = UserDto.Role.ADMIN;
  protected readonly systemSections = mobileSystemSections;
  protected readonly MobileSystemSection = MobileSystemSection;
  protected readonly returnToSettingsState: MobileNavigationState = {returnToSettings: true};
  protected currentUser: UserDto | undefined;
  protected currentTheme = this.themeService.theme;
  protected scanRunning = false;
  protected discoveryEnabled = false;
  protected discoveryRunning = false;

  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.authenticationService.observeAuthentication().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(user => {
      this.currentUser = user;
    });
    this.themeService.observeTheme().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(theme => {
      this.currentTheme = theme;
    });
    this.libraryScanService.observeScanJobProgress().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(progress => {
      this.scanRunning = !!progress;
    });
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(status => {
      this.discoveryEnabled = status?.discoveryEnabled === true;
      this.discoveryRunning = !!status?.progress;
    });
  }

  protected toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  protected signOut(): void {
    this.authenticationService.logout().subscribe();
  }
}
