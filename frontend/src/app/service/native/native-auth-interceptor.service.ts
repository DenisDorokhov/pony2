import {HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {Observable, of, throwError} from 'rxjs';
import {catchError, map, mergeMap, timeout} from 'rxjs/operators';
import {AuthenticationDto, UserDto} from '../../domain/user.dto';
import {TokenStorageService} from '../token-storage.service';
import {NativeSessionService} from './native-session.service';
import {NativeServerConnectionService} from './native-server-connection.service';

@Injectable()
export class NativeAuthInterceptor implements HttpInterceptor {

  private readonly nativeSessionService = inject(NativeSessionService);
  private readonly tokenStorageService = inject(TokenStorageService);
  private readonly nativeServerConnectionService = inject(NativeServerConnectionService);

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (request.url === '/api/authentication' && request.method === 'DELETE') {
      return this.clearSession().pipe(mergeMap(() => next.handle(request)));
    }
    if (request.url === '/api/authentication' && request.method === 'POST') {
      const origin = this.nativeServerConnectionService.origin;
      return next.handle(request).pipe(mergeMap(event => this.signIn(event, origin)));
    }
    if (request.url === '/api/user' && request.method === 'GET') {
      const origin = this.nativeServerConnectionService.origin;
      const accessToken = this.tokenStorageService.accessToken;
      return next.handle(request).pipe(
        catchError(error => {
          if (error.status !== 401) {
            return throwError(() => error);
          }
          this.tokenStorageService.accessToken = undefined;
          return this.clearSession().pipe(mergeMap(() => throwError(() => error)));
        }),
        mergeMap(event => {
          if (event instanceof HttpResponse && event.body) {
            const user = event.body as UserDto;
            return this.nativeSessionService.configure(origin, user.id, accessToken).pipe(map(() => event));
          }
          return of(event);
        }),
      );
    }
    return next.handle(request);
  }

  private signIn(event: HttpEvent<unknown>, origin: string | undefined): Observable<HttpEvent<unknown>> {
    if (event instanceof HttpResponse && event.body) {
      const authentication = event.body as AuthenticationDto;
      return this.nativeSessionService.configure(origin, authentication.user.id, authentication.accessToken).pipe(
        map(() => event.clone({body: {...authentication, staticToken: ''}})),
      );
    }
    return of(event);
  }

  private clearSession(): Observable<void> {
    return this.nativeSessionService.clear().pipe(
      timeout(5000),
      catchError(() => of(undefined)),
    );
  }
}
