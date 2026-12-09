import {Routes} from '@angular/router';
import {NotInstalledGuard} from '../service/not-installed-guard.service';
import {InstalledGuard} from '../service/installed-guard.service';
import {AuthenticatedGuard} from '../service/authenticated-guard.service';
import {NotAuthenticatedGuard} from '../service/not-authenticated-guard.service';
import {InstallationComponent} from './installation.component';
import {LoginComponent} from './login.component';
import {isPhoneBrowser} from '../utils/mobile.utils';
import {isAndroid} from '../utils/platform.utils';
import {NativeServerGuard} from '../service/native/native-server-guard.service';

function libraryPath(): string {
  return isAndroid() || isPhoneBrowser() ? '/library/m' : '/library/d';
}

export const routes: Routes = [
  {
    path: 'server',
    canMatch: [isAndroid],
    loadComponent: () => import('./native/native-server-connection.component').then(module => module.NativeServerConnectionComponent),
  },
  {path: 'install', component: InstallationComponent, canMatch: [isAndroid() ? NativeServerGuard : NotInstalledGuard]},
  {path: 'library', pathMatch: 'full', redirectTo: libraryPath},
  {
    path: 'library/m',
    canMatch: [isAndroid() ? NativeServerGuard : InstalledGuard, AuthenticatedGuard],
    loadChildren: () => import('./mobile/mobile-library.routes').then(module => module.mobileLibraryRoutes),
  },
  {
    path: 'library/d',
    canMatch: [() => !isAndroid(), InstalledGuard, AuthenticatedGuard],
    loadComponent: () => import('./desktop/desktop-library.component').then(module => module.DesktopLibraryComponent),
    children: [{path: 'artist/:artistId', children: []}],
  },
  {
    path: 'login',
    component: LoginComponent,
    canMatch: [isAndroid() ? NativeServerGuard : InstalledGuard, NotAuthenticatedGuard],
  },
  {path: '**', redirectTo: libraryPath},
];
