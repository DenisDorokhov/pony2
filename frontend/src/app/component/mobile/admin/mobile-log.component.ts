import {afterNextRender, Component, DestroyRef, effect, ElementRef, inject, Injector, OnDestroy, OnInit, signal, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, ParamMap, Router} from '@angular/router';
import {
  NgbDropdown,
  NgbDropdownItem,
  NgbDropdownMenu,
  NgbDropdownToggle
} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {LogService} from '../../../service/log.service';
import {LoadingState} from '../../../domain/common.model';
import {LogMessageDto, LogMessagePageDto} from '../../../domain/library.dto';
import {DatePipe} from '@angular/common';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {distinctUntilChanged, map, Subscription} from 'rxjs';
import {MobileOverlayService} from '../../../service/mobile-overlay.service';
import {MobileScrollRestorationService} from '../../../service/mobile-scroll-restoration.service';
import {MobilePanelDirective} from '../mobile-panel.directive';
import Level = LogMessageDto.Level;

const LOG_DETAILS_PREFIX = 'log-details-';

class LogWithException implements LogMessageDto {

  id!: string;
  date!: string;
  level!: LogMessageDto.Level;
  pattern!: string;
  arguments!: string[];
  text!: string;
  exception?: string;
  readonly preview: string;

  constructor(log: LogMessageDto) {
    this.id = log.id;
    this.date = log.date;
    this.level = log.level;
    this.pattern = log.pattern;
    this.arguments = log.arguments;
    this.text = log.text;
    this.exception = LogMessageDto.extractException(log);
    const [firstLine, ...remainingLines] = log.text.split(/\r\n|\r|\n/);
    const hasMore = this.exception || remainingLines.some(line => line.trim());
    this.preview = hasMore ? firstLine + '…' : firstLine;
  }
}
import {MobileBackHeaderComponent} from '../mobile-back-header.component';

@Component({
  imports: [MobileBackHeaderComponent, TranslateModule, DatePipe, ErrorIndicatorComponent, LoadingIndicatorComponent, NgbDropdownToggle, NgbDropdownMenu,
    NgbDropdownItem, NgbDropdown, MobilePanelDirective],
  selector: 'pony-mobile-log',
  templateUrl: './mobile-log.component.html',
  styleUrl: './mobile-log.component.scss'
})
export class MobileLogComponent implements OnInit, OnDestroy {

  private readonly logService = inject(LogService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly overlay = inject(MobileOverlayService);
  private readonly scrollRestoration = inject(MobileScrollRestorationService);

  readonly LoadingState = LoadingState;

  loadingState: LoadingState = LoadingState.LOADING;

  readonly logLevels: LogMessageDto.Level[] = [Level.INFO, Level.WARN, Level.ERROR];

  logs: LogWithException[] = [];
  page: LogMessagePageDto | undefined;
  minLevel = LogMessageDto.Level.INFO;

  @ViewChild('scroller') private containerElement!: ElementRef<HTMLElement>;

  private pageSubscription: Subscription | undefined;
  private detailsSnapshot: LogWithException | undefined;
  private readonly openingDetails = signal(false);
  private readonly pageLoaded = signal(false);

  constructor() {
    effect(() => this.removeMissingDetailsFragment());
  }

  protected get detailsLog(): LogWithException | undefined {
    if (this.detailsSnapshot && this.overlay.has(this.detailsPanelName(this.detailsSnapshot))) {
      return this.detailsSnapshot;
    }
    return this.logs.find(log => this.overlay.has(this.detailsPanelName(log)));
  }

  protected detailsPanelName(log: LogWithException): string {
    return LOG_DETAILS_PREFIX + log.id;
  }

  protected rememberDetails(log: LogWithException): void {
    this.detailsSnapshot = log;
  }

  protected async showDetails(log: LogWithException): Promise<void> {
    if (this.openingDetails() || this.router.currentNavigation()) {
      return;
    }
    this.openingDetails.set(true);
    const previous = this.detailsSnapshot;
    this.rememberDetails(log);
    try {
      if (!await this.overlay.show(this.detailsPanelName(log))) {
        this.detailsSnapshot = previous;
      }
    } finally {
      this.openingDetails.set(false);
    }
  }

  ngOnInit(): void {
    this.route.queryParamMap.pipe(
      map(params => ({
        pageIndex: this.getPageIndex(params),
        minLevel: this.logLevels.find(level => level === params.get('minLevel')) ?? Level.INFO
      })),
      distinctUntilChanged((a, b) => a.pageIndex === b.pageIndex && a.minLevel === b.minLevel),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({pageIndex, minLevel}) => {
      this.minLevel = minLevel;
      this.loadPage(pageIndex, this.page?.pageSize, this.scrollRestoration.restoreOffset() ?? 0);
    });
  }

  ngOnDestroy(): void {
    this.pageSubscription?.unsubscribe();
  }

  private loadPage(pageIndex: number, pageSize = 30, scrollOffset = 0): void {
    this.pageLoaded.set(false);
    this.pageSubscription?.unsubscribe();
    this.pageSubscription = this.logService.getLog(
      this.minLevel,
      pageIndex, pageSize
    ).subscribe({
      next: page => {
        this.logs = page.logMessages.map(next => new LogWithException(next));
        this.page = page;
        afterNextRender({
          write: () => { this.containerElement.nativeElement.scrollTop = scrollOffset; },
        }, {injector: this.injector});
        this.loadingState = page.totalPages > 0 ? LoadingState.LOADED : LoadingState.EMPTY;
        this.pageLoaded.set(true);
      },
      error: () => {
        this.loadingState = LoadingState.ERROR;
      }
    });
  }

  private removeMissingDetailsFragment(): void {
    if (!this.pageLoaded() || this.openingDetails() || this.router.currentNavigation()) {
      return;
    }
    const navigation = this.router.lastSuccessfulNavigation();
    const fragment = navigation?.finalUrl?.fragment;
    if (!fragment?.startsWith(LOG_DETAILS_PREFIX) || fragment.includes('/')) {
      return;
    }
    const logId = fragment.slice(LOG_DETAILS_PREFIX.length);
    if (this.detailsSnapshot?.id === logId || this.logs.some(log => log.id === logId)) {
      return;
    }
    const pageNavigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (pageNavigation?.type === 'reload' && navigation?.previousNavigation === null &&
      navigation.extras.state?.['mobileOverlayDepth'] === 1) {
      this.overlay.close(0);
      return;
    }
    this.router.navigate([], {relativeTo: this.route, queryParamsHandling: 'preserve', replaceUrl: true});
  }

  loadPreviousPage() {
    if (this.page && this.page.pageIndex > 0) {
      this.changePage(this.page.pageIndex - 1, this.minLevel);
    }
  }

  loadNextPage() {
    if (this.page && this.page.pageIndex < (this.page.totalPages - 1)) {
      this.changePage(this.page.pageIndex + 1, this.minLevel);
    }
  }

  applyFilter(level: LogMessageDto.Level) {
    this.changePage(0, level, true);
  }

  protected saveScrollOffset(offset: number): void {
    this.scrollRestoration.saveOffset(offset);
  }

  private changePage(pageIndex: number, minLevel: Level, replaceUrl = false): void {
    if (this.openingDetails() || this.detailsLog) {
      return;
    }
    if (pageIndex === this.getPageIndex(this.route.snapshot.queryParamMap) && minLevel === this.minLevel) {
      this.loadPage(pageIndex, this.page?.pageSize);
      return;
    }
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {page: pageIndex ? pageIndex + 1 : null, minLevel: minLevel === Level.INFO ? null : minLevel},
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }

  private getPageIndex(params: ParamMap): number {
    const page = Number(params.get('page'));
    return Number.isSafeInteger(page) && page > 0 ? page - 1 : 0;
  }
}
