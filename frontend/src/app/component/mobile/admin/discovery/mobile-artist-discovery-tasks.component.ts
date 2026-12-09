import {Component, inject} from '@angular/core';
import {ActivatedRoute, Router} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {tap} from 'rxjs';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';
import {DiscoveryTaskLoader, MobileDiscoveryTasksComponent} from './mobile-discovery-tasks.component';

@Component({
  imports: [MobileBackHeaderComponent, MobileDiscoveryTasksComponent, TranslateModule],
  selector: 'pony-mobile-artist-discovery-tasks',
  templateUrl: './mobile-artist-discovery-tasks.component.html',
  styleUrl: './mobile-artist-discovery-tasks.component.scss',
  host: {class: 'd-flex flex-column'},
})
export class MobileArtistDiscoveryTasksComponent {

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly router = inject(Router);

  protected readonly artistId = inject(ActivatedRoute).snapshot.paramMap.get('artistId')!;

  protected readonly loadTasks: DiscoveryTaskLoader = (result, type, pageIndex, pageSize) =>
    this.libraryDiscoveryService.getArtistDiscoveryTasks(this.artistId, result, type, pageIndex, pageSize);

  protected readonly startDiscoveryJob = () =>
    this.libraryDiscoveryService.startArtistDiscoveryJob(this.artistId).pipe(
      tap(() => this.router.navigate(['/library/m/settings/discovery'])),
    );
}
