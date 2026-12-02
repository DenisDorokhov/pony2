import {Component, inject} from '@angular/core';
import {ActivatedRoute, CanActivateChildFn, Route, Router} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {map} from 'rxjs';
import {UserDto} from '../../../domain/user.dto';
import {AuthenticationService} from '../../../service/authentication.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {MobileScanningComponent} from './mobile-scanning.component';
import {MobileScanJobComponent} from './mobile-scan-job.component';

export const mobileSystemSections = [
  {path: 'scanning', icon: 'binoculars-fill', label: 'library.toolbar.scanningButton'},
  {path: 'discovery', icon: 'stars', label: 'library.toolbar.discoveryButton'},
  {path: 'log', icon: 'receipt-cutoff', label: 'library.toolbar.logButton'},
  {path: 'users', icon: 'people-fill', label: 'library.toolbar.usersButton'},
  {path: 'settings', icon: 'sliders', label: 'library.toolbar.settingsButton'},
];

const canAccessSystem: CanActivateChildFn = route => {
  const settings = inject(Router).createUrlTree(['/library/m/settings']);
  if (inject(AuthenticationService).currentUser?.role !== UserDto.Role.ADMIN) {
    return settings;
  }
  if (route.routeConfig?.path === 'discovery') {
    return inject(LibraryDiscoveryService).observeDiscoveryStatus().pipe(
      map(status => status?.discoveryEnabled !== false || settings),
    );
  }
  return true;
};

@Component({
  imports: [TranslateModule],
  selector: 'pony-mobile-system-entry',
  template: `
    <h2 class="h5 d-flex align-items-center gap-2 mb-3">
      <i [class]="'bi bi-' + section.icon"></i>
      {{ section.label | translate }}
    </h2>
    <p class="text-body-secondary">{{ 'mobile.systemSectionPending' | translate }}</p>
  `,
})
class MobileSystemEntryComponent {

  protected readonly section: typeof mobileSystemSections[number] = inject(ActivatedRoute).snapshot.data['section'];
}

export const mobileSystemRoute: Route = {
  path: '',
  canActivateChild: [canAccessSystem],
  children: [
    {path: 'scanning', component: MobileScanningComponent, data: {settingsBack: {label: 'scanning.header'}}},
    {
      path: 'scanning/:scanJobId',
      component: MobileScanJobComponent,
      data: {settingsBack: {path: '/library/m/settings/scanning', label: 'scanJob.header'}},
    },
    ...mobileSystemSections.filter(section => section.path !== 'scanning').map(section => ({
      path: section.path,
      component: MobileSystemEntryComponent,
      data: {section},
    })),
  ],
};
