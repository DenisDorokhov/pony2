import {afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, ParamMap, Router, RouterLink} from '@angular/router';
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
import {DatePipe} from '@angular/common';
import {PageDto} from '../../../../domain/common.dto';
import {distinctUntilChanged, map, Subscription} from 'rxjs';
import {LibraryService} from '../../../../service/library.service';
import {MobileScrollRestorationService} from '../../../../service/mobile/mobile-scroll-restoration.service';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';

@Component({
    imports: [MobileBackHeaderComponent, TranslateModule, DatePipe, RouterLink, LoadingIndicatorComponent, ErrorIndicatorComponent],
    selector: 'pony-mobile-discovery',
    templateUrl: './mobile-discovery.component.html',
    styleUrl: './mobile-discovery.component.scss',
    host: {'(scroll)': 'rememberScroll()'},
})
export class MobileDiscoveryComponent implements OnInit {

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
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly scroller = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly mobileScrollRestorationService = inject(MobileScrollRestorationService);
  private pageToLoad: PageDto | undefined;
  private discoveryJobsSubscription: Subscription | undefined;
  private restoredOffset: number | undefined;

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
      this.changePage(this.pageToLoad?.pageIndex ?? 0, true);
    });
    this.discoveryJobsLoadingState = LoadingState.LOADING;
    this.route.queryParamMap.pipe(
      map(params => this.getPageIndex(params)),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(pageIndex => {
      this.restoredOffset = this.mobileScrollRestorationService.restoreOffset() ?? 0;
      this.loadDiscoveryJobs(pageIndex);
    });
  }

  protected rememberScroll(): void {
    this.mobileScrollRestorationService.saveOffset(this.scroller.scrollTop);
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
        if (this.restoredOffset !== undefined) {
          const offset = this.restoredOffset;
          this.restoredOffset = undefined;
          afterNextRender({
            write: () => { this.scroller.scrollTop = offset; },
          }, {injector: this.injector});
        }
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
      this.changePage(this.currentPage.pageIndex - 1);
    }
  }

  protected loadDiscoveryJobsNextPage() {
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
