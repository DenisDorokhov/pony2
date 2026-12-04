import {Routes, UrlMatchResult, UrlSegment} from '@angular/router';
import {MobileLibraryComponent} from './mobile-library.component';
import {MobileQueueComponent} from './mobile-queue.component';
import {MobileArtistRouteComponent} from './mobile-artist-route.component';
import {MobilePlaylistComponent} from './mobile-playlist.component';
import {MobileProfileComponent} from './mobile-profile.component';
import {MobileSettingsComponent} from './mobile-settings.component';
import {canAccessDiscovery, mobileSystemRoute} from './mobile-system.routes';
import {androidPlaybackTestRoutes} from '../../../utils/android-prototype.utils';

function matchArtistOrAlbum(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length !== 2) {
    return null;
  }
  const [section, id] = segments;
  switch (section.path) {
    case 'artist':
      return {consumed: segments, posParams: {artistId: id}};
    case 'album':
      return {consumed: segments, posParams: {albumId: id}};
    default:
      return null;
  }
}

export const mobileLibraryRoutes: Routes = [
  {
    path: '',
    component: MobileLibraryComponent,
    children: [
      {path: 'playlists', children: []},
      {path: 'playlist/:playlistId', component: MobilePlaylistComponent},
      {path: 'history', children: []},
      {path: 'search', children: []},
      {path: 'queue', component: MobileQueueComponent},
      {
        path: 'settings',
        children: [
          {path: '', component: MobileSettingsComponent, pathMatch: 'full'},
          {path: 'profile', component: MobileProfileComponent},
          ...androidPlaybackTestRoutes,
          mobileSystemRoute,
        ],
      },
      {
        path: 'artist/:artistId/discovery',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./mobile-artist-discovery-tasks.component').then(module => module.MobileArtistDiscoveryTasksComponent),
        data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryTasks.artistHeader'}},
      },
      {
        path: 'artist/:artistId/discovery/:discoveryTaskId',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
        data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryTask.header'}},
      },
      {
        path: 'artist/:artistId/edit',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./mobile-artist-edit.component').then(module => module.MobileArtistEditComponent),
        data: {discoveryScreen: true, settingsBack: {up: 1, label: 'mobile.editArtist'}},
      },
      {
        path: 'album/:albumId/discovery',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./mobile-album-discovery-tasks.component').then(module => module.MobileAlbumDiscoveryTasksComponent),
        data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryTasks.albumHeader'}},
      },
      {
        path: 'album/:albumId/discovery/:discoveryTaskId',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
        data: {discoveryScreen: true, settingsBack: {up: 1, label: 'discoveryTask.header'}},
      },
      {
        path: 'album/:albumId/edit',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./mobile-album-edit.component').then(module => module.MobileAlbumEditComponent),
        data: {discoveryScreen: true, settingsBack: {up: 1, label: 'mobile.editAlbum'}},
      },
      {
        matcher: matchArtistOrAlbum,
        component: MobileArtistRouteComponent,
      },
    ],
  },
];
