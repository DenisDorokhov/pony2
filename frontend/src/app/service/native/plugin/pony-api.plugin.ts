import {registerPlugin} from '@capacitor/core';

export const ponyApi = registerPlugin<{
  configureSession(credentials: {origin: string; userId: string; accessToken: string}): Promise<void>;
  clearSession(): Promise<void>;
  exportFile(file: {path: string}): Promise<void>;
}>('PonyApi');
