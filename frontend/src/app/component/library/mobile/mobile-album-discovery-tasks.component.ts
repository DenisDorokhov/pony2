import {Component} from '@angular/core';
import {Observable, tap} from 'rxjs';
import {DiscoveryStatusDto, DiscoveryTaskPageDto} from '../../../domain/library.dto';
import {AbstractMobileDiscoveryTasksComponent, MOBILE_DISCOVERY_TASKS_IMPORTS} from './mobile-abstract-discovery-tasks.component';

@Component({
  imports: MOBILE_DISCOVERY_TASKS_IMPORTS,
  selector: 'pony-mobile-album-discovery-tasks',
  templateUrl: './mobile-discovery-tasks.component.html',
  styleUrls: ['./mobile-discovery-tasks.component.scss']
})
export class MobileAlbumDiscoveryTasksComponent extends AbstractMobileDiscoveryTasksComponent {


  readonly albumId = this.route.snapshot.paramMap.get('albumId')!;

  protected override get hasDiscoveryTarget(): boolean {
    return !!this.albumId;
  }

  protected override loadTasks(pageIndex: number, pageSize: number): Observable<DiscoveryTaskPageDto> {
    return this.libraryDiscoveryService.getAlbumDiscoveryTasks(this.albumId, this.taskResult, this.taskType, pageIndex, pageSize);
  }

  protected override startDiscoveryJob(): Observable<DiscoveryStatusDto> {
    return this.libraryDiscoveryService.startAlbumDiscoveryJob(this.albumId).pipe(
      tap(() => this.router.navigate(['/library/m/settings/discovery']))
    );
  }
}
