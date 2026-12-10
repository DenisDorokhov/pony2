import {Routes, UrlMatchResult, UrlSegment} from '@angular/router';
import {MobileLibraryComponent} from './mobile-library.component';
import {MobileLibraryRouteData, MobileLibrarySection} from './mobile-navigation.model';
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
    case MobileLibrarySection.ARTIST:
      return {consumed: segments, posParams: {artistId: id}};
    case MobileLibrarySection.ALBUM:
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
      {
        path: MobileLibrarySection.PLAYLISTS,
        children: [],
        data: {sectionOrder: 1} satisfies MobileLibraryRouteData,
      },
      {
        path: `${MobileLibrarySection.PLAYLIST}/:playlistId`,
        component: MobilePlaylistComponent,
        data: {parentSection: MobileLibrarySection.PLAYLISTS} satisfies MobileLibraryRouteData,
      },
      {
        path: MobileLibrarySection.HISTORY,
        children: [],
        data: {sectionOrder: 2} satisfies MobileLibraryRouteData,
      },
      {
        path: MobileLibrarySection.SEARCH,
        children: [],
        data: {mobileTab: MobileLibrarySection.SEARCH} satisfies MobileLibraryRouteData,
      },
      {
        path: MobileLibrarySection.QUEUE,
        component: MobileQueueComponent,
        data: {mobileTab: MobileLibrarySection.QUEUE} satisfies MobileLibraryRouteData,
      },
      {
        path: MobileLibrarySection.SETTINGS,
        data: {mobileTab: MobileLibrarySection.SETTINGS} satisfies MobileLibraryRouteData,
        children: [
          {path: '', component: MobileSettingsComponent, pathMatch: 'full'},
          {path: 'profile', component: MobileProfileComponent},
          mobileSystemRoute,
        ],
      },
      {
        path: `${MobileLibrarySection.ARTIST}/:artistId/discovery`,
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/discovery/mobile-artist-discovery-tasks.component').then(module => module.MobileArtistDiscoveryTasksComponent),
        data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
      },
      {
        path: `${MobileLibrarySection.ARTIST}/:artistId/discovery/:discoveryTaskId`,
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/discovery/mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
        data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
      },
      {
        path: `${MobileLibrarySection.ARTIST}/:artistId/edit`,
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/mobile-artist-edit.component').then(module => module.MobileArtistEditComponent),
        data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
      },
      {
        path: `${MobileLibrarySection.ALBUM}/:albumId/discovery`,
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/discovery/mobile-album-discovery-tasks.component').then(module => module.MobileAlbumDiscoveryTasksComponent),
        data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
      },
      {
        path: `${MobileLibrarySection.ALBUM}/:albumId/discovery/:discoveryTaskId`,
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/discovery/mobile-discovery-task.component').then(module => module.MobileDiscoveryTaskComponent),
        data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
      },
      {
        path: `${MobileLibrarySection.ALBUM}/:albumId/edit`,
        canActivate: [canAccessDiscovery],
        loadComponent: () => import('./admin/mobile-album-edit.component').then(module => module.MobileAlbumEditComponent),
        data: {discoveryScreen: true} satisfies MobileLibraryRouteData,
      },
      {
        matcher: matchArtistOrAlbum,
        component: MobileArtistRouteComponent,
      },
    ],
  },
];
