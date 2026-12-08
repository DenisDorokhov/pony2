import {registerPlugin} from '@capacitor/core';

export const ponyFiles = registerPlugin<{
  configureSession(credentials: {origin: string; userId: string; accessToken: string}): Promise<void>;
  clearSession(): Promise<void>;
  save(file: {path: string}): Promise<void>;
}>('PonyFiles');
