import type {Routes} from '@angular/router';
import {Capacitor} from '@capacitor/core';

declare const PONY_ANDROID_SERVER: string | undefined;

export const isAndroidPrototype = Capacitor.getPlatform() === 'android';

// For a USB test, adb reverse maps the phone's port to the development server.
export const androidPrototypeServer = typeof PONY_ANDROID_SERVER === 'string'
  ? PONY_ANDROID_SERVER
  : 'http://127.0.0.1:8080';

export const androidPlaybackTestLink = isAndroidPrototype
  ? {path: 'android-playback', label: 'Android playback test'}
  : undefined;

export const androidPlaybackTestRoutes: Routes = [
  {
    path: 'android-playback',
    canMatch: [() => isAndroidPrototype],
    loadComponent: () => import('../component/library/mobile/android-playback-prototype.component')
      .then(module => module.AndroidPlaybackPrototypeComponent),
  },
];
