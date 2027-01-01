import {HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {EMPTY, Observable, of, throwError} from 'rxjs';
import {catchError, finalize, map, mergeMap, share, tap} from 'rxjs/operators';
import {AuthenticationDto} from '../../domain/user.dto';
import {AuthenticationService} from '../authentication.service';
import {InstallationService} from '../installation.service';
import {TokenStorageService} from '../token-storage.service';
import {NativeConnectivityService} from './native-connectivity.service';
import {NativeSessionService} from './native-session.service';
import {NativeServerConnectionService} from './native-server-connection.service';
import {ConnectivityStatus} from './plugin/pony-connectivity.plugin';

@Injectable()
export class NativeAuthInterceptor implements HttpInterceptor {

  private readonly authenticationService = inject(AuthenticationService);
  private readonly installationService = inject(InstallationService);
  private readonly nativeConnectivityService = inject(NativeConnectivityService);
  private readonly nativeSessionService = inject(NativeSessionService);
  private readonly tokenStorageService = inject(TokenStorageService);
  private readonly nativeServerConnectionService = inject(NativeServerConnectionService);
  private signingOut = false;
  private sessionInvalidation?: Observable<void>;

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (request.url === '/api/authentication' && request.method === 'DELETE') {
      return this.signOut(request, next);
    }
    if (request.url === '/api/authentication' && request.method === 'POST') {
      const origin = this.nativeServerConnectionService.origin;
      return next.handle(request).pipe(mergeMap(event => this.signIn(event, origin)));
    }
    if (!request.url.startsWith('/api/') || !this.tokenStorageService.accessToken) {
      return next.handle(request);
    }
    return next.handle(request).pipe(
      catchError(error => error.status === 401 ? this.handleUnauthorized(error) : throwError(() => error)),
    );
  }

  private signOut(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (this.signingOut || this.sessionInvalidation) {
      return EMPTY;
    }
    this.signingOut = true;
    return this.nativeSessionService.clear().pipe(
      mergeMap(() => {
        if (this.nativeConnectivityService.status === ConnectivityStatus.OFFLINE) {
          return of(new HttpResponse({body: this.authenticationService.currentUser}));
        }
        return next.handle(request.clone({timeout: 5000}));
      }),
      finalize(() => this.signingOut = false),
    );
  }

  private signIn(event: HttpEvent<unknown>, origin: string | undefined): Observable<HttpEvent<unknown>> {
    if (event instanceof HttpResponse && event.body) {
      const authentication = event.body as AuthenticationDto;
      if (!origin || !this.installationService.installationStatus?.installed) {
        return throwError(() => new Error('Missing installed Pony server.'));
      }
      return this.nativeSessionService.configure(origin, authentication, this.installationService.installationStatus).pipe(
        map(() => event.clone({body: {...authentication, staticToken: ''}})),
      );
    }
    return of(event);
  }

  private handleUnauthorized(error: unknown): Observable<never> {
    // Closing the native session can cancel a pending GET with a 401 during the reset.
    if (this.signingOut) {
      return EMPTY;
    }
    this.sessionInvalidation ??= this.nativeSessionService.clear().pipe(
      tap({
        next: () => this.authenticationService.clearSession(),
        error: () => this.authenticationService.clearSession(),
      }),
      finalize(() => this.sessionInvalidation = undefined),
      share({resetOnRefCountZero: false}),
    );
    return this.sessionInvalidation.pipe(mergeMap(() => throwError(() => error)));
  }
}
