import type {DiscoveryTaskSummaryDto, ScanJobDto} from '../../domain/library.dto';
import type {Album, Artist, Song} from '../../domain/library.model';

export enum MobileLibrarySection {
  ARTISTS = '',
  PLAYLISTS = 'playlists',
  HISTORY = 'history',
  SEARCH = 'search',
  QUEUE = 'queue',
  SETTINGS = 'settings',
  ARTIST = 'artist',
  ALBUM = 'album',
  PLAYLIST = 'playlist',
}

export enum MobileSystemSection {
  SCANNING = 'scanning',
  DISCOVERY = 'discovery',
  LOG = 'log',
  USERS = 'users',
  SETTINGS = 'settings',
}

export interface MobileLibraryRouteData {
  mobileTab?: MobileLibrarySection;
  parentSection?: MobileLibrarySection;
  discoveryScreen?: boolean;
}

export interface MobileNavigationState {
  navigationId?: number;
  mobileHistoryPosition?: number;
  mobileTabNavigation?: boolean;
  playSong?: boolean;
  mobileTransitionBack?: boolean;
  mobileOverlayNavigation?: boolean;
  mobileOverlayDepth?: number;
  returnToSettings?: boolean;
  returnToUsers?: boolean;
  userListOffset?: number;
  taskListOffset?: number;
}

export function readMobileNavigationState(value: unknown): MobileNavigationState {
  if (typeof value !== 'object' || value === null) {
    return {};
  }
  const state = value as MobileNavigationState;
  return {
    navigationId: readInteger(state.navigationId),
    mobileHistoryPosition: readInteger(state.mobileHistoryPosition),
    mobileTabNavigation: state.mobileTabNavigation === true,
    playSong: state.playSong === true,
    mobileTransitionBack: state.mobileTransitionBack === true,
    mobileOverlayNavigation: state.mobileOverlayNavigation === true,
    mobileOverlayDepth: readInteger(state.mobileOverlayDepth),
    returnToSettings: state.returnToSettings === true,
    returnToUsers: state.returnToUsers === true,
    userListOffset: readOffset(state.userListOffset),
    taskListOffset: readOffset(state.taskListOffset),
  };
}

function readInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function readOffset(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export type MobileScreenInitialData = Album | Artist | Song | ScanJobDto | DiscoveryTaskSummaryDto;

export interface MobileNavigationExtras {
  initialData?: MobileScreenInitialData;
  state?: MobileNavigationState;
  replaceUrl?: boolean;
}

export enum MobilePanelId {
  ABOUT = 'about',
  ACTION_ARTWORK = 'action-artwork',
  ALBUM_ACTIONS = 'album-actions',
  ALBUM_ARTWORK = 'album-artwork',
  ALBUM_PLAYLIST = 'album-playlist',
  ALBUM_SONG_ACTIONS = 'album-song-actions',
  ALBUM_SONG_PLAYLIST = 'album-song-playlist',
  API_KEY = 'api-key',
  ARTIST_ACTIONS = 'artist-actions',
  ARTIST_ARTWORK = 'artist-artwork',
  ARTIST_FILTER_PICKER = 'artist-filter-picker',
  ARTIST_FILTERS = 'artist-filters',
  ARTIST_SORT = 'artist-sort',
  CREATE_PLAYLIST = 'create-playlist',
  DISCOVERY_TASK_JSON = 'discovery-task-json',
  EDIT_PLAYLIST = 'edit-playlist',
  LIST_SONG_ACTIONS = 'list-song-actions',
  LIST_SONG_PLAYLIST = 'list-song-playlist',
  LOG_DETAILS = 'log-details',
  PLAYER = 'player',
  PLAYER_MODES = 'player-modes',
  PLAYER_PLAYLIST = 'player-playlist',
  PLAYER_SONG_ACTIONS = 'player-song-actions',
  PLAYLIST_ACTIONS = 'playlist-actions',
  PLAYLIST_GENRES = 'playlist-genres',
  QUEUE_MODES = 'queue-modes',
  QUEUE_SONG_ACTIONS = 'queue-song-actions',
  QUEUE_SONG_PLAYLIST = 'queue-song-playlist',
  SEARCH_ACTIONS = 'search-actions',
  SEARCH_PLAYLIST = 'search-playlist',
  TOP_TRACK_ACTIONS = 'top-track-actions',
  TOP_TRACK_PLAYLIST = 'top-track-playlist',
  TOP_TRACKS = 'top-tracks',
}

export enum DiscoveryTaskJsonField {
  RESULT = 'result',
  RAW_REQUESTS = 'raw-requests',
  RAW_RESPONSES = 'raw-responses',
}
