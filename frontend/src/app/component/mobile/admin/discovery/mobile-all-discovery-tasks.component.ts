import {Component, inject} from '@angular/core';
import {TranslateModule} from '@ngx-translate/core';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';
import {DiscoveryTaskLoader, MobileDiscoveryTasksComponent} from './mobile-discovery-tasks.component';

@Component({
  imports: [MobileBackHeaderComponent, MobileDiscoveryTasksComponent, TranslateModule],
  selector: 'pony-mobile-all-discovery-tasks',
  templateUrl: './mobile-all-discovery-tasks.component.html',
  styleUrl: './mobile-all-discovery-tasks.component.scss',
  host: {class: 'd-flex flex-column'},
})
export class MobileAllDiscoveryTasksComponent {

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);

  protected readonly loadTasks: DiscoveryTaskLoader = (result, type, pageIndex, pageSize) =>
    this.libraryDiscoveryService.getAllDiscoveryTasks(result, type, pageIndex, pageSize);

  protected readonly startDiscoveryJob = () => this.libraryDiscoveryService.startFullDiscoveryJob();
}
