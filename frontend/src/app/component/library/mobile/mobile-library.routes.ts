import {Routes} from '@angular/router';
import {MobileLibraryComponent} from './mobile-library.component';

export const mobileLibraryRoutes: Routes = [
  {path: '', pathMatch: 'full', component: MobileLibraryComponent},
];
