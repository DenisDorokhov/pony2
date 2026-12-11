import {Component, Input} from '@angular/core';
import {EMPTY, Observable} from 'rxjs';
import {mergeMap, tap} from 'rxjs/operators';
import {DiscoveryJobDto, DiscoveryStatusDto, DiscoveryTaskPageDto, DiscoveryType} from '../../../../domain/library.dto';
import {DesktopAbstractDiscoveryTasksComponent, DESKTOP_DISCOVERY_TASKS_IMPORTS} from './desktop-abstract-discovery-tasks.component';
import {DesktopAllDiscoveryTasksComponent} from './desktop-all-discovery-tasks.component';

@Component({
  imports: DESKTOP_DISCOVERY_TASKS_IMPORTS,
  selector: 'pony-desktop-job-discovery-tasks',
  templateUrl: './desktop-discovery-tasks.component.html',
  styleUrls: ['./desktop-discovery-tasks.component.scss']
})
export class DesktopJobDiscoveryTasksComponent extends DesktopAbstractDiscoveryTasksComponent {

  @Input()
  jobId!: string;

  protected override readonly titleKey = 'discoveryTasks.jobHeader';
  protected override readonly allTasksComponent = DesktopAllDiscoveryTasksComponent;

  private discoveryJob: DiscoveryJobDto | undefined;

  protected override get startDiscoveryDisabled(): boolean {
    return super.startDiscoveryDisabled ||
      !this.discoveryJob ||
      this.discoveryJob.status === DiscoveryJobDto.Status.STARTING ||
      this.discoveryJob.status === DiscoveryJobDto.Status.STARTED;
  }

  protected override loadTasks(pageIndex: number, pageSize: number): Observable<DiscoveryTaskPageDto> {
    return this.libraryDiscoveryService.getDiscoveryJob(this.jobId).pipe(
      mergeMap(job => this.libraryDiscoveryService.getDiscoveryTasks(this.jobId, this.taskResult, this.taskType, pageIndex, pageSize).pipe(
        tap(() => this.discoveryJob = job)
      ))
    );
  }

  protected override get hasDiscoveryTarget(): boolean {
    switch (this.discoveryJob?.discoveryType) {
      case DiscoveryType.FULL:
        return true;
      case DiscoveryType.ARTIST:
        return !!this.discoveryJob.artist;
      case DiscoveryType.ALBUM:
        return !!this.discoveryJob.album;
      default:
        return false;
    }
  }

  protected override startDiscoveryJob(): Observable<DiscoveryStatusDto> {
    switch (this.discoveryJob?.discoveryType) {
      case DiscoveryType.FULL:
        return this.libraryDiscoveryService.startFullDiscoveryJob();
      case DiscoveryType.ARTIST:
        return this.libraryDiscoveryService.startArtistDiscoveryJob(this.discoveryJob.artist!.id);
      case DiscoveryType.ALBUM:
        return this.libraryDiscoveryService.startAlbumDiscoveryJob(this.discoveryJob.album!.id);
      default:
        return EMPTY;
    }
  }
}
