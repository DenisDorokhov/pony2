import {Component, Input} from '@angular/core';
import {Observable} from 'rxjs';
import {DiscoveryStatusDto, DiscoveryTaskPageDto} from '../../../../domain/library.dto';
import {DesktopAbstractDiscoveryTasksComponent, DESKTOP_DISCOVERY_TASKS_IMPORTS} from './desktop-abstract-discovery-tasks.component';
import {DesktopAllDiscoveryTasksComponent} from './desktop-all-discovery-tasks.component';
import {DesktopDiscoveryComponent} from './desktop-discovery.component';

@Component({
  imports: DESKTOP_DISCOVERY_TASKS_IMPORTS,
  selector: 'pony-desktop-album-discovery-tasks',
  templateUrl: './desktop-discovery-tasks.component.html',
  styleUrls: ['./desktop-discovery-tasks.component.scss']
})
export class DesktopAlbumDiscoveryTasksComponent extends DesktopAbstractDiscoveryTasksComponent {

  @Input()
  albumId!: string;

  protected override readonly titleKey = 'discoveryTasks.albumHeader';
  protected override readonly allTasksComponent = DesktopAllDiscoveryTasksComponent;

  protected override get hasDiscoveryTarget(): boolean {
    return !!this.albumId;
  }

  protected override loadTasks(pageIndex: number, pageSize: number): Observable<DiscoveryTaskPageDto> {
    return this.libraryDiscoveryService.getAlbumDiscoveryTasks(this.albumId, this.taskResult, this.taskType, pageIndex, pageSize);
  }

  protected override startDiscoveryJob(): Observable<DiscoveryStatusDto> {
    return this.libraryDiscoveryService.startAlbumDiscoveryJob(this.albumId);
  }

  protected override onDiscoveryStarted(): void {
    this.modal.open(DesktopDiscoveryComponent, {size: 'xl'});
  }
}
