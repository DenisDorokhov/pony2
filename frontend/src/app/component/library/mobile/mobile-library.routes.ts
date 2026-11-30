import {Routes} from '@angular/router';
import {MobileLibraryComponent} from './mobile-library.component';
import {MobileQueueComponent} from './mobile-queue.component';

export const mobileLibraryRoutes: Routes = [
  {
    path: '',
    component: MobileLibraryComponent,
    children: [
      {path: 'playlists', children: []},
      {path: 'history', children: []},
      {path: 'search', children: []},
      {path: 'queue', component: MobileQueueComponent},
    ],
  },
];
