import {Injectable} from '@angular/core';
import {registerPlugin} from '@capacitor/core';
import {defer, forkJoin, Observable, of} from 'rxjs';
import {catchError, map, mergeMap, timeout} from 'rxjs/operators';
import {ponyFiles} from './plugin/pony-files.plugin';

@Injectable()
export class NativeSessionService {

  private readonly ponyPlayback = registerPlugin<{
    configure(credentials: {origin: string; userId: string; accessToken: string}): Promise<void>;
    clearSession(): Promise<void>;
  }>('PonyPlayback');

  configure(origin: string | undefined, userId: string, accessToken: string | undefined): Observable<void> {
    if (!origin || !accessToken) {
      return of(undefined);
    }

    const credentials = {origin, userId, accessToken};
    return forkJoin({
      files: defer(() => ponyFiles.configureSession(credentials)),
      playback: defer(() => this.ponyPlayback.configure(credentials)).pipe(
        timeout(5000),
        catchError(error => {
          console.warn('Could not configure Android playback.', error);
          return of(undefined);
        }),
      ),
    }).pipe(map(() => undefined));
  }

  clear(): Observable<void> {
    return defer(() => ponyFiles.clearSession()).pipe(
      mergeMap(() => this.ponyPlayback.clearSession()),
    );
  }
}
