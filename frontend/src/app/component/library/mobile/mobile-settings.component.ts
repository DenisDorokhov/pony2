import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {UserDto} from '../../../domain/user.dto';
import {AuthenticationService} from '../../../service/authentication.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {ThemeService} from '../../../service/theme.service';
import {mobileSystemSections} from './mobile-system.routes';

@Component({
  imports: [RouterLink, TranslateModule],
  selector: 'pony-mobile-settings',
  templateUrl: './mobile-settings.component.html',
  styleUrl: './mobile-settings.component.scss',
})
export class MobileSettingsComponent implements OnInit {

  private readonly authenticationService = inject(AuthenticationService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly themeService = inject(ThemeService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly adminRole = UserDto.Role.ADMIN;
  protected readonly systemSections = mobileSystemSections;
  protected currentUser: UserDto | undefined;
  protected currentTheme = this.themeService.theme;
  protected discoveryEnabled = true;

  ngOnInit(): void {
    this.authenticationService.observeAuthentication().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(user => {
      this.currentUser = user;
    });
    this.themeService.observeTheme().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(theme => {
      this.currentTheme = theme;
    });
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(status => {
      this.discoveryEnabled = status?.discoveryEnabled !== false;
    });
  }

  protected toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  protected signOut(): void {
    this.authenticationService.logout().subscribe();
  }
}
