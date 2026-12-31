import {Injectable} from '@angular/core';
import {defer, forkJoin, Observable, of} from 'rxjs';
import {catchError, map, timeout} from 'rxjs/operators';
import {ponyApi} from './plugin/pony-api.plugin';
import {ponyPlayback} from './plugin/pony-playback.plugin';

@Injectable()
export class NativeSessionService {

  configure(origin: string | undefined, userId: string, accessToken: string | undefined): Observable<void> {
    if (!origin || !accessToken) {
      return of(undefined);
    }

    const credentials = {origin, userId, accessToken};
    return forkJoin({
      api: defer(() => ponyApi.configureSession(credentials)),
      playback: defer(() => ponyPlayback.configureSession(credentials)).pipe(
        timeout(5000),
        catchError(error => {
          console.warn('Could not configure Android playback.', error);
          return of(undefined);
        }),
      ),
    }).pipe(map(() => undefined));
  }

  clear(): Observable<void> {
    return forkJoin({
      api: defer(() => ponyApi.clearSession()),
      playback: defer(() => ponyPlayback.clearSession()),
    }).pipe(map(() => undefined));
  }
}
