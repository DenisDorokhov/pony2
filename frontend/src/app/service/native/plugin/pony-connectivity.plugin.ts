import {PluginListenerHandle, registerPlugin} from '@capacitor/core';
import {BehaviorSubject, defer, finalize, from, map, Observable, switchMap, tap} from 'rxjs';

export enum ConnectivityStatus {
  UNKNOWN = 'UNKNOWN',
  ONLINE = 'ONLINE',
  OFFLINE = 'OFFLINE',
}

export interface ConnectivitySnapshot {
  status: ConnectivityStatus;
  revision: number;
}

export interface PonyConnectivityPlugin {
  configure(options: {origin: string | null; verified?: boolean}): Promise<ConnectivitySnapshot>;
  addListener(event: 'statusChanged', listener: (snapshot: ConnectivitySnapshot) => void): Promise<PluginListenerHandle>;
}

export const ponyConnectivity = registerPlugin<PonyConnectivityPlugin>('PonyConnectivity');

export function observeConnectivity(plugin: PonyConnectivityPlugin, origin: string | undefined): Observable<ConnectivityStatus> {
  return defer(() => {
    const latest = new BehaviorSubject<ConnectivitySnapshot>({status: ConnectivityStatus.UNKNOWN, revision: -1});
    const update = (snapshot: ConnectivitySnapshot) => {
      if (snapshot.revision > latest.value.revision) {
        latest.next(snapshot);
      }
    };
    const registration = from(plugin.addListener('statusChanged', update));
    return registration.pipe(
      switchMap(() => plugin.configure({origin: origin ?? null})),
      tap(update),
      // Wait for configure before publishing any events from a reloaded WebView.
      switchMap(() => latest),
      map(snapshot => snapshot.status),
      // Reuse the pending registration even if the subscriber left before it resolved.
      finalize(() => registration.pipe(switchMap(listener => listener.remove())).subscribe({
        error: error => console.warn('Could not remove the connectivity listener.', error),
      })),
    );
  });
}
