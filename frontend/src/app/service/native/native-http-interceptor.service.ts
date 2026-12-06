import {HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {defer, EMPTY, Observable, throwError} from 'rxjs';
import {catchError, filter} from 'rxjs/operators';
import {NativeHttpService} from './native-http.service';
import {ServerConnectionService} from './server-connection.service';
import {TokenStorageService} from '../token-storage.service';

@Injectable({
  providedIn: 'root'
})
export class NativeHttpInterceptor implements HttpInterceptor {

  private readonly nativeHttpService = inject(NativeHttpService);
  private readonly serverConnectionService = inject(ServerConnectionService);
  private readonly tokenStorageService = inject(TokenStorageService);

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (!request.url.startsWith('/api/')) {
      return next.handle(request.clone({headers: request.headers.delete('Authorization')}));
    }
    const origin = this.serverConnectionService.origin;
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
    const isCurrentSession = () => this.serverConnectionService.origin === origin && this.tokenStorageService.accessToken === accessToken;
    return defer(() => this.nativeHttpService.request(request.clone({url: url.href}))).pipe(
      filter(isCurrentSession),
      catchError(error => isCurrentSession() ? throwError(() => error) : EMPTY),
    );
  }
}
