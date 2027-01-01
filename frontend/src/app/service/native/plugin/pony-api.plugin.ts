import {registerPlugin} from '@capacitor/core';
import {InstallationStatusDto} from '../../../domain/installation.dto';
import {PlaylistSongsDto} from '../../../domain/library.dto';
import {UserDto} from '../../../domain/user.dto';

export interface SessionResult {
  accessToken?: string;
  reset?: boolean;
}

export const ponyApi = registerPlugin<{
  configureSession(options: {origin: string; user: UserDto; accessToken: string; installationStatus: InstallationStatusDto}): Promise<SessionResult>;
  restoreSession(options: {origin: string}): Promise<SessionResult>;
  clearSession(): Promise<SessionResult>;
  updatePlaylistCache(options: {origin: string; authorization: string; playlistSongs: PlaylistSongsDto; deleted: boolean}): Promise<void>;
  exportFile(file: {path: string}): Promise<void>;
}>('PonyApi');
