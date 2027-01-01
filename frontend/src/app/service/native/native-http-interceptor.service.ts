import {HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest, HttpResponse} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {defer, EMPTY, Observable, of, throwError} from 'rxjs';
import {catchError, filter, map, mergeMap} from 'rxjs/operators';
import {ponyApi} from './plugin/pony-api.plugin';
import {NativeServerConnectionService} from './native-server-connection.service';
import {TokenStorageService} from '../token-storage.service';

@Injectable({
  providedIn: 'root'
})
export class NativeHttpInterceptor implements HttpInterceptor {

  private readonly nativeServerConnectionService = inject(NativeServerConnectionService);
  private readonly tokenStorageService = inject(TokenStorageService);

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (!request.url.startsWith('/api/')) {
      return next.handle(request.clone({headers: request.headers.delete('Authorization')}));
    }
    const origin = this.nativeServerConnectionService.origin;
    if (!origin) {
      return throwError(() => new HttpErrorResponse({url: request.url, error: 'Select a Pony server first.'}));
    }
    const url = new URL(request.url, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/api/')) {
      return throwError(() => new HttpErrorResponse({url: request.url, error: 'Invalid Pony API URL.'}));
    }
    const accessToken = this.tokenStorageService.accessToken;
    const authorization = request.headers.get('Authorization');
    if (authorization !== null && (!accessToken || authorization !== `Bearer ${accessToken}`)) {
      return EMPTY;
    }
    const isCurrentSession = () => this.nativeServerConnectionService.origin === origin && this.tokenStorageService.accessToken === accessToken;
    let response = next.handle(request.clone({url: url.href}));
    // shouldInterceptRequest cannot read the response to an edit sent by WebView.
    if (authorization && request.method !== 'GET' &&
      (url.pathname === '/api/playlists' || url.pathname.startsWith('/api/playlists/'))) {
      response = response.pipe(mergeMap(event => {
        if (!(event instanceof HttpResponse) || event.status !== 200 || !event.body) {
          return of(event);
        }
        return defer(() => ponyApi.updatePlaylistCache({
          origin, authorization, playlistSongs: event.body,
          deleted: request.method === 'DELETE' && url.pathname.startsWith('/api/playlists/normal/'),
        })).pipe(
          map(() => event),
          catchError(() => of(event)),
        );
      }));
    }
    return response.pipe(
      filter(isCurrentSession),
      catchError(error => isCurrentSession() ? throwError(() => error) : EMPTY),
    );
  }
}
