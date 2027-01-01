import {Location} from '@angular/common';
import {inject, Injectable} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {SystemBars, SystemBarsStyle} from '@capacitor/core';
import {TranslateService} from '@ngx-translate/core';
import {EMPTY, forkJoin, Observable, of, throwError} from 'rxjs';
import {catchError, filter, mergeMap, pairwise, switchMap, tap} from 'rxjs/operators';
import {AuthenticationService} from '../authentication.service';
import {InstallationService} from '../installation.service';
import {LibraryService} from '../library.service';
import {NotificationService} from '../notification.service';
import {PlaybackService} from '../playback.service';
import {PlaylistService} from '../playlist.service';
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
  private readonly installationService = inject(InstallationService);
  private readonly libraryService = inject(LibraryService);
  private readonly notificationService = inject(NotificationService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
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
    ).subscribe(() => {
      this.libraryService.requestRefresh();
      this.restorePlayback();
    });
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
    this.restorePlayback();
    return forkJoin([
      this.loadList(this.libraryService.requestGenres()),
      this.loadList(this.libraryService.requestArtists()),
      this.loadList(this.playlistService.requestLikePlaylist()),
      this.loadList(this.playlistService.requestPlaylists()),
    ]).pipe(
      tap(lists => {
        if (lists.includes(undefined)) {
          this.notificationService.error(
            this.translateService.instant('mobile.library'),
            this.translateService.instant('shared.errorIndicatorLabel'),
          );
        }
      }),
    );
  }

  private loadList(request: Observable<unknown>): Observable<unknown> {
    // Let the other lists finish unless the server has rejected the session.
    return request.pipe(catchError(error => error.status === 401 ? throwError(() => error) : of(undefined)));
  }

  private restorePlayback(): void {
    this.playbackService.restoreQueueState().subscribe({
      error: error => console.warn('Could not restore the Android playback queue.', error),
    });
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
