import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed, toSignal} from '@angular/core/rxjs-interop';
import {DesktopCurrentUserComponent} from './user/desktop-current-user.component';
import {DesktopLogComponent} from './admin/desktop-log.component';
import {DesktopScanningComponent} from './admin/scanning/desktop-scanning.component';
import {DesktopDiscoveryComponent} from './admin/discovery/desktop-discovery.component';
import {DesktopSettingsComponent} from './admin/desktop-settings.component';
import {DesktopUserListComponent} from './admin/user/desktop-user-list.component';
import {UserDto} from '../../domain/user.dto';
import {AuthenticationService} from '../../service/authentication.service';
import {TranslateModule} from '@ngx-translate/core';
import {NgbDropdownModule, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {LibraryScanService} from '../../service/library-scan.service';
import {LibraryDiscoveryService} from '../../service/library-discovery.service';
import {DesktopFastSearchComponent} from './desktop-fast-search.component';
import {DesktopQueueComponent} from './desktop-queue.component';
import {PlaybackMode, PlaybackService} from '../../service/playback.service';
import {DesktopHistoryComponent} from './desktop-history.component';
import {DesktopPlaylistComponent} from './playlist/desktop-playlist.component';
import {Theme, ThemeService} from '../../service/theme.service';
import Role = UserDto.Role;

@Component({
  imports: [TranslateModule, NgbDropdownModule, DesktopFastSearchComponent],
  selector: 'pony-desktop-toolbar',
  templateUrl: './desktop-toolbar.component.html',
  styleUrls: ['./desktop-toolbar.component.scss']
})
export class DesktopToolbarComponent implements OnInit {

  protected PlaybackMode = PlaybackMode;

  protected currentUser: UserDto | undefined;

  protected scanRunning = false;
  protected discoveryEnabled = true;
  protected discoveryRunning = false;
  protected scanToDiscoveryTransition = false;
  protected playbackMode: PlaybackMode;
  protected currentTheme: Theme;
  protected readonly playbackService = inject(PlaybackService);
  protected readonly queue = toSignal(this.playbackService.observeQueue(), {requireSync: true});

  private readonly libraryScanService = inject(LibraryScanService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly themeService = inject(ThemeService);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.playbackMode = this.playbackService.mode;
    this.currentTheme = this.themeService.theme;
  }

  ngOnInit(): void {
    this.libraryScanService.observeScanStatistics().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(scanStatistics => {
      if (scanStatistics === null && this.authenticationService.currentUser?.role === Role.ADMIN) {
        this.openScanning();
      }
    });
    this.authenticationService.observeAuthentication().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(user =>
      this.currentUser = user);
    this.playbackService.observeMode().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(mode => this.playbackMode = mode);
    this.themeService.observeTheme().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(theme => this.currentTheme = theme);
    this.libraryScanService.observeScanJobProgress().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(scanJobProgress => {
      this.scanToDiscoveryTransition = scanJobProgress === null && this.scanRunning && this.discoveryEnabled;
      this.scanRunning = scanJobProgress !== undefined && scanJobProgress !== null;
    });
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(discoveryStatus => {
      this.discoveryEnabled = discoveryStatus?.discoveryEnabled !== false;
      this.discoveryRunning = !!discoveryStatus?.progress;
      this.scanToDiscoveryTransition = false;
    });
  }

  protected startScanJob() {
    if (this.scanRunning) {
      this.openScanning();
    } else if (this.discoveryRunning) {
      this.openDiscovery();
    } else {
      this.libraryScanService.startScanJob().subscribe({
        next: () => this.openScanning()
      });
    }
  }

  protected openProfile() {
    this.modal.open(DesktopCurrentUserComponent).closed.subscribe(user => {
      if (user) {
        this.authenticationService.authenticate().subscribe();
      }
    });
  }

  protected signOut() {
    this.authenticationService.logout().subscribe();
  }

  protected openSettings() {
    this.modal.open(DesktopSettingsComponent, {size: 'lg'});
  }

  protected openScanning() {
    this.modal.open(DesktopScanningComponent, {size: 'xl'});
  }

  protected openDiscovery() {
    this.modal.open(DesktopDiscoveryComponent, {size: 'xl'});
  }

  protected openLog() {
    this.modal.open(DesktopLogComponent, {size: 'xl'});
  }

  protected openUsers() {
    this.modal.open(DesktopUserListComponent, {size: 'xl'});
  }

  protected openQueue() {
    this.modal.open(DesktopQueueComponent, {size: 'lg'});
  }

  protected setPlaybackMode(mode: PlaybackMode) {
    this.playbackService.mode = mode;
  }

  protected openPlaylists() {
    this.modal.open(DesktopPlaylistComponent, {size: 'lg'});
  }

  protected openHistory() {
    this.modal.open(DesktopHistoryComponent, {size: 'lg'});
  }

  protected toggleTheme() {
    this.themeService.toggleTheme();
  }
}
