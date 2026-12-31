import {Location} from '@angular/common';
import {HttpErrorResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {SystemBars, SystemBarsStyle} from '@capacitor/core';
import {TranslateService} from '@ngx-translate/core';
import {defer, EMPTY, lastValueFrom, Observable, of} from 'rxjs';
import {catchError, defaultIfEmpty, ignoreElements, mergeMap, tap, timeout} from 'rxjs/operators';
import {ErrorDto} from '../../domain/common.dto';
import {AuthenticationService} from '../authentication.service';
import {InitializerService} from '../initializer.service';
import {InstallationService} from '../installation.service';
import {ThemeService} from '../theme.service';
import {TokenStorageService} from '../token-storage.service';
import {NativeConnectivityService} from './native-connectivity.service';
import {NativeSessionService} from './native-session.service';
import {ponyActivity} from './plugin/pony-activity.plugin';
import {NativeServerConnectionService} from './native-server-connection.service';

@Injectable()
export class NativeInitializerService {

  private readonly translateService = inject(TranslateService);
  private readonly location = inject(Location);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly nativeConnectivityService = inject(NativeConnectivityService);
  private readonly initializerService = inject(InitializerService);
  private readonly installationService = inject(InstallationService);
  private readonly nativeSessionService = inject(NativeSessionService);
  private readonly nativeServerConnectionService = inject(NativeServerConnectionService);
  private readonly themeService = inject(ThemeService);
  private readonly tokenStorageService = inject(TokenStorageService);

  constructor() {
    this.themeService.observeTheme().pipe(takeUntilDestroyed()).subscribe(theme => {
      ponyActivity.setTheme({theme, followSystem: !this.themeService.hasSavedTheme})
        .then(() => SystemBars.setStyle({style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light}))
        .catch(error => console.warn('Could not apply the Android system bar theme.', error));
    });
  }

  initApp(): Promise<unknown> {
    this.nativeConnectivityService.start(this.nativeServerConnectionService.origin);
    this.translateService.setDefaultLang('en');
    this.translateService.use('en');
    window.document.title = this.translateService.instant('noSongTitle');

    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }

    return lastValueFrom(defer(() => {
      this.tokenStorageService.staticToken = undefined;
      return this.nativeServerConnectionService.origin ? this.restoreSession() : EMPTY;
    }).pipe(
      catchError(error => this.handleStartupError(error)),
      defaultIfEmpty(undefined),
      tap({
        next: () => {
          Object.assign(window, {ponyBootstrapSuccess: true});
        },
        error: () => {
          Object.assign(window, {ponyBootstrapError: true});
        },
      }),
    ));
  }

  private restoreSession(): Observable<unknown> {
    return this.installationService.requestInstallationStatus().pipe(
      catchError(() => of(undefined)),
      mergeMap(status => {
        if (typeof status?.installed !== 'boolean') {
          return this.showStartupError();
        }
        if (!status.installed) {
          return EMPTY;
        }
        return this.authenticationService.authenticate().pipe(
          mergeMap(() => this.initializerService.initLibrary()),
        );
      }),
    );
  }

  private handleStartupError(error: unknown): Observable<never> {
    if (error && typeof error === 'object' && 'code' in error && error.code === ErrorDto.Code.AUTHENTICATION_FAILED) {
      return EMPTY;
    }
    if (error instanceof HttpErrorResponse && error.status === 401) {
      this.tokenStorageService.accessToken = undefined;
      return this.nativeSessionService.clear().pipe(
        timeout(5000),
        catchError(() => of(undefined)),
        tap(() => window.location.replace('/login')),
        ignoreElements(),
      );
    }
    return this.showStartupError();
  }

  private showStartupError(): Observable<never> {
    this.location.replaceState('/server', 'startupError=true');
    return EMPTY;
  }
}
