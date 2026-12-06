import {inject, Injectable} from '@angular/core';
import {HttpBackend, HttpClient} from '@angular/common/http';
import {defer, Observable, of, throwError} from 'rxjs';
import {catchError, map, mergeMap, tap} from 'rxjs/operators';
import {InstallationStatusDto} from '../../domain/installation.dto';
import {InstallationService} from '../installation.service';
import {TokenStorageService} from '../token-storage.service';
import {NativeSessionService} from './native-session.service';

@Injectable()
export class ServerConnectionService {

  private static readonly TIMEOUT = 5000;
  private static readonly ORIGIN_KEY = 'pony2.ServerConnectionService.origin';

  private readonly httpClient = new HttpClient(inject(HttpBackend));
  private readonly installationService = inject(InstallationService);
  private readonly tokenStorageService = inject(TokenStorageService);
  private readonly nativeSessionService = inject(NativeSessionService);

  get origin(): string | undefined {
    return localStorage.getItem(ServerConnectionService.ORIGIN_KEY) ?? undefined;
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
        restartRequired: changed || this.installationService.installationStatus?.installed !== true,
      })),
    );
  }

  private verifyCandidate(origin: string): Observable<void> {
    return defer(() => {
      const url = new URL(origin);
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== origin) {
        throw new Error('serverConnection.unreachable');
      }
      return this.httpClient.get<InstallationStatusDto>(origin + '/api/installation/status', {
        timeout: ServerConnectionService.TIMEOUT,
      });
    }).pipe(
      catchError(() => throwError(() => new Error('serverConnection.unreachable'))),
      map(status => {
        if (typeof status?.installed !== 'boolean') {
          throw new Error('serverConnection.unreachable');
        }
        if (!status.installed) {
          throw new Error('serverConnection.uninstalled');
        }
      }),
    );
  }
}
