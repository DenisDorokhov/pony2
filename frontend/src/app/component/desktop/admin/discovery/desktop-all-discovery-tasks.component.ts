import {Component} from '@angular/core';
import {Observable} from 'rxjs';
import {DiscoveryStatusDto, DiscoveryTaskPageDto} from '../../../../domain/library.dto';
import {DesktopAbstractDiscoveryTasksComponent, DESKTOP_DISCOVERY_TASKS_IMPORTS} from './desktop-abstract-discovery-tasks.component';

@Component({
  imports: DESKTOP_DISCOVERY_TASKS_IMPORTS,
  selector: 'pony-desktop-all-discovery-tasks',
  templateUrl: './desktop-discovery-tasks.component.html',
  styleUrls: ['./desktop-discovery-tasks.component.scss']
})
export class DesktopAllDiscoveryTasksComponent extends DesktopAbstractDiscoveryTasksComponent {

  protected override readonly titleKey = 'discoveryTasks.allHeader';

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
