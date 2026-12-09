import {Component, inject, OnDestroy, OnInit} from '@angular/core';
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
export class DesktopDiscoveryComponent implements OnInit, OnDestroy {

  readonly activeModal = inject(NgbActiveModal);

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly modal = inject(NgbModal);

  LoadingState = LoadingState;
  Step = DiscoveryProgressDto.Step;
  DiscoveryJobStatus = DiscoveryJobDto.Status;
  DiscoveryType = DiscoveryType;

  discoveryStatusLoadingState = LoadingState.LOADING;
  discoveryJobsLoadingState = LoadingState.LOADING;

  discoveryStatus: DiscoveryStatusDto | undefined;
  discoveryJobs: DiscoveryJobDto[] = [];
  currentPage: PageDto | undefined;
  pageToLoad: PageDto | undefined;
  emptyDiscoveryJobRowCount = 5;
  discoveryProgressValue: number | null | undefined;

  private discoveryStatusSubscription: Subscription | undefined;
  private refreshRequestSubscription: Subscription | undefined;
  private discoveryJobsSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.discoveryStatusSubscription = this.libraryDiscoveryService.observeDiscoveryStatus().subscribe({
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
    this.refreshRequestSubscription = this.libraryService.observeRefreshRequest().subscribe(() => {
      this.loadDiscoveryJobs(this.pageToLoad?.pageIndex ?? 0, this.pageToLoad?.pageSize ?? 5);
    });
    this.libraryDiscoveryService.updateAndScheduleDiscoveryStatusUpdate();
    this.discoveryJobsLoadingState = LoadingState.LOADING;
    this.loadDiscoveryJobs();
  }

  ngOnDestroy(): void {
    this.discoveryStatusSubscription?.unsubscribe();
    this.refreshRequestSubscription?.unsubscribe();
    this.discoveryJobsSubscription?.unsubscribe();
  }

  private loadDiscoveryJobs(pageIndex = 0, pageSize = 5) {
    this.pageToLoad = {pageIndex, pageSize, totalPages: this.currentPage?.totalPages ?? 0};
    this.discoveryJobsSubscription?.unsubscribe();
    this.discoveryJobsSubscription = this.libraryDiscoveryService.getDiscoveryJobs(pageIndex, pageSize).subscribe({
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

  startFullDiscoveryJob() {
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

  loadDiscoveryJobsPreviousPage() {
    if (this.currentPage && this.currentPage.pageIndex > 0) {
      this.loadDiscoveryJobs(this.currentPage.pageIndex - 1);
    }
  }

  loadDiscoveryJobsNextPage() {
    if (this.currentPage && this.currentPage.pageIndex < (this.currentPage.totalPages - 1)) {
      this.loadDiscoveryJobs(this.currentPage.pageIndex + 1);
    }
  }

  showAllTasks() {
    this.modal.open(DesktopAllDiscoveryTasksComponent, {size: 'xl'});
  }

  showDetails(discoveryJob: DiscoveryJobDto) {
    const modalRef = this.modal.open(DesktopDiscoveryJobComponent, {size: 'lg'});
    (modalRef.componentInstance as DesktopDiscoveryJobComponent).discoveryJobId = discoveryJob.id;
  }
}
