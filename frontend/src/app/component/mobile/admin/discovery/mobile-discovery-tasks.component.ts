import {afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, input, OnInit, ViewChild} from '@angular/core';
import {CommonModule, Location} from '@angular/common';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {ActivatedRoute, ParamMap, Router, RouterLink} from '@angular/router';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {defer, distinctUntilChanged, interval, map, Observable, Subscription} from 'rxjs';
import {finalize} from 'rxjs/operators';
import {AlbumDto, ArtistDto, DiscoveryStatusDto, DiscoveryTaskDto, DiscoveryTaskPageDto, DiscoveryTaskResultFilter, DiscoveryTaskSummaryDto, DiscoveryTaskType, GenreDto, SongDto} from '../../../../domain/library.dto';
import {PageDto} from '../../../../domain/common.dto';
import {LoadingState} from '../../../../domain/common.model';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {LibraryService} from '../../../../service/library.service';
import {MobileScrollRestorationService} from '../../../../service/mobile/mobile-scroll-restoration.service';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {formatCompactDuration} from '../../../../utils/format.utils';
import {UnknownArtistPipe} from '../../../common/unknown-artist.pipe';
import {UnknownAlbumPipe} from '../../../common/unknown-album.pipe';
import {MobileNavigationState, readMobileNavigationState} from '../../mobile-navigation.model';

class DiscoveryTaskRow implements DiscoveryTaskSummaryDto {

  id!: string;
  creationDate!: string;
  updateDate: string | undefined;
  status!: DiscoveryTaskDto.Status;
  noResult!: boolean;
  type!: DiscoveryTaskType;
  duration: number | undefined;
  genre: GenreDto | undefined;
  artist: ArtistDto | undefined;
  album: AlbumDto | undefined;
  song: SongDto | undefined;
  target!: string;
  durationText!: string;

  constructor(task: DiscoveryTaskSummaryDto, translateService: TranslateService) {
    this.id = task.id;
    this.creationDate = task.creationDate;
    this.updateDate = task.updateDate;
    this.status = task.status;
    this.noResult = task.noResult;
    this.type = task.type;
    this.duration = task.duration;
    this.genre = task.genre;
    this.artist = task.artist;
    this.album = task.album;
    this.song = task.song;
    this.target = this.formatTarget(translateService);
    this.durationText = task.duration !== undefined ? formatCompactDuration(task.duration, translateService) : '—';
  }

  private formatTarget(translateService: TranslateService): string {
    if (this.type === DiscoveryTaskType.MUSICBRAINZ_ALBUM_DATA) {
      if (!this.album) {
        return translateService.instant('discoveryTasks.deletedAlbum');
      }
      const artist = this.artist?.name || translateService.instant('library.artist.unknownLabel');
      const album = this.album.name || translateService.instant('library.album.unknownLabel');
      return artist + ' - ' + album + (this.album.year ? ' (' + this.album.year + ')' : '');
    }
    if (!this.artist) {
      return translateService.instant('discoveryTasks.deletedArtist');
    }
    return this.artist.name || translateService.instant('library.artist.unknownLabel');
  }
}

export type DiscoveryTaskLoader = (result: DiscoveryTaskResultFilter | undefined, type: DiscoveryTaskType | undefined,
                                   pageIndex: number, pageSize: number) => Observable<DiscoveryTaskPageDto>;

@Component({
  imports: [
    TranslateModule, CommonModule, LoadingIndicatorComponent, ErrorIndicatorComponent,
    FormsModule, RouterLink, UnknownArtistPipe, UnknownAlbumPipe,
  ],
  selector: 'pony-mobile-discovery-tasks',
  templateUrl: './mobile-discovery-tasks.component.html',
  styleUrl: './mobile-discovery-tasks.component.scss',
})
export class MobileDiscoveryTasksComponent implements OnInit {

  readonly loadTasks = input.required<DiscoveryTaskLoader>();
  readonly startDiscoveryJob = input.required<() => Observable<DiscoveryStatusDto>>();
  readonly canStartDiscovery = input(true);
  readonly showAllTasks = input(true);

  protected readonly LoadingState = LoadingState;
  protected readonly TaskStatus = DiscoveryTaskDto.Status;
  protected readonly TaskResultFilter = DiscoveryTaskResultFilter;
  protected readonly taskTypes = Object.values(DiscoveryTaskType);
  protected loadingState = LoadingState.LOADING;
  protected taskResult: DiscoveryTaskResultFilter | undefined;
  protected taskType: DiscoveryTaskType | undefined;
  protected discoveryTasks: DiscoveryTaskRow[] = [];
  protected page: PageDto | undefined;
  protected discoveryEnabled: boolean | undefined;

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly libraryService = inject(LibraryService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly location = inject(Location);
  private readonly mobileScrollRestorationService = inject(MobileScrollRestorationService);
  @ViewChild('scroller', {static: true})
  private containerElement!: ElementRef<HTMLElement>;
  private startingDiscovery = false;
  private discoveryRunning = false;

  private pageToLoad: PageDto | undefined;
  private resetScrollOnLoad = false;
  private restoredOffset: number | undefined;
  private tasksSubscription: Subscription | undefined;
  private durationSubscription: Subscription | undefined;

  protected openTaskState(offset: number): MobileNavigationState {
    return {taskListOffset: offset};
  }

  ngOnInit(): void {
    const state = readMobileNavigationState(this.location.getState());
    let initialOffset = state.taskListOffset;
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(discoveryStatus => {
      this.discoveryEnabled = discoveryStatus?.discoveryEnabled;
      this.discoveryRunning = !!discoveryStatus?.progress;
    });
    this.libraryService.observeRefreshRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.loadPage(this.pageToLoad?.pageIndex ?? 0, this.pageToLoad?.pageSize ?? 30, false);
    });
    this.route.queryParamMap.pipe(
      map(params => ({
        result: this.getResultFilter(params),
        type: this.getTypeFilter(params),
        pageIndex: this.getPageIndex(params)
      })),
      distinctUntilChanged((first, second) =>
        first.result === second.result && first.type === second.type && first.pageIndex === second.pageIndex
      ),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(({result, type, pageIndex}) => {
      this.taskResult = result;
      this.taskType = type;
      this.restoredOffset = this.mobileScrollRestorationService.restoreOffset() ?? initialOffset;
      initialOffset = undefined;
      this.loadPage(pageIndex, this.pageToLoad?.pageSize ?? 30);
    });
  }

  private loadPage(pageIndex = 0, pageSize = 30, resetScroll = true) {
    this.pageToLoad = {pageIndex, pageSize, totalPages: this.page?.totalPages ?? 0};
    this.resetScrollOnLoad = this.resetScrollOnLoad || resetScroll;
    if (resetScroll) {
      this.loadingState = LoadingState.LOADING;
    }
    this.tasksSubscription?.unsubscribe();
    const loadTasks = this.loadTasks();
    this.tasksSubscription = loadTasks(this.taskResult, this.taskType, pageIndex, pageSize).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: page => {
        this.discoveryTasks = page.discoveryTasks.map(task => new DiscoveryTaskRow(task, this.translateService));
        this.scheduleDurationUpdate();
        this.page = this.pageToLoad = page;
        if (this.resetScrollOnLoad) {
          const offset = this.restoredOffset ?? 0;
          this.restoredOffset = undefined;
          this.resetScrollOnLoad = false;
          afterNextRender({
            write: () => { this.containerElement.nativeElement.scrollTop = offset; },
          }, {injector: this.injector});
        }
        this.loadingState = this.discoveryTasks.length > 0 ? LoadingState.LOADED : LoadingState.EMPTY;
      },
      error: () => this.loadingState = LoadingState.ERROR
    });
  }

  private scheduleDurationUpdate(): void {
    this.durationSubscription?.unsubscribe();
    this.durationSubscription = undefined;
    const startedTasks = this.discoveryTasks
      .filter(task => task.status === DiscoveryTaskDto.Status.STARTED)
      .map(task => ({task, initialDuration: task.duration}));
    if (startedTasks.length > 0) {
      const receivedAt = performance.now();
      this.durationSubscription = interval(1000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
        const elapsedSeconds = Math.floor((performance.now() - receivedAt) / 1000);
        for (const {task, initialDuration} of startedTasks) {
          if (initialDuration !== undefined) {
            task.duration = initialDuration + elapsedSeconds;
            task.durationText = formatCompactDuration(task.duration, this.translateService);
          }
        }
      });
    }
  }

  protected get startDiscoveryDisabled(): boolean {
    return this.discoveryEnabled !== true || this.startingDiscovery || this.discoveryRunning || !this.canStartDiscovery();
  }

  protected startDiscovery() {
    if (this.startDiscoveryDisabled) {
      return;
    }
    this.startingDiscovery = true;
    defer(this.startDiscoveryJob()).pipe(
      finalize(() => this.startingDiscovery = false),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => this.router.navigate(['/library/m/settings/discovery']),
      error: () => undefined
    });
  }

  protected saveScrollOffset(offset: number): void {
    this.mobileScrollRestorationService.saveOffset(offset);
  }

  protected applyResultFilter(result?: DiscoveryTaskResultFilter) {
    this.router.navigate([], {relativeTo: this.route, queryParamsHandling: 'merge', queryParams: {result: result ?? null, taskPage: null}});
  }

  protected applyTypeFilter(type?: DiscoveryTaskType) {
    this.router.navigate([], {relativeTo: this.route, queryParamsHandling: 'merge', queryParams: {type: type ?? null, taskPage: null}});
  }

  protected loadPreviousPage() {
    if (this.page && this.page.pageIndex > 0) {
      this.changePage(this.page.pageIndex - 1);
    }
  }

  protected loadNextPage() {
    if (this.page && this.page.pageIndex < this.page.totalPages - 1) {
      this.changePage(this.page.pageIndex + 1);
    }
  }

  private changePage(pageIndex: number): void {
    if (pageIndex === this.getPageIndex(this.route.snapshot.queryParamMap)) {
      this.loadPage(pageIndex, this.pageToLoad?.pageSize ?? 30);
      return;
    }
    this.router.navigate([], {
      relativeTo: this.route,
      queryParamsHandling: 'merge',
      queryParams: {taskPage: pageIndex ? pageIndex + 1 : null}
    });
  }

  private getPageIndex(params: ParamMap): number {
    const page = Number(params.get('taskPage'));
    return Number.isSafeInteger(page) && page > 0 ? page - 1 : 0;
  }

  private getResultFilter(params: ParamMap): DiscoveryTaskResultFilter | undefined {
    return Object.values(DiscoveryTaskResultFilter).find(result => result === params.get('result'));
  }

  private getTypeFilter(params: ParamMap): DiscoveryTaskType | undefined {
    return this.taskTypes.find(type => type === params.get('type'));
  }
}
