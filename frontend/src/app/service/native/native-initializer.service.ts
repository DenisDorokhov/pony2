import {Location} from '@angular/common';
import {HttpErrorResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';
import {defer, EMPTY, forkJoin, lastValueFrom, Observable, of} from 'rxjs';
import {catchError, defaultIfEmpty, ignoreElements, mergeMap, tap, timeout} from 'rxjs/operators';
import {ErrorDto} from '../../domain/common.dto';
import {AuthenticationService} from '../authentication.service';
import {InstallationService} from '../installation.service';
import {LibraryService} from '../library.service';
import {PlaybackService} from '../playback.service';
import {PlaylistService} from '../playlist.service';
import {TokenStorageService} from '../token-storage.service';
import {NativeSessionService} from './native-session.service';
import {ServerConnectionService} from './server-connection.service';

@Injectable()
export class NativeInitializerService {

  private readonly translateService = inject(TranslateService);
  private readonly location = inject(Location);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly installationService = inject(InstallationService);
  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly nativeSessionService = inject(NativeSessionService);
  private readonly serverConnectionService = inject(ServerConnectionService);
  private readonly tokenStorageService = inject(TokenStorageService);

  initialize(): Promise<unknown> {
    this.translateService.setDefaultLang('en');
    this.translateService.use('en');
    window.document.title = this.translateService.instant('noSongTitle');

    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }

    return lastValueFrom(defer(() => {
      this.tokenStorageService.staticToken = undefined;
      return this.serverConnectionService.origin ? this.initializeSession() : EMPTY;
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

  private initializeSession(): Observable<unknown> {
    return this.installationService.requestInstallationStatus().pipe(
      catchError(() => of(undefined)),
      mergeMap(status => {
        if (status?.installed !== true) {
          return this.showStartupError(status?.installed === false ? 'serverConnection.uninstalled' : 'serverConnection.startupFailed');
        }
        return this.authenticationService.authenticate().pipe(
          mergeMap(() => forkJoin({
            queueState: this.playbackService.restoreQueueState(),
            library: this.libraryService.initialize(),
            playlist: this.playlistService.initialize(),
          })),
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
    return this.showStartupError('serverConnection.startupFailed');
  }

  private showStartupError(messageKey: string): Observable<never> {
    const startupError = this.translateService.instant(messageKey);
    this.location.replaceState('/server', new URLSearchParams({startupError}).toString());
    return EMPTY;
  }
}
