import {Routes} from '@angular/router';
import {NotInstalledGuard} from './service/not-installed-guard.service';
import {InstalledGuard} from './service/installed-guard.service';
import {AuthenticatedGuard} from './service/authenticated-guard.service';
import {NotAuthenticatedGuard} from './service/not-authenticated-guard.service';
import {InstallationComponent} from './component/installation.component';
import {LoginComponent} from './component/login.component';
import {isPhoneBrowser} from './utils/mobile.utils';
import {isAndroidPrototype} from './utils/android-prototype.utils';

function libraryPath(): string {
  return isAndroidPrototype || isPhoneBrowser() ? '/library/m' : '/library/d';
}

export const routes: Routes = [
  {path: 'install', component: InstallationComponent, canMatch: [NotInstalledGuard]},
  {path: 'library', pathMatch: 'full', redirectTo: libraryPath},
  {
    path: 'library/m',
    canMatch: [InstalledGuard, AuthenticatedGuard],
    loadChildren: () => import('./component/library/mobile/mobile-library.routes').then(module => module.mobileLibraryRoutes),
  },
  {
    path: 'library/d',
    canMatch: [() => !isAndroidPrototype, InstalledGuard, AuthenticatedGuard],
    loadComponent: () => import('./component/library/library.component').then(module => module.LibraryComponent),
    children: [{path: 'artist/:artistId', children: []}],
  },
  {path: 'login', component: LoginComponent, canMatch: [InstalledGuard, NotAuthenticatedGuard]},
  {path: '**', redirectTo: libraryPath},
];
