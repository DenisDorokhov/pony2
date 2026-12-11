import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NgbActiveModal, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {LibraryScanService} from '../../../../service/library-scan.service';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {ScanJobDto, ScanJobProgressDto, ScanProgressDto} from '../../../../domain/library.dto';
import {LoadingState} from '../../../../domain/common.model';
import {CommonModule} from '@angular/common';
import {PageDto} from '../../../../domain/common.dto';
import {Subscription} from 'rxjs';
import {LibraryService} from '../../../../service/library.service';
import {DesktopScanJobComponent} from './desktop-scan-job.component';
import {DesktopDiscoveryComponent} from '../discovery/desktop-discovery.component';

@Component({
    imports: [TranslateModule, CommonModule, LoadingIndicatorComponent, ErrorIndicatorComponent],
    selector: 'pony-desktop-scanning',
    templateUrl: './desktop-scanning.component.html',
    styleUrls: ['./desktop-scanning.component.scss']
})
export class DesktopScanningComponent implements OnInit {

  protected readonly activeModal = inject(NgbActiveModal);
  protected LoadingState = LoadingState;
  protected Step = ScanProgressDto.Step;
  protected ScanJobStatus = ScanJobDto.Status;

  protected scanJobProgressLoadingState = LoadingState.LOADING;
  protected scanJobsLoadingState = LoadingState.LOADING;

  protected scanJobProgress: ScanJobProgressDto | undefined | null;
  protected scanJobs: ScanJobDto[] = [];
  protected currentPage: PageDto | undefined;
  protected emptyScanJobRowCount = 5;
  protected scanProgressValue: number | null | undefined;

  private readonly libraryScanService = inject(LibraryScanService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly translateService = inject(TranslateService);
  private readonly libraryService = inject(LibraryService);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);
  private pageToLoad: PageDto | undefined;
  private scanJobsSubscription: Subscription | undefined;
  private discoveryRunning = false;
  private discoveryEnabled = false;

  ngOnInit(): void {
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(discoveryStatus => {
      this.discoveryRunning = !!discoveryStatus?.progress;
      this.discoveryEnabled = discoveryStatus?.discoveryEnabled ?? false;
    });
    this.libraryScanService.observeScanJobEnded().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(scanJob => {
      if (scanJob.status === ScanJobDto.Status.COMPLETE && this.discoveryEnabled) {
        this.modal.open(DesktopDiscoveryComponent, {size: 'xl'});
      }
    });
    this.libraryScanService.observeScanJobProgress().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: scanJobProgress => {
        this.scanJobProgress = scanJobProgress;
        if (scanJobProgress) {
          if (scanJobProgress.scanProgress?.value) {
            this.scanProgressValue = scanJobProgress?.scanProgress.value.itemsComplete * 100 / scanJobProgress?.scanProgress.value.itemsTotal;
          } else {
            this.scanProgressValue = null;
          }
        } else {
          this.scanProgressValue = undefined;
        }
        this.scanJobProgressLoadingState = LoadingState.LOADED;
      },
      error: () => this.scanJobProgressLoadingState = LoadingState.ERROR
    });
    this.libraryService.observeRefreshRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.loadScanJobs(this.pageToLoad?.pageIndex ?? 0, this.pageToLoad?.pageSize ?? 5);
    });
    this.libraryScanService.updateAndScheduleScanJobProgressUpdate();
    this.scanJobsLoadingState = LoadingState.LOADING;
    this.loadScanJobs();
  }

  protected get scanProgressPercentage(): number | null | undefined {
    if (this.scanProgressValue === null || this.scanProgressValue === undefined) {
      return this.scanProgressValue;
    }
    return Math.floor(this.scanProgressValue);
  }

  private loadScanJobs(pageIndex = 0, pageSize = 5) {
    this.pageToLoad = {pageIndex, pageSize, totalPages: this.currentPage?.totalPages ?? 0};
    this.scanJobsSubscription?.unsubscribe();
    this.scanJobsSubscription = this.libraryScanService.getScanJobs(pageIndex, pageSize).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: scanJobPage => {
        this.scanJobs = scanJobPage.scanJobs;
        this.currentPage = this.pageToLoad = scanJobPage;
        this.emptyScanJobRowCount = Math.max(0, 5 - this.scanJobs.length);
        this.scanJobsLoadingState = this.scanJobs.length > 0 ? LoadingState.LOADED : LoadingState.EMPTY;
      },
      error: () => {
        this.scanJobsLoadingState = LoadingState.ERROR;
      }
    });
  }

  protected startScanJob() {
    if (this.discoveryRunning && !window.confirm(this.translateService.instant('scanning.stopDiscoveryConfirmation'))) {
      return;
    }
    // We will load first page next time to show the scan job appeared.
    this.pageToLoad = {
      pageIndex: 0,
      pageSize: this.pageToLoad!.pageSize,
      totalPages: this.pageToLoad!.totalPages
    };
    this.scanJobProgressLoadingState = LoadingState.LOADING;
    this.libraryScanService.startScanJob().subscribe({
      next: () => {
        this.scanJobProgressLoadingState = LoadingState.LOADED;
      },
      error: () => {
        this.scanJobProgressLoadingState = LoadingState.ERROR;
      }
    });
  }

  protected loadScanJobsPreviousPage() {
    if (this.currentPage && this.currentPage.pageIndex > 0) {
      this.loadScanJobs(this.currentPage.pageIndex - 1);
    }
  }

  protected loadScanJobsNextPage() {
    if (this.currentPage && this.currentPage.pageIndex < (this.currentPage.totalPages - 1)) {
      this.loadScanJobs(this.currentPage.pageIndex + 1);
    }
  }

  protected showDetails(scanJob: ScanJobDto) {
    const modalRef = this.modal.open(DesktopScanJobComponent, {size: 'lg'});
    (modalRef.componentInstance as DesktopScanJobComponent).scanJob = scanJob;
  }
}
