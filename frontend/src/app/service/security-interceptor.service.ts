import {HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest} from '@angular/common/http';
import {inject, Injectable} from '@angular/core';
import {Observable, throwError} from 'rxjs';
import {TokenStorageService} from './token-storage.service';
import {catchError} from 'rxjs/operators';
import {NotificationService} from './notification.service';
import {TranslateService} from '@ngx-translate/core';
import {ErrorDto} from '../domain/common.dto';
import {androidPrototypeServer, isAndroidPrototype} from '../utils/android-prototype.utils';

@Injectable({
  providedIn: 'root'
})
export class SecurityInterceptor implements HttpInterceptor {

  private readonly tokenStorage = inject(TokenStorageService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);

  intercept(request: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    let ponyRequest = request;
    if (isAndroidPrototype) {
      if (!request.url.startsWith('/api/')) {
        return next.handle(request);
      }
      ponyRequest = request.clone({url: new URL(request.url, androidPrototypeServer).href});
    }
    if (this.tokenStorage.accessToken) {
      ponyRequest = ponyRequest.clone({
        setHeaders: {
          'Authorization': `Bearer ${this.tokenStorage.accessToken}`
        }
      });
    }
    return next.handle(ponyRequest).pipe(
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401 &&
          !error.url?.endsWith('/api/authentication') &&
          !error.url?.endsWith('/api/user')
        ) {
          this.notificationService.error(
            this.translateService.instant('notification.authenticationErrorTitle'),
            this.translateService.instant('notification.authenticationErrorText')
          );
        }
        // Filter out generic server / proxy level access denied errors.
        if (error.status === 403 && error.error?.code === ErrorDto.Code.ACCESS_DENIED) {
          this.notificationService.error(
            this.translateService.instant('notification.authorizationErrorTitle'),
            this.translateService.instant('notification.authorizationErrorText')
          );
        }
        return throwError(() => error);
      })
    );
  }
}
