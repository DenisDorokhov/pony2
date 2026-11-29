import {inject} from '@angular/core';
import {Router, Routes} from '@angular/router';
import {NotInstalledGuard} from './service/not-installed-guard.service';
import {InstalledGuard} from './service/installed-guard.service';
import {AuthenticatedGuard} from './service/authenticated-guard.service';
import {NotAuthenticatedGuard} from './service/not-authenticated-guard.service';
import {InstallationComponent} from './component/installation.component';
import {LoginComponent} from './component/login.component';
import {isPhoneBrowser} from './utils/mobile.utils';

function libraryPath(): string {
  return isPhoneBrowser() ? '/library/mobile' : '/library';
}

export const routes: Routes = [
  {path: 'install', component: InstallationComponent, canMatch: [NotInstalledGuard]},
  {
    path: 'library/mobile',
    canMatch: [InstalledGuard, AuthenticatedGuard],
    loadChildren: () => import('./component/library/mobile/mobile-library.routes').then(module => module.mobileLibraryRoutes),
  },
  {
    path: 'library',
    pathMatch: 'full',
    canMatch: [InstalledGuard, AuthenticatedGuard, () => !isPhoneBrowser() || inject(Router).parseUrl('/library/mobile')],
    loadComponent: () => import('./component/library/library.component').then(module => module.LibraryComponent),
  },
  {path: 'login', component: LoginComponent, canMatch: [InstalledGuard, NotAuthenticatedGuard]},
  {path: '**', redirectTo: libraryPath},
];
