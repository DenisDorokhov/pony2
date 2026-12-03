import {Component, inject} from '@angular/core';
import {ActivatedRoute, CanActivateChildFn, CanActivateFn, Route, Router} from '@angular/router';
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

export const canAccessDiscovery: CanActivateFn = () => {
  const settings = inject(Router).createUrlTree(['/library/m/settings']);
  if (inject(AuthenticationService).currentUser?.role !== UserDto.Role.ADMIN) {
    return settings;
  }
  return inject(LibraryDiscoveryService).observeDiscoveryStatus().pipe(
    map(status => status?.discoveryEnabled !== false || settings),
  );
};

const canAccessSystem: CanActivateChildFn = (route, state) => {
  if (route.url[0]?.path === 'discovery') {
    return canAccessDiscovery(route, state);
  }
  const settings = inject(Router).createUrlTree(['/library/m/settings']);
  if (inject(AuthenticationService).currentUser?.role !== UserDto.Role.ADMIN) {
    return settings;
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
    {
      path: 'discovery',
      loadComponent: () => import('./mobile-discovery.component').then(module => module.MobileDiscoveryComponent),
      data: {discoveryScreen: true, settingsBack: {label: 'discovery.header'}},
    },
    {
      path: 'discovery/tasks',
      loadComponent: () => import('./mobile-all-discovery-tasks.component').then(module => module.MobileAllDiscoveryTasksComponent),
      data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryTasks.allHeader'}},
    },
    {
      path: 'discovery/tasks/:discoveryTaskId',
      loadComponent: () => import('./mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
      data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryTask.header'}},
    },
    {
      path: 'discovery/:discoveryJobId',
      loadComponent: () => import('./mobile-discovery-job.component').then(module => module.MobileDiscoveryJobComponent),
      data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryJob.header'}},
    },
    {
      path: 'discovery/:discoveryJobId/tasks',
      loadComponent: () => import('./mobile-job-discovery-tasks.component').then(module => module.MobileJobDiscoveryTasksComponent),
      data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryTasks.jobHeader'}},
    },
    {
      path: 'discovery/:discoveryJobId/tasks/:discoveryTaskId',
      loadComponent: () => import('./mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
      data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryTask.header'}},
    },
    {
      path: 'log',
      loadComponent: () => import('./mobile-log.component').then(module => module.MobileLogComponent),
      data: {settingsBack: {label: 'log.header'}},
    },
    {
      path: 'users',
      loadComponent: () => import('./mobile-user-list.component').then(module => module.MobileUserListComponent),
      data: {settingsBack: {label: 'userList.header'}},
    },
    {
      path: 'users/new',
      loadComponent: () => import('./mobile-user.component').then(module => module.MobileUserComponent),
      data: {settingsBack: {up: 1, label: 'userList.header'}},
    },
    {
      path: 'users/:userId',
      loadComponent: () => import('./mobile-user.component').then(module => module.MobileUserComponent),
      data: {settingsBack: {up: 1, label: 'userList.header'}},
    },
    ...mobileSystemSections.filter(section => section.path === 'settings').map(section => ({
      path: section.path,
      component: MobileSystemEntryComponent,
      data: {section},
    })),
  ],
};
