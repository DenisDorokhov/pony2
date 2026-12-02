import {Component} from '@angular/core';
import {Observable, tap} from 'rxjs';
import {DiscoveryStatusDto, DiscoveryTaskPageDto} from '../../../domain/library.dto';
import {AbstractMobileDiscoveryTasksComponent, MOBILE_DISCOVERY_TASKS_IMPORTS} from './mobile-abstract-discovery-tasks.component';

@Component({
  imports: MOBILE_DISCOVERY_TASKS_IMPORTS,
  selector: 'pony-mobile-artist-discovery-tasks',
  templateUrl: './mobile-discovery-tasks.component.html',
  styleUrls: ['./mobile-discovery-tasks.component.scss']
})
export class MobileArtistDiscoveryTasksComponent extends AbstractMobileDiscoveryTasksComponent {


  readonly artistId = this.route.snapshot.paramMap.get('artistId')!;

  protected override get hasDiscoveryTarget(): boolean {
    return !!this.artistId;
  }

  protected override loadTasks(pageIndex: number, pageSize: number): Observable<DiscoveryTaskPageDto> {
    return this.libraryDiscoveryService.getArtistDiscoveryTasks(this.artistId, this.taskResult, this.taskType, pageIndex, pageSize);
  }

  protected override startDiscoveryJob(): Observable<DiscoveryStatusDto> {
    return this.libraryDiscoveryService.startArtistDiscoveryJob(this.artistId).pipe(
      tap(() => this.router.navigate(['/library/m/settings/discovery']))
    );
  }
}
