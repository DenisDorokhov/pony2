import {Routes, UrlMatchResult, UrlSegment} from '@angular/router';
import {MobileLibraryComponent} from './mobile-library.component';
import {MobileQueueComponent} from './mobile-queue.component';
import {MobileArtistRouteComponent} from './mobile-artist-route.component';
import {MobilePlaylistComponent} from './mobile-playlist.component';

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
        matcher: matchArtistOrAlbum,
        component: MobileArtistRouteComponent,
      },
    ],
  },
];
