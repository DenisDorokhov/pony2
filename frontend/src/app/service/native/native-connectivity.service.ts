import {DestroyRef, inject, Injectable, NgZone} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {BehaviorSubject, defer, distinctUntilChanged, map, Observable} from 'rxjs';
import {ConnectivityStatus, observeConnectivity, ponyConnectivity} from './plugin/pony-connectivity.plugin';

@Injectable()
export class NativeConnectivityService {

  private readonly destroyRef = inject(DestroyRef);
  private readonly ngZone = inject(NgZone);
  private readonly statusSubject = new BehaviorSubject<ConnectivityStatus>(ConnectivityStatus.UNKNOWN);

  get status(): ConnectivityStatus {
    return this.statusSubject.value;
  }

  observeStatus(): Observable<ConnectivityStatus> {
    return this.statusSubject.pipe(distinctUntilChanged());
  }

  start(origin: string | undefined, plugin = ponyConnectivity): void {
    observeConnectivity(plugin, origin).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: status => this.ngZone.run(() => this.statusSubject.next(status)),
      error: error => console.warn('Could not monitor the Pony server connection.', error),
    });
  }

  confirmReachable(origin: string): Observable<void> {
    return defer(() => ponyConnectivity.configure({origin, verified: true})).pipe(map(() => undefined));
  }
}
