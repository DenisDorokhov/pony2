import {Injectable} from '@angular/core';
import {registerPlugin} from '@capacitor/core';
import {defer, Observable} from 'rxjs';

interface NativePlayback {
  configure(options: {origin: string; userId: string; accessToken: string}): Promise<void>;
  clearSession(): Promise<void>;
}

@Injectable()
export class NativePlaybackBridgeService {

  private readonly playback = registerPlugin<NativePlayback>('PonyPlayback');

  configurePlayback(origin: string, userId: string, accessToken: string): Promise<void> {
    return this.playback.configure({origin, userId, accessToken});
  }

  clearPlaybackSession(): Observable<void> {
    return defer(() => this.playback.clearSession());
  }
}
