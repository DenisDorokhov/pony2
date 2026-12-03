import {afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, OnDestroy, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, ParamMap, Router, RouterLink} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {
  DiscoveryJobDto,
  DiscoveryStatusDto,
  DiscoveryProgressDto,
  DiscoveryType
} from '../../../domain/library.dto';
import {LoadingState} from '../../../domain/common.model';
import {DatePipe} from '@angular/common';
import {PageDto} from '../../../domain/common.dto';
import {distinctUntilChanged, fromEvent, map, Subscription} from 'rxjs';
import {LibraryService} from '../../../service/library.service';
import {MobileScrollRestorationService} from '../../../service/mobile-scroll-restoration.service';

@Component({
    imports: [TranslateModule, DatePipe, RouterLink, LoadingIndicatorComponent, ErrorIndicatorComponent],
    selector: 'pony-mobile-discovery',
    templateUrl: './mobile-discovery.component.html',
    styleUrl: './mobile-discovery.component.scss'
})
export class MobileDiscoveryComponent implements OnInit, OnDestroy {

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly scrollRestoration = inject(MobileScrollRestorationService);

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
      this.changePage(this.pageToLoad?.pageIndex ?? 0, true);
    });
    this.discoveryJobsLoadingState = LoadingState.LOADING;
    this.route.queryParamMap.pipe(
      map(params => this.getPageIndex(params)),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(pageIndex => {
      this.restoredOffset = this.scrollRestoration.restoreOffset() ?? 0;
      this.loadDiscoveryJobs(pageIndex);
    });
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
      this.changePage(this.currentPage.pageIndex - 1);
    }
  }

  loadDiscoveryJobsNextPage() {
    if (this.currentPage && this.currentPage.pageIndex < (this.currentPage.totalPages - 1)) {
      this.changePage(this.currentPage.pageIndex + 1);
    }
  }

  private changePage(pageIndex: number, replaceUrl = false): void {
    if (pageIndex === this.getPageIndex(this.route.snapshot.queryParamMap)) {
      this.loadDiscoveryJobs(pageIndex, this.pageToLoad?.pageSize ?? 5);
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
