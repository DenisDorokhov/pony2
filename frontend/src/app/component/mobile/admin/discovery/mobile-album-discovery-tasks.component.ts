import {Component, inject} from '@angular/core';
import {ActivatedRoute, Router} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {tap} from 'rxjs';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';
import {DiscoveryTaskLoader, MobileDiscoveryTasksComponent} from './mobile-discovery-tasks.component';

@Component({
  imports: [MobileBackHeaderComponent, MobileDiscoveryTasksComponent, TranslateModule],
  selector: 'pony-mobile-album-discovery-tasks',
  templateUrl: './mobile-album-discovery-tasks.component.html',
  styleUrl: './mobile-album-discovery-tasks.component.scss',
  host: {class: 'd-flex flex-column'},
})
export class MobileAlbumDiscoveryTasksComponent {

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly router = inject(Router);

  protected readonly albumId = inject(ActivatedRoute).snapshot.paramMap.get('albumId')!;

  protected readonly loadTasks: DiscoveryTaskLoader = (result, type, pageIndex, pageSize) =>
    this.libraryDiscoveryService.getAlbumDiscoveryTasks(this.albumId, result, type, pageIndex, pageSize);

  protected readonly startDiscoveryJob = () =>
    this.libraryDiscoveryService.startAlbumDiscoveryJob(this.albumId).pipe(
      tap(() => this.router.navigate(['/library/m/settings/discovery'])),
    );
}
