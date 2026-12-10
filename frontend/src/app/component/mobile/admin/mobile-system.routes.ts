import {inject} from '@angular/core';
import {CanActivateChildFn, CanActivateFn, Route, Router} from '@angular/router';
import {map} from 'rxjs';
import {UserDto} from '../../../domain/user.dto';
import {AuthenticationService} from '../../../service/authentication.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {MobileScanningComponent} from './scanning/mobile-scanning.component';
import {MobileScanJobComponent} from './scanning/mobile-scan-job.component';
import {MobileLibraryRouteData, MobileLibrarySection, MobileSystemSection} from '../mobile-navigation.model';

export const mobileSystemSections = [
  {path: MobileSystemSection.SCANNING, icon: 'binoculars-fill', label: 'library.toolbar.scanningButton'},
  {path: MobileSystemSection.DISCOVERY, icon: 'stars', label: 'library.toolbar.discoveryButton'},
  {path: MobileSystemSection.LOG, icon: 'receipt-cutoff', label: 'library.toolbar.logButton'},
  {path: MobileSystemSection.USERS, icon: 'people-fill', label: 'library.toolbar.usersButton'},
  {path: MobileSystemSection.SETTINGS, icon: 'sliders', label: 'library.toolbar.settingsButton'},
];

export const canAccessDiscovery: CanActivateFn = () => {
  const settings = inject(Router).createUrlTree(['/library/m', MobileLibrarySection.SETTINGS]);
  if (inject(AuthenticationService).currentUser?.role !== UserDto.Role.ADMIN) {
    return settings;
  }
  return inject(LibraryDiscoveryService).observeDiscoveryStatus().pipe(
    map(status => status?.discoveryEnabled !== false || settings),
  );
};

const canAccessSystem: CanActivateChildFn = (route, state) => {
  if (route.url[0]?.path === MobileSystemSection.DISCOVERY) {
    return canAccessDiscovery(route, state);
  }
  const settings = inject(Router).createUrlTree(['/library/m', MobileLibrarySection.SETTINGS]);
  if (inject(AuthenticationService).currentUser?.role !== UserDto.Role.ADMIN) {
    return settings;
  }
  return true;
};

export const mobileSystemRoute: Route = {
  path: '',
  canActivateChild: [canAccessSystem],
  children: [
    {path: MobileSystemSection.SCANNING, component: MobileScanningComponent},
    {
      path: `${MobileSystemSection.SCANNING}/:scanJobId`,
      component: MobileScanJobComponent,
    },
    {
      path: MobileSystemSection.DISCOVERY,
      loadComponent: () => import('./discovery/mobile-discovery.component').then(module => module.MobileDiscoveryComponent),
      data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
    },
    {
      path: `${MobileSystemSection.DISCOVERY}/tasks`,
      loadComponent: () => import('./discovery/mobile-all-discovery-tasks.component').then(module => module.MobileAllDiscoveryTasksComponent),
      data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
    },
    {
      path: `${MobileSystemSection.DISCOVERY}/tasks/:discoveryTaskId`,
      loadComponent: () => import('./discovery/mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
      data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
    },
    {
      path: `${MobileSystemSection.DISCOVERY}/:discoveryJobId`,
      loadComponent: () => import('./discovery/mobile-discovery-job.component').then(module => module.MobileDiscoveryJobComponent),
      data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
    },
    {
      path: `${MobileSystemSection.DISCOVERY}/:discoveryJobId/tasks`,
      loadComponent: () => import('./discovery/mobile-job-discovery-tasks.component').then(module => module.MobileJobDiscoveryTasksComponent),
      data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
    },
    {
      path: `${MobileSystemSection.DISCOVERY}/:discoveryJobId/tasks/:discoveryTaskId`,
      loadComponent: () => import('./discovery/mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
      data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
    },
    {
      path: MobileSystemSection.LOG,
      loadComponent: () => import('./mobile-log.component').then(module => module.MobileLogComponent),
    },
    {
      path: MobileSystemSection.USERS,
      loadComponent: () => import('./user/mobile-user-list.component').then(module => module.MobileUserListComponent),
    },
    {
      path: `${MobileSystemSection.USERS}/new`,
      loadComponent: () => import('./user/mobile-user.component').then(module => module.MobileUserComponent),
    },
    {
      path: `${MobileSystemSection.USERS}/:userId`,
      loadComponent: () => import('./user/mobile-user.component').then(module => module.MobileUserComponent),
    },
    {
      path: MobileSystemSection.SETTINGS,
      loadComponent: () => import('./mobile-system-settings.component').then(module => module.MobileSystemSettingsComponent),
    },
  ],
};
