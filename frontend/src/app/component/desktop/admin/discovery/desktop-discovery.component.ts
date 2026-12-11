import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NgbActiveModal, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {
  DiscoveryJobDto,
  DiscoveryStatusDto,
  DiscoveryProgressDto,
  DiscoveryType
} from '../../../../domain/library.dto';
import {LoadingState} from '../../../../domain/common.model';
import {CommonModule} from '@angular/common';
import {PageDto} from '../../../../domain/common.dto';
import {Subscription} from 'rxjs';
import {LibraryService} from '../../../../service/library.service';
import {DesktopDiscoveryJobComponent} from './desktop-discovery-job.component';
import {DesktopAllDiscoveryTasksComponent} from './desktop-all-discovery-tasks.component';

@Component({
    imports: [TranslateModule, CommonModule, LoadingIndicatorComponent, ErrorIndicatorComponent],
    selector: 'pony-desktop-discovery',
    templateUrl: './desktop-discovery.component.html',
    styleUrls: ['./desktop-discovery.component.scss']
})
export class DesktopDiscoveryComponent implements OnInit {

  protected readonly activeModal = inject(NgbActiveModal);
  protected LoadingState = LoadingState;
  protected Step = DiscoveryProgressDto.Step;
  protected DiscoveryJobStatus = DiscoveryJobDto.Status;
  protected DiscoveryType = DiscoveryType;

  protected discoveryStatusLoadingState = LoadingState.LOADING;
  protected discoveryJobsLoadingState = LoadingState.LOADING;

  protected discoveryStatus: DiscoveryStatusDto | undefined;
  protected discoveryJobs: DiscoveryJobDto[] = [];
  protected currentPage: PageDto | undefined;
  protected emptyDiscoveryJobRowCount = 5;
  protected discoveryProgressValue: number | null | undefined;

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);
  private pageToLoad: PageDto | undefined;
  private discoveryJobsSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: discoveryStatus => {
        this.discoveryStatus = discoveryStatus;
        const value = discoveryStatus?.progress?.discoveryProgress?.value;
        if (discoveryStatus?.progress) {
          if (value && value.itemsTotal > 0) {
            this.discoveryProgressValue = Math.floor(value.itemsComplete * 100 / value.itemsTotal);
          } else {
            this.discoveryProgressValue = null;
          }
        } else {
          this.discoveryProgressValue = undefined;
        }
        this.discoveryStatusLoadingState = LoadingState.LOADED;
      },
      error: () => this.discoveryStatusLoadingState = LoadingState.ERROR
    });
    this.libraryService.observeRefreshRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.loadDiscoveryJobs(this.pageToLoad?.pageIndex ?? 0, this.pageToLoad?.pageSize ?? 5);
    });
    this.libraryDiscoveryService.updateAndScheduleDiscoveryStatusUpdate();
    this.discoveryJobsLoadingState = LoadingState.LOADING;
    this.loadDiscoveryJobs();
  }

  private loadDiscoveryJobs(pageIndex = 0, pageSize = 5) {
    this.pageToLoad = {pageIndex, pageSize, totalPages: this.currentPage?.totalPages ?? 0};
    this.discoveryJobsSubscription?.unsubscribe();
    this.discoveryJobsSubscription = this.libraryDiscoveryService.getDiscoveryJobs(pageIndex, pageSize).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: discoveryJobPage => {
        this.discoveryJobs = discoveryJobPage.discoveryJobs;
        this.currentPage = this.pageToLoad = discoveryJobPage;
        this.emptyDiscoveryJobRowCount = Math.max(0, 5 - this.discoveryJobs.length);
        this.discoveryJobsLoadingState = this.discoveryJobs.length > 0 ? LoadingState.LOADED : LoadingState.EMPTY;
      },
      error: () => {
        this.discoveryJobsLoadingState = LoadingState.ERROR;
      }
    });
  }

  protected startFullDiscoveryJob() {
    // We will load first page next time to show the discovery job appeared.
    this.pageToLoad = {
      pageIndex: 0,
      pageSize: this.pageToLoad?.pageSize ?? 5,
      totalPages: this.pageToLoad?.totalPages ?? 0
    };
    this.discoveryStatusLoadingState = LoadingState.LOADING;
    this.libraryDiscoveryService.startFullDiscoveryJob().subscribe({
      next: () => {
        this.discoveryStatusLoadingState = LoadingState.LOADED;
      },
      error: () => {
        this.discoveryStatusLoadingState = LoadingState.ERROR;
      }
    });
  }

  protected loadDiscoveryJobsPreviousPage() {
    if (this.currentPage && this.currentPage.pageIndex > 0) {
      this.loadDiscoveryJobs(this.currentPage.pageIndex - 1);
    }
  }

  protected loadDiscoveryJobsNextPage() {
    if (this.currentPage && this.currentPage.pageIndex < (this.currentPage.totalPages - 1)) {
      this.loadDiscoveryJobs(this.currentPage.pageIndex + 1);
    }
  }

  protected showAllTasks() {
    this.modal.open(DesktopAllDiscoveryTasksComponent, {size: 'xl'});
  }

  protected showDetails(discoveryJob: DiscoveryJobDto) {
    const modalRef = this.modal.open(DesktopDiscoveryJobComponent, {size: 'lg'});
    (modalRef.componentInstance as DesktopDiscoveryJobComponent).discoveryJobId = discoveryJob.id;
  }
}
