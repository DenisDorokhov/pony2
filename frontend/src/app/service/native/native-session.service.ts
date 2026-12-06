import {inject, Injectable} from '@angular/core';
import {defer, forkJoin, Observable, of} from 'rxjs';
import {catchError, map, mergeMap, timeout} from 'rxjs/operators';
import {NativePlaybackBridgeService} from './native-playback-bridge.service';
import {ponyFiles} from './pony-files.plugin';

@Injectable()
export class NativeSessionService {

  private readonly nativePlaybackBridgeService = inject(NativePlaybackBridgeService);

  configure(origin: string | undefined, userId: string, accessToken: string | undefined): Observable<void> {
    if (!origin || !accessToken) {
      return of(undefined);
    }

    return forkJoin({
      files: defer(() => ponyFiles.configureSession({origin, userId, accessToken})),
      playback: defer(() => this.nativePlaybackBridgeService.configurePlayback(origin, userId, accessToken)).pipe(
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
      mergeMap(() => this.nativePlaybackBridgeService.clearPlaybackSession()),
    );
  }
}
