import {Component} from '@angular/core';
import {Observable} from 'rxjs';
import {DiscoveryStatusDto, DiscoveryTaskPageDto} from '../../../domain/library.dto';
import {AbstractMobileDiscoveryTasksComponent, MOBILE_DISCOVERY_TASKS_IMPORTS} from './mobile-abstract-discovery-tasks.component';

@Component({
  imports: MOBILE_DISCOVERY_TASKS_IMPORTS,
  selector: 'pony-mobile-all-discovery-tasks',
  templateUrl: './mobile-discovery-tasks.component.html',
  styleUrls: ['./mobile-discovery-tasks.component.scss']
})
export class MobileAllDiscoveryTasksComponent extends AbstractMobileDiscoveryTasksComponent {

  override readonly showAllTasks = false;

  protected override get hasDiscoveryTarget(): boolean {
    return true;
  }

  protected override loadTasks(pageIndex: number, pageSize: number): Observable<DiscoveryTaskPageDto> {
    return this.libraryDiscoveryService.getAllDiscoveryTasks(this.taskResult, this.taskType, pageIndex, pageSize);
  }

  protected override startDiscoveryJob(): Observable<DiscoveryStatusDto> {
    return this.libraryDiscoveryService.startFullDiscoveryJob();
  }
}
