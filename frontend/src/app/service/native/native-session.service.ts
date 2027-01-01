import {inject, Injectable} from '@angular/core';
import {defer, NEVER, Observable, of} from 'rxjs';
import {mergeMap, share, tap} from 'rxjs/operators';
import {AuthenticationDto} from '../../domain/user.dto';
import {InstallationStatusDto} from '../../domain/installation.dto';
import {TokenStorageService} from '../token-storage.service';
import {ponyApi, SessionResult} from './plugin/pony-api.plugin';

@Injectable()
export class NativeSessionService {

  private readonly tokenStorageService = inject(TokenStorageService);

  configure(origin: string, authentication: AuthenticationDto, installationStatus: InstallationStatusDto): Observable<void> {
    return this.handleResult(defer(() => ponyApi.configureSession({
      origin, user: authentication.user, accessToken: authentication.accessToken, installationStatus,
    })));
  }

  restore(origin: string): Observable<void> {
    return this.handleResult(defer(() => ponyApi.restoreSession({origin})).pipe(
      tap(session => {
        this.tokenStorageService.accessToken = session.accessToken;
      }),
    ));
  }

  clear(): Observable<void> {
    return this.handleResult(defer(() => ponyApi.clearSession()));
  }

  private handleResult(request: Observable<SessionResult>): Observable<void> {
    return request.pipe(
      mergeMap(({reset}) => {
        if (!reset) {
          return of(undefined);
        }
        this.tokenStorageService.accessToken = undefined;
        this.tokenStorageService.staticToken = undefined;
        localStorage.clear();
        sessionStorage.clear();
        window.location.replace('/server');
        // The current document must not finish startup or navigate while it is being replaced.
        return NEVER;
      }),
      // Native deletion continues even if the initiating HTTP request is cancelled.
      share({resetOnRefCountZero: false}),
    );
  }
}
