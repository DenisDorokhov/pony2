import {inject, Injectable} from '@angular/core';
import {HttpBackend, HttpClient} from '@angular/common/http';
import {defer, Observable, of} from 'rxjs';
import {map, mergeMap} from 'rxjs/operators';
import {InstallationStatusDto} from '../../domain/installation.dto';
import {InstallationService} from '../installation.service';
import {TokenStorageService} from '../token-storage.service';
import {NativeConnectivityService} from './native-connectivity.service';
import {NativeSessionService} from './native-session.service';

@Injectable()
export class NativeServerConnectionService {

  private static readonly TIMEOUT = 5000;
  private static readonly ORIGIN_KEY = 'pony2.ServerConnectionService.origin';

  private readonly httpClient = new HttpClient(inject(HttpBackend));
  private readonly installationService = inject(InstallationService);
  private readonly tokenStorageService = inject(TokenStorageService);
  private readonly nativeConnectivityService = inject(NativeConnectivityService);
  private readonly nativeSessionService = inject(NativeSessionService);

  get origin(): string | undefined {
    return localStorage.getItem(NativeServerConnectionService.ORIGIN_KEY) ?? undefined;
  }

  connect(origin: string): Observable<boolean> {
    const previousOrigin = this.origin;
    return this.verifyCandidate(origin).pipe(
      mergeMap(installed => {
        if (previousOrigin === origin) {
          // A retry after a cache miss must reach the server before the next scheduled probe.
          return this.nativeConnectivityService.confirmReachable(origin).pipe(
            map(() => this.installationService.installationStatus?.installed !== installed),
          );
        }
        const clearSession = previousOrigin ? this.nativeSessionService.clear() : of(undefined);
        return clearSession.pipe(map(() => {
          this.tokenStorageService.accessToken = undefined;
          localStorage.clear();
          localStorage.setItem(NativeServerConnectionService.ORIGIN_KEY, origin);
          return true;
        }));
      }),
    );
  }

  private verifyCandidate(origin: string): Observable<boolean> {
    return defer(() => {
      const url = new URL(origin);
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== origin) {
        throw new Error('serverConnection.unreachable');
      }
      return this.httpClient.get<InstallationStatusDto>(origin + '/api/installation/status', {
        timeout: NativeServerConnectionService.TIMEOUT,
      });
    }).pipe(
      map(status => {
        if (typeof status?.installed !== 'boolean') {
          throw new Error('serverConnection.unreachable');
        }
        return status.installed;
      }),
    );
  }
}
