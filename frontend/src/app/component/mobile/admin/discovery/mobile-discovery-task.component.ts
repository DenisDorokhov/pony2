import {Component, DestroyRef, inject, OnInit, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CommonModule, Location} from '@angular/common';
import {TranslateModule} from '@ngx-translate/core';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {Subscription} from 'rxjs';
import {DiscoveryTaskDto, DiscoveryTaskSummaryDto, DiscoveryTaskType} from '../../../../domain/library.dto';
import {LoadingState} from '../../../../domain/common.model';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {LibraryService} from '../../../../service/library.service';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {UnknownArtistPipe} from '../../../common/unknown-artist.pipe';
import {UnknownAlbumPipe} from '../../../common/unknown-album.pipe';
import {MobileDiscoveryTaskJsonComponent} from './mobile-discovery-task-json.component';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';

@Component({
  imports: [MobileBackHeaderComponent, TranslateModule, CommonModule, LoadingIndicatorComponent, ErrorIndicatorComponent, RouterLink,
    UnknownArtistPipe, UnknownAlbumPipe, MobileDiscoveryTaskJsonComponent],
  selector: 'pony-mobile-discovery-task',
  templateUrl: './mobile-discovery-task.component.html',
  styleUrl: './mobile-discovery-task.component.scss'
})
export class MobileDiscoveryTaskComponent implements OnInit {

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly backState = this.readBackState();

  readonly LoadingState = LoadingState;
  readonly TaskStatus = DiscoveryTaskDto.Status;
  readonly TaskType = DiscoveryTaskType;

  readonly discoveryTaskId = inject(ActivatedRoute).snapshot.paramMap.get('discoveryTaskId')!;
  readonly taskSummary = inject(Router).currentNavigation()?.extras.info as DiscoveryTaskSummaryDto | undefined;
  readonly discoveryTask = signal<DiscoveryTaskDto | undefined>(undefined);
  loadingState = LoadingState.LOADING;

  private taskSubscription: Subscription | undefined;
  private refreshSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.refreshSubscription = this.libraryService.observeRefreshRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadTask());
    this.loadTask();
  }

  private readBackState(): {taskListOffset: number} | undefined {
    const state = this.location.getState() as {taskListOffset?: number} | null;
    return state?.taskListOffset === undefined ? undefined : {taskListOffset: state.taskListOffset};
  }

  private loadTask() {
    this.taskSubscription?.unsubscribe();
    this.taskSubscription = this.libraryDiscoveryService.getDiscoveryTask(this.discoveryTaskId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: task => {
        this.discoveryTask.set(task);
        this.loadingState = LoadingState.LOADED;
        if (task.status !== DiscoveryTaskDto.Status.STARTED) {
          this.refreshSubscription?.unsubscribe();
        }
      },
      error: () => this.loadingState = LoadingState.ERROR
    });
  }
}
