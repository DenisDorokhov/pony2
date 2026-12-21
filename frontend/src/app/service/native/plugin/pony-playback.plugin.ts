import {PluginListenerHandle, registerPlugin} from '@capacitor/core';
import type {SongDetailsDto} from '../../../domain/library.dto';
import type {Song} from '../../../domain/library.model';
import type {PlaybackState} from '../../audio-player.service';
import type {PlaybackMode} from '../../playback.service';

export interface NativePlaybackState {
  queue?: {occurrenceId: string; details: Omit<SongDetailsDto, 'genre'>}[];
  currentIndex: number;
  mode: PlaybackMode;
  state: PlaybackState;
  positionMs: number;
  durationMs: number;
}

export function playbackSong({album: {artist, ...album}, ...song}: Song) {
  return {
    song: {...song, albumId: album.id},
    albumDetails: {
      album: {...album, artistId: artist.id},
      artist: {
        id: artist.id, name: artist.name, creationDate: artist.creationDate, updateDate: artist.updateDate,
        artworkId: artist.artworkId, genres: artist.genres,
      },
    },
  };
}

type PlaybackSongs = ReturnType<typeof playbackSong>[];

export type NativePlaybackCommand =
  | {action: 'switchQueue'; songs: PlaybackSongs; index: number; play: boolean}
  | {action: 'switchListQueueTail'; songs: PlaybackSongs; startIndex: number}
  | {action: 'createListQueue' | 'addListToQueue' | 'playListNext'; songs: PlaybackSongs}
  | {action: 'moveInQueue'; occurrenceId: string; targetOccurrenceId: string}
  | {action: 'removeFromQueue' | 'play'; occurrenceId: string}
  | {action: 'setMode'; mode: PlaybackMode}
  | {action: 'seek'; progress: number}
  | {action: 'playOrPause' | 'rewindToBeginningOrSwitchToPreviousSong' | 'switchToNextSong'};

export const ponyPlayback = registerPlugin<{
  configure(credentials: {origin: string; userId: string; accessToken: string}): Promise<void>;
  clearSession(): Promise<void>;
  attach(): Promise<void>;
  command(options: {commands: NativePlaybackCommand[]}): Promise<void>;
  addListener(event: 'playbackState', listener: (state: NativePlaybackState) => void): Promise<PluginListenerHandle>;
  addListener(event: 'openPlayback', listener: () => void): Promise<PluginListenerHandle>;
}>('PonyPlayback');
