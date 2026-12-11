import {Component, Input} from '@angular/core';
import {Observable} from 'rxjs';
import {DiscoveryStatusDto, DiscoveryTaskPageDto} from '../../../../domain/library.dto';
import {DesktopAbstractDiscoveryTasksComponent, DESKTOP_DISCOVERY_TASKS_IMPORTS} from './desktop-abstract-discovery-tasks.component';
import {DesktopAllDiscoveryTasksComponent} from './desktop-all-discovery-tasks.component';
import {DesktopDiscoveryComponent} from './desktop-discovery.component';

@Component({
  imports: DESKTOP_DISCOVERY_TASKS_IMPORTS,
  selector: 'pony-desktop-artist-discovery-tasks',
  templateUrl: './desktop-discovery-tasks.component.html',
  styleUrls: ['./desktop-discovery-tasks.component.scss']
})
export class DesktopArtistDiscoveryTasksComponent extends DesktopAbstractDiscoveryTasksComponent {

  @Input()
  artistId!: string;

  protected override readonly titleKey = 'discoveryTasks.artistHeader';
  protected override readonly allTasksComponent = DesktopAllDiscoveryTasksComponent;

  protected override get hasDiscoveryTarget(): boolean {
    return !!this.artistId;
  }

  protected override loadTasks(pageIndex: number, pageSize: number): Observable<DiscoveryTaskPageDto> {
    return this.libraryDiscoveryService.getArtistDiscoveryTasks(this.artistId, this.taskResult, this.taskType, pageIndex, pageSize);
  }

  protected override startDiscoveryJob(): Observable<DiscoveryStatusDto> {
    return this.libraryDiscoveryService.startArtistDiscoveryJob(this.artistId);
  }

  protected override onDiscoveryStarted(): void {
    this.modal.open(DesktopDiscoveryComponent, {size: 'xl'});
  }
}
