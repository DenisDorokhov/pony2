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
import {DiscoveryTaskJsonField, MobileNavigationState, MobileScreenInitialData, readMobileNavigationState} from '../../mobile-navigation.model';

@Component({
  imports: [MobileBackHeaderComponent, TranslateModule, CommonModule, LoadingIndicatorComponent, ErrorIndicatorComponent, RouterLink,
    UnknownArtistPipe, UnknownAlbumPipe, MobileDiscoveryTaskJsonComponent],
  selector: 'pony-mobile-discovery-task',
  templateUrl: './mobile-discovery-task.component.html',
  styleUrl: './mobile-discovery-task.component.scss'
})
export class MobileDiscoveryTaskComponent implements OnInit {

  protected readonly LoadingState = LoadingState;
  protected readonly TaskStatus = DiscoveryTaskDto.Status;
  protected readonly TaskType = DiscoveryTaskType;

  protected readonly backState: MobileNavigationState | undefined;
  protected readonly DiscoveryTaskJsonField = DiscoveryTaskJsonField;
  protected readonly taskSummary: DiscoveryTaskSummaryDto | undefined;
  protected readonly discoveryTask = signal<DiscoveryTaskDto | undefined>(undefined);
  protected loadingState = LoadingState.LOADING;

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private readonly discoveryTaskId = inject(ActivatedRoute).snapshot.paramMap.get('discoveryTaskId')!;
  private taskSubscription: Subscription | undefined;
  private refreshSubscription: Subscription | undefined;

  constructor() {
    this.backState = this.readBackState();
    this.taskSummary = this.readTaskSummary(inject(Router).currentNavigation()?.extras.info);
  }

  ngOnInit(): void {
    this.refreshSubscription = this.libraryService.observeRefreshRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadTask());
    this.loadTask();
  }

  private readTaskSummary(value: unknown): DiscoveryTaskSummaryDto | undefined {
    const initialData = value as MobileScreenInitialData | undefined;
    return initialData?.id === this.discoveryTaskId && 'noResult' in initialData ? initialData : undefined;
  }

  private readBackState(): MobileNavigationState | undefined {
    const state = readMobileNavigationState(this.location.getState());
    return state.taskListOffset === undefined ? undefined : {taskListOffset: state.taskListOffset};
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
