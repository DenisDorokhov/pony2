import {Component, computed, inject, signal} from '@angular/core';
import {ActivatedRoute} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {EMPTY, Observable} from 'rxjs';
import {mergeMap, tap} from 'rxjs/operators';
import {DiscoveryJobDto, DiscoveryStatusDto, DiscoveryType} from '../../../../domain/library.dto';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';
import {DiscoveryTaskLoader, MobileDiscoveryTasksComponent} from './mobile-discovery-tasks.component';

@Component({
  imports: [MobileBackHeaderComponent, MobileDiscoveryTasksComponent, TranslateModule],
  selector: 'pony-mobile-job-discovery-tasks',
  templateUrl: './mobile-job-discovery-tasks.component.html',
  styleUrl: './mobile-job-discovery-tasks.component.scss',
  host: {class: 'd-flex flex-column'},
})
export class MobileJobDiscoveryTasksComponent {

  protected readonly loadTasks: DiscoveryTaskLoader = (result, type, pageIndex, pageSize) =>
    this.libraryDiscoveryService.getDiscoveryJob(this.jobId).pipe(
      mergeMap(job => this.libraryDiscoveryService.getDiscoveryTasks(this.jobId, result, type, pageIndex, pageSize).pipe(
        tap(() => this.discoveryJob.set(job)),
      )),
    );

  protected readonly canStartDiscovery = computed(() => {
    const job = this.discoveryJob();
    if (!job || job.status === DiscoveryJobDto.Status.STARTING || job.status === DiscoveryJobDto.Status.STARTED) {
      return false;
    }
    switch (job.discoveryType) {
      case DiscoveryType.FULL:
        return true;
      case DiscoveryType.ARTIST:
        return !!job.artist;
      case DiscoveryType.ALBUM:
        return !!job.album;
      default:
        return false;
    }
  });

  protected readonly startDiscoveryJob = (): Observable<DiscoveryStatusDto> => {
    const job = this.discoveryJob();
    switch (job?.discoveryType) {
      case DiscoveryType.FULL:
        return this.libraryDiscoveryService.startFullDiscoveryJob();
      case DiscoveryType.ARTIST:
        return this.libraryDiscoveryService.startArtistDiscoveryJob(job.artist!.id);
      case DiscoveryType.ALBUM:
        return this.libraryDiscoveryService.startAlbumDiscoveryJob(job.album!.id);
      default:
        return EMPTY;
    }
  };

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly jobId = inject(ActivatedRoute).snapshot.paramMap.get('discoveryJobId')!;
  private readonly discoveryJob = signal<DiscoveryJobDto | undefined>(undefined);
}
