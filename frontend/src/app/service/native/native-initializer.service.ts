import {Location} from '@angular/common';
import {HttpErrorResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {SystemBars, SystemBarsStyle} from '@capacitor/core';
import {TranslateService} from '@ngx-translate/core';
import {EMPTY, Observable, throwError} from 'rxjs';
import {catchError, filter, mergeMap, pairwise, switchMap, tap} from 'rxjs/operators';
import {AuthenticationService} from '../authentication.service';
import {InitializerService} from '../initializer.service';
import {InstallationService} from '../installation.service';
import {LibraryService} from '../library.service';
import {ThemeService} from '../theme.service';
import {TokenStorageService} from '../token-storage.service';
import {NativeConnectivityService} from './native-connectivity.service';
import {NativeSessionService} from './native-session.service';
import {ponyActivity} from './plugin/pony-activity.plugin';
import {ConnectivityStatus} from './plugin/pony-connectivity.plugin';
import {NativeServerConnectionService} from './native-server-connection.service';

@Injectable()
export class NativeInitializerService {

  private readonly translateService = inject(TranslateService);
  private readonly location = inject(Location);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly nativeConnectivityService = inject(NativeConnectivityService);
  private readonly initializerService = inject(InitializerService);
  private readonly installationService = inject(InstallationService);
  private readonly libraryService = inject(LibraryService);
  private readonly nativeSessionService = inject(NativeSessionService);
  private readonly nativeServerConnectionService = inject(NativeServerConnectionService);
  private readonly themeService = inject(ThemeService);
  private readonly tokenStorageService = inject(TokenStorageService);

  constructor() {
    this.nativeConnectivityService.observeStatus().pipe(
      pairwise(),
      filter(([previous, current]) => previous === ConnectivityStatus.OFFLINE && current === ConnectivityStatus.ONLINE &&
        this.authenticationService.isAuthenticated),
      switchMap(() => this.authenticationService.authenticate().pipe(catchError(() => EMPTY))),
      takeUntilDestroyed(),
    ).subscribe();
    this.themeService.observeTheme().pipe(takeUntilDestroyed()).subscribe(theme => {
      ponyActivity.setTheme({theme, followSystem: !this.themeService.hasSavedTheme})
        .then(() => SystemBars.setStyle({style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light}))
        .catch(error => console.warn('Could not apply the Android system bar theme.', error));
    });
  }

  initApp(): Observable<unknown> {
    this.nativeConnectivityService.start(this.nativeServerConnectionService.origin);
    this.translateService.setDefaultLang('en');
    this.translateService.use('en');
    window.document.title = this.translateService.instant('noSongTitle');

    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }

    return this.restoreSession(this.nativeServerConnectionService.origin).pipe(
      catchError(() => this.handleStartupError()),
      tap({
        complete: () => {
          Object.assign(window, {ponyBootstrapSuccess: true});
        },
        error: () => {
          Object.assign(window, {ponyBootstrapError: true});
        },
      }),
    );
  }

  private restoreSession(origin: string | undefined): Observable<unknown> {
    if (!origin) {
      return EMPTY;
    }
    return this.nativeSessionService.restore(origin).pipe(
      mergeMap(() => this.installationService.requestInstallationStatus()),
      mergeMap(status => {
        if (typeof status?.installed !== 'boolean') {
          return this.showStartupError();
        }
        if (!this.tokenStorageService.accessToken) {
          return EMPTY;
        }
        if (!status.installed) {
          this.tokenStorageService.accessToken = undefined;
          return this.nativeSessionService.clear();
        }
        return this.authenticationService.authenticate().pipe(mergeMap(() => this.loadLibrary()));
      }),
    );
  }

  private loadLibrary(): Observable<unknown> {
    // Artists are currently the only library list available without the server.
    if (this.nativeConnectivityService.status === ConnectivityStatus.OFFLINE) {
      return this.libraryService.requestArtists();
    }
    return this.initializerService.initLibrary().pipe(
      // The WebView can receive a cached profile before the native offline event.
      catchError(error => error instanceof HttpErrorResponse && error.status === 0
        ? this.libraryService.requestArtists()
        : throwError(() => error)),
    );
  }

  private handleStartupError(): Observable<never> {
    if (this.installationService.installationStatus?.installed && !this.tokenStorageService.accessToken) {
      return EMPTY;
    }
    return this.showStartupError();
  }

  private showStartupError(): Observable<never> {
    this.location.replaceState('/server', 'startupError=true');
    return EMPTY;
  }
}
