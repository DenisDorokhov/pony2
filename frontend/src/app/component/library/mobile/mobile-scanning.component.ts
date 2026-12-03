import {DatePipe} from '@angular/common';
import {afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, OnDestroy, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, ParamMap, Router, RouterLink} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {distinctUntilChanged, fromEvent, map, Subscription} from 'rxjs';
import {PageDto} from '../../../domain/common.dto';
import {LoadingState} from '../../../domain/common.model';
import {ScanJobDto, ScanJobProgressDto, ScanProgressDto} from '../../../domain/library.dto';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {LibraryScanService} from '../../../service/library-scan.service';
import {LibraryService} from '../../../service/library.service';
import {MobileScrollRestorationService} from '../../../service/mobile-scroll-restoration.service';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';

@Component({
  imports: [DatePipe, ErrorIndicatorComponent, LoadingIndicatorComponent, RouterLink, TranslateModule],
  selector: 'pony-mobile-scanning',
  templateUrl: './mobile-scanning.component.html',
  styleUrl: './mobile-scanning.component.scss',
})
export class MobileScanningComponent implements OnInit, OnDestroy {

  private readonly libraryScanService = inject(LibraryScanService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly translateService = inject(TranslateService);
  private readonly libraryService = inject(LibraryService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly scrollRestoration = inject(MobileScrollRestorationService);

  protected readonly LoadingState = LoadingState;
  protected readonly Step = ScanProgressDto.Step;
  protected readonly ScanJobStatus = ScanJobDto.Status;

  protected scanJobProgressLoadingState = LoadingState.LOADING;
  protected scanJobsLoadingState = LoadingState.LOADING;

  protected scanJobProgress: ScanJobProgressDto | undefined | null;
  protected scanJobs: ScanJobDto[] = [];
  protected currentPage: PageDto | undefined;
  protected emptyScanJobRowCount = 5;
  protected scanProgressValue: number | null | undefined;

  private pageToLoad: PageDto | undefined;
  private scanJobProgressSubscription: Subscription | undefined;
  private scanJobEndedSubscription: Subscription | undefined;
  private discoveryStatusSubscription: Subscription | undefined;
  private refreshRequestSubscription: Subscription | undefined;
  private scanJobsSubscription: Subscription | undefined;
  private discoveryRunning = false;
  private discoveryEnabled = false;
  private scroller: HTMLElement | null = null;
  private restoredOffset: number | undefined;

  ngOnInit(): void {
    this.scroller = this.element.nativeElement.closest<HTMLElement>('.settings-content');
    const scroller = this.scroller;
    if (scroller) {
      fromEvent(scroller, 'scroll', {passive: true}).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
        this.scrollRestoration.saveOffset(scroller.scrollTop);
      });
    }

    this.discoveryStatusSubscription = this.libraryDiscoveryService.observeDiscoveryStatus().subscribe(discoveryStatus => {
      this.discoveryRunning = !!discoveryStatus?.progress;
      this.discoveryEnabled = discoveryStatus?.discoveryEnabled ?? false;
    });
    this.scanJobEndedSubscription = this.libraryScanService.observeScanJobEnded().subscribe(scanJob => {
      if (scanJob.status === ScanJobDto.Status.COMPLETE && this.discoveryEnabled) {
        this.router.navigate(['/library/m/settings/discovery']);
      }
    });
    this.scanJobProgressSubscription = this.libraryScanService.observeScanJobProgress().subscribe({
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
    this.refreshRequestSubscription = this.libraryService.observeRefreshRequest().subscribe(() => {
      this.changePage(this.pageToLoad?.pageIndex ?? 0, true);
    });
    this.scanJobsLoadingState = LoadingState.LOADING;
    this.route.queryParamMap.pipe(
      map(params => this.getPageIndex(params)),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(pageIndex => {
      this.restoredOffset = this.scrollRestoration.restoreOffset() ?? 0;
      this.loadScanJobs(pageIndex);
    });
  }

  ngOnDestroy(): void {
    this.scanJobProgressSubscription?.unsubscribe();
    this.scanJobEndedSubscription?.unsubscribe();
    this.discoveryStatusSubscription?.unsubscribe();
    this.refreshRequestSubscription?.unsubscribe();
    this.scanJobsSubscription?.unsubscribe();
  }

  protected get scanProgressPercentage(): number | null | undefined {
    if (this.scanProgressValue === null || this.scanProgressValue === undefined) {
      return this.scanProgressValue;
    }
    return Math.floor(this.scanProgressValue);
  }

  private loadScanJobs(pageIndex = 0, pageSize = 5): void {
    this.pageToLoad = {pageIndex, pageSize, totalPages: this.currentPage?.totalPages ?? 0};
    this.scanJobsSubscription?.unsubscribe();
    this.scanJobsSubscription = this.libraryScanService.getScanJobs(pageIndex, pageSize).subscribe({
      next: scanJobPage => {
        this.scanJobs = scanJobPage.scanJobs;
        this.currentPage = this.pageToLoad = scanJobPage;
        this.emptyScanJobRowCount = Math.max(0, 5 - this.scanJobs.length);
        this.scanJobsLoadingState = this.scanJobs.length > 0 ? LoadingState.LOADED : LoadingState.EMPTY;
        const scroller = this.scroller;
        if (scroller && this.restoredOffset !== undefined) {
          const offset = this.restoredOffset;
          this.restoredOffset = undefined;
          afterNextRender({
            write: () => { scroller.scrollTop = offset; },
          }, {injector: this.injector});
        }
      },
      error: () => {
        this.scanJobsLoadingState = LoadingState.ERROR;
      }
    });
  }

  protected startScanJob(): void {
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

  protected loadScanJobsPreviousPage(): void {
    if (this.currentPage && this.currentPage.pageIndex > 0) {
      this.changePage(this.currentPage.pageIndex - 1);
    }
  }

  protected loadScanJobsNextPage(): void {
    if (this.currentPage && this.currentPage.pageIndex < (this.currentPage.totalPages - 1)) {
      this.changePage(this.currentPage.pageIndex + 1);
    }
  }

  private changePage(pageIndex: number, replaceUrl = false): void {
    if (pageIndex === this.getPageIndex(this.route.snapshot.queryParamMap)) {
      this.loadScanJobs(pageIndex, this.pageToLoad?.pageSize ?? 5);
      return;
    }
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {page: pageIndex ? pageIndex + 1 : null},
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }

  private getPageIndex(params: ParamMap): number {
    const page = Number(params.get('page'));
    return Number.isSafeInteger(page) && page > 0 ? page - 1 : 0;
  }
}
