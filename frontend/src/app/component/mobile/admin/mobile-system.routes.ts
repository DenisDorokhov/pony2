import {inject} from '@angular/core';
import {CanActivateChildFn, CanActivateFn, Route, Router} from '@angular/router';
import {map} from 'rxjs';
import {UserDto} from '../../../domain/user.dto';
import {AuthenticationService} from '../../../service/authentication.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {MobileScanningComponent} from './scanning/mobile-scanning.component';
import {MobileScanJobComponent} from './scanning/mobile-scan-job.component';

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

export const mobileSystemRoute: Route = {
  path: '',
  canActivateChild: [canAccessSystem],
  children: [
    {path: 'scanning', component: MobileScanningComponent},
    {
      path: 'scanning/:scanJobId',
      component: MobileScanJobComponent,
    },
    {
      path: 'discovery',
      loadComponent: () => import('./discovery/mobile-discovery.component').then(module => module.MobileDiscoveryComponent),
      data: {discoveryScreen: true},
    },
    {
      path: 'discovery/tasks',
      loadComponent: () => import('./discovery/mobile-all-discovery-tasks.component').then(module => module.MobileAllDiscoveryTasksComponent),
      data: {discoveryScreen: true},
    },
    {
      path: 'discovery/tasks/:discoveryTaskId',
      loadComponent: () => import('./discovery/mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
      data: {discoveryScreen: true},
    },
    {
      path: 'discovery/:discoveryJobId',
      loadComponent: () => import('./discovery/mobile-discovery-job.component').then(module => module.MobileDiscoveryJobComponent),
      data: {discoveryScreen: true},
    },
    {
      path: 'discovery/:discoveryJobId/tasks',
      loadComponent: () => import('./discovery/mobile-job-discovery-tasks.component').then(module => module.MobileJobDiscoveryTasksComponent),
      data: {discoveryScreen: true},
    },
    {
      path: 'discovery/:discoveryJobId/tasks/:discoveryTaskId',
      loadComponent: () => import('./discovery/mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
      data: {discoveryScreen: true},
    },
    {
      path: 'log',
      loadComponent: () => import('./mobile-log.component').then(module => module.MobileLogComponent),
    },
    {
      path: 'users',
      loadComponent: () => import('./user/mobile-user-list.component').then(module => module.MobileUserListComponent),
    },
    {
      path: 'users/new',
      loadComponent: () => import('./user/mobile-user.component').then(module => module.MobileUserComponent),
    },
    {
      path: 'users/:userId',
      loadComponent: () => import('./user/mobile-user.component').then(module => module.MobileUserComponent),
    },
    {
      path: 'settings',
      loadComponent: () => import('./mobile-system-settings.component').then(module => module.MobileSystemSettingsComponent),
    },
  ],
};
