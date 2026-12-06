import {inject, Injectable} from '@angular/core';
import {HttpHeaders, HttpRequest} from '@angular/common/http';
import {defer, Observable, of, throwError} from 'rxjs';
import {catchError, map, mergeMap, tap, timeout} from 'rxjs/operators';
import {InstallationStatusDto} from '../../domain/installation.dto';
import {InstallationService} from '../installation.service';
import {TokenStorageService} from '../token-storage.service';
import {NativeSessionService} from './native-session.service';
import {NativeHttpService} from './native-http.service';

@Injectable()
export class ServerConnectionService {

  private static readonly TIMEOUT = 5000;
  private static readonly ORIGIN_KEY = 'pony2.ServerConnectionService.origin';

  private readonly nativeHttpService = inject(NativeHttpService);
  private readonly installationService = inject(InstallationService);
  private readonly tokenStorageService = inject(TokenStorageService);
  private readonly nativeSessionService = inject(NativeSessionService);

  startupError: string | undefined;

  get origin(): string | undefined {
    return localStorage.getItem(ServerConnectionService.ORIGIN_KEY) ?? undefined;
  }

  startupFailed(error: unknown) {
    this.startupError = this.connectionError(error);
  }

  connectionError(error: unknown): string {
    return error instanceof Error && error.message === 'serverConnection.uninstalled'
      ? 'serverConnection.uninstalled' : 'serverConnection.unreachable';
  }

  connect(origin: string): Observable<{restartRequired: boolean}> {
    const previousOrigin = this.origin;
    const changed = previousOrigin !== origin;
    return this.verifyCandidate(origin).pipe(
      mergeMap(() => changed && previousOrigin ? this.nativeSessionService.clear() : of(undefined)),
      tap(() => {
        if (changed) {
          this.tokenStorageService.accessToken = undefined;
          localStorage.clear();
          localStorage.setItem(ServerConnectionService.ORIGIN_KEY, origin);
        }
      }),
      map(() => ({
        restartRequired: changed || this.startupError !== undefined || this.installationService.installationStatus?.installed !== true,
      })),
    );
  }

  private verifyCandidate(origin: string): Observable<void> {
    return defer(() => {
      const url = new URL(origin);
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== origin) {
        throw new Error('serverConnection.unreachable');
      }
      const request = new HttpRequest('GET', origin + '/api/installation/status', {
        headers: new HttpHeaders({'Cache-Control': 'no-cache'}),
        timeout: ServerConnectionService.TIMEOUT,
      });
      return this.nativeHttpService.request<InstallationStatusDto>(request);
    }).pipe(
      timeout(ServerConnectionService.TIMEOUT),
      catchError(() => throwError(() => new Error('serverConnection.unreachable'))),
      map(response => {
        if (response.status !== 200 || typeof response.body?.installed !== 'boolean') {
          throw new Error('serverConnection.unreachable');
        }
        if (!response.body.installed) {
          throw new Error('serverConnection.uninstalled');
        }
      }),
    );
  }
}
