import {Directive, DestroyRef, ElementRef, inject, OnInit, Type, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CommonModule} from '@angular/common';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {NgbActiveModal, NgbDropdown, NgbDropdownItem, NgbDropdownMenu, NgbDropdownToggle, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {defer, interval, Observable, Subscription} from 'rxjs';
import {finalize, switchMap} from 'rxjs/operators';
import {AlbumDto, ArtistDto, DiscoveryStatusDto, DiscoveryTaskDto, DiscoveryTaskPageDto, DiscoveryTaskResultFilter, DiscoveryTaskSummaryDto, DiscoveryTaskType, GenreDto, SongDto} from '../../../../domain/library.dto';
import {Album, Artist} from '../../../../domain/library.model';
import {PageDto} from '../../../../domain/common.dto';
import {LoadingState} from '../../../../domain/common.model';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {LibraryService} from '../../../../service/library.service';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {formatCompactDuration} from '../../../../utils/format.utils';
import {DesktopDiscoveryTaskComponent} from './desktop-discovery-task.component';
import {UnknownArtistPipe} from '../../../common/unknown-artist.pipe';
import {UnknownAlbumPipe} from '../../../common/unknown-album.pipe';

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

export const DESKTOP_DISCOVERY_TASKS_IMPORTS = [
  TranslateModule, CommonModule, LoadingIndicatorComponent, ErrorIndicatorComponent,
  NgbDropdown, NgbDropdownToggle, NgbDropdownMenu, NgbDropdownItem, UnknownArtistPipe, UnknownAlbumPipe
];

@Directive()
export abstract class DesktopAbstractDiscoveryTasksComponent implements OnInit {

  protected readonly activeModal = inject(NgbActiveModal);

  protected readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  protected readonly modal = inject(NgbModal);
  protected readonly LoadingState = LoadingState;
  protected readonly TaskStatus = DiscoveryTaskDto.Status;
  protected readonly TaskResultFilter = DiscoveryTaskResultFilter;
  protected readonly taskTypes = Object.values(DiscoveryTaskType);

  protected abstract readonly titleKey: string;
  protected readonly allTasksComponent: Type<DesktopAbstractDiscoveryTasksComponent> | undefined = undefined;
  protected loadingState = LoadingState.LOADING;
  protected taskResult: DiscoveryTaskResultFilter | undefined;
  protected taskType: DiscoveryTaskType | undefined;
  protected discoveryTasks: DiscoveryTaskRow[] = [];
  protected page: PageDto | undefined;
  protected discoveryEnabled = true;

  private readonly libraryService = inject(LibraryService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  @ViewChild('scroller') private containerElement!: ElementRef;
  private startingDiscovery = false;
  private discoveryRunning = false;

  private pageToLoad: PageDto | undefined;
  private resetScrollOnLoad = false;
  private tasksSubscription: Subscription | undefined;
  private durationSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.libraryDiscoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(discoveryStatus => {
      this.discoveryEnabled = discoveryStatus?.discoveryEnabled !== false;
      this.discoveryRunning = !!discoveryStatus?.progress;
    });
    this.libraryService.observeRefreshRequest().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.loadPage(this.pageToLoad?.pageIndex ?? 0, this.pageToLoad?.pageSize ?? 30, false);
    });
    this.loadPage();
  }

  protected abstract loadTasks(pageIndex: number, pageSize: number): Observable<DiscoveryTaskPageDto>;

  private loadPage(pageIndex = 0, pageSize = 30, resetScroll = true) {
    this.pageToLoad = {pageIndex, pageSize, totalPages: this.page?.totalPages ?? 0};
    this.resetScrollOnLoad = this.resetScrollOnLoad || resetScroll;
    if (resetScroll) {
      this.loadingState = LoadingState.LOADING;
    }
    this.tasksSubscription?.unsubscribe();
    this.tasksSubscription = this.loadTasks(pageIndex, pageSize).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: page => {
        this.discoveryTasks = page.discoveryTasks.map(task => new DiscoveryTaskRow(task, this.translateService));
        this.scheduleDurationUpdate();
        this.page = this.pageToLoad = page;
        if (this.resetScrollOnLoad) {
          this.containerElement.nativeElement.scrollTop = 0;
          this.resetScrollOnLoad = false;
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
    return this.startingDiscovery || this.discoveryRunning || !this.hasDiscoveryTarget;
  }

  protected abstract get hasDiscoveryTarget(): boolean;

  protected startDiscovery() {
    if (this.startDiscoveryDisabled) {
      return;
    }
    this.startingDiscovery = true;
    defer(() => this.startDiscoveryJob()).pipe(
      finalize(() => this.startingDiscovery = false),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => this.onDiscoveryStarted(),
      error: () => undefined
    });
  }

  protected abstract startDiscoveryJob(): Observable<DiscoveryStatusDto>;

  protected onDiscoveryStarted(): void {
    this.activeModal.close();
  }

  protected applyResultFilter(result?: DiscoveryTaskResultFilter) {
    this.taskResult = result;
    this.loadPage(0, this.pageToLoad?.pageSize ?? 30);
  }

  protected applyTypeFilter(type?: DiscoveryTaskType) {
    this.taskType = type;
    this.loadPage(0, this.pageToLoad?.pageSize ?? 30);
  }

  protected loadPreviousPage() {
    if (this.page && this.page.pageIndex > 0) {
      this.loadPage(this.page.pageIndex - 1, this.page.pageSize);
    }
  }

  protected loadNextPage() {
    if (this.page && this.page.pageIndex < this.page.totalPages - 1) {
      this.loadPage(this.page.pageIndex + 1, this.page.pageSize);
    }
  }

  protected goToArtist(artistDto: ArtistDto, event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    const artist = new Artist(artistDto);
    this.libraryService.selectArtistAndMakeDefault(artist);
    this.libraryService.requestScrollToArtist(artist);
    this.modal.dismissAll();
  }

  protected goToAlbum(albumDto: AlbumDto, artistDto: ArtistDto, event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    const album = new Album(albumDto, new Artist(artistDto));
    this.libraryService.selectArtistAndMakeDefault(album.artist);
    this.libraryService.requestScrollToAlbum(album);
    this.modal.dismissAll();
  }

  protected showAllTasks() {
    if (this.allTasksComponent) {
      const modalRef = this.modal.open(this.allTasksComponent, {size: 'xl'});
      modalRef.closed.pipe(
        switchMap(() => modalRef.hidden),
        takeUntilDestroyed(this.destroyRef)
      ).subscribe(() => this.onDiscoveryStarted());
    }
  }

  protected showDetails(task: DiscoveryTaskSummaryDto) {
    const modalRef = this.modal.open(DesktopDiscoveryTaskComponent, {size: 'lg'});
    const component = modalRef.componentInstance as DesktopDiscoveryTaskComponent;
    component.discoveryTaskId = task.id;
    component.taskSummary = task;
  }
}
