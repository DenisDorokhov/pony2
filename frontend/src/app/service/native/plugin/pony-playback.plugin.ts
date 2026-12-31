import {PluginListenerHandle, registerPlugin} from '@capacitor/core';
import type {SongDetailsDto} from '../../../domain/library.dto';
import type {Song} from '../../../domain/library.model';
import type {PlaybackState} from '../../audio-player.service';
import type {PlaybackMode} from '../../playback.service';

export interface NativePlaybackState {
  queue?: {occurrenceId: string; details: Omit<SongDetailsDto, 'genre'>}[];
  acceptedQueue?: {id: string; occurrenceIds: string[]};
  currentIndex: number;
  mode: PlaybackMode;
  state: PlaybackState;
  positionMs: number;
  durationMs: number;
}

// Leave out derived display values, discovery data and image URLs when crossing the Android bridge.
export function playbackSong(song: Song) {
  return {
    song: {
      id: song.id, creationDate: song.creationDate, updateDate: song.updateDate,
      path: song.path, mimeType: song.mimeType, fileExtension: song.fileExtension, size: song.size,
      duration: song.duration, bitRate: song.bitRate, bitRateVariable: song.bitRateVariable,
      discNumber: song.discNumber, trackNumber: song.trackNumber, name: song.name, artistName: song.artistName,
      genreName: song.genreName, genreId: song.genreId, albumId: song.album.id,
    },
    albumDetails: {
      album: {
        id: song.album.id, creationDate: song.album.creationDate, updateDate: song.album.updateDate,
        name: song.album.name, year: song.album.year, artworkId: song.album.artworkId, artistId: song.album.artist.id,
      },
      artist: {
        id: song.album.artist.id, name: song.album.artist.name, creationDate: song.album.artist.creationDate,
        updateDate: song.album.artist.updateDate, artworkId: song.album.artist.artworkId,
        genres: song.album.artist.genres.map(({id, name, creationDate, updateDate, artworkId}) =>
          ({id, name, creationDate, updateDate, artworkId})),
      },
    },
  };
}

type PlaybackSongs = ReturnType<typeof playbackSong>[];

export type NativePlaybackCommand =
  | {action: 'switchQueue'; songs: PlaybackSongs; index: number; play: boolean; transfer?: {id: string; offset: number; total: number}}
  | {action: 'switchListQueueTail'; songs: PlaybackSongs; startIndex: number}
  | {action: 'createListQueue' | 'addListToQueue' | 'playListNext'; songs: PlaybackSongs}
  | {action: 'moveInQueue'; occurrenceId: string; targetOccurrenceId: string}
  | {action: 'removeFromQueue' | 'play'; occurrenceId: string}
  | {action: 'setMode'; mode: PlaybackMode}
  | {action: 'seek'; progress: number}
  | {action: 'playOrPause' | 'rewindToBeginningOrSwitchToPreviousSong' | 'switchToNextSong'};

export const ponyPlayback = registerPlugin<{
  configureSession(credentials: {origin: string; userId: string; accessToken: string}): Promise<void>;
  clearSession(): Promise<void>;
  attach(): Promise<void>;
  command(options: {commands: NativePlaybackCommand[]}): Promise<void>;
  addListener(event: 'playbackState', listener: (state: NativePlaybackState) => void): Promise<PluginListenerHandle>;
  addListener(event: 'openPlayback', listener: () => void): Promise<PluginListenerHandle>;
}>('PonyPlayback');
