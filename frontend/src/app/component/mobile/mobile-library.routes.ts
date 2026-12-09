import {Routes, UrlMatchResult, UrlSegment} from '@angular/router';
import {MobileLibraryComponent} from './mobile-library.component';
import {MobileQueueComponent} from './mobile-queue.component';
import {MobileArtistRouteComponent} from './artist/mobile-artist-route.component';
import {MobilePlaylistComponent} from './playlist/mobile-playlist.component';
import {MobileProfileComponent} from './user/mobile-profile.component';
import {MobileSettingsComponent} from './mobile-settings.component';
import {canAccessDiscovery, mobileSystemRoute} from './admin/mobile-system.routes';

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
          mobileSystemRoute,
        ],
      },
      {
        path: 'artist/:artistId/discovery',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/discovery/mobile-artist-discovery-tasks.component').then(module => module.MobileArtistDiscoveryTasksComponent),
        data: {discoveryScreen: true},
      },
      {
        path: 'artist/:artistId/discovery/:discoveryTaskId',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/discovery/mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
        data: {discoveryScreen: true},
      },
      {
        path: 'artist/:artistId/edit',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/mobile-artist-edit.component').then(module => module.MobileArtistEditComponent),
        data: {discoveryScreen: true},
      },
      {
        path: 'album/:albumId/discovery',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/discovery/mobile-album-discovery-tasks.component').then(module => module.MobileAlbumDiscoveryTasksComponent),
        data: {discoveryScreen: true},
      },
      {
        path: 'album/:albumId/discovery/:discoveryTaskId',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/discovery/mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
        data: {discoveryScreen: true},
      },
      {
        path: 'album/:albumId/edit',
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/mobile-album-edit.component').then(module => module.MobileAlbumEditComponent),
        data: {discoveryScreen: true},
      },
      {
        matcher: matchArtistOrAlbum,
        component: MobileArtistRouteComponent,
      },
    ],
  },
];
