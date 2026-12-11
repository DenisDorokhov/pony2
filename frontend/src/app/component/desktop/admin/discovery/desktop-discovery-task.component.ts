import {Component, DestroyRef, inject, Input, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {CommonModule} from '@angular/common';
import {TranslateModule} from '@ngx-translate/core';
import {NgbActiveModal, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {Subscription} from 'rxjs';
import {Highlight} from 'ngx-highlightjs';
import FileSaver from 'file-saver';
import {AlbumDto, ArtistDto, DiscoveryTaskDto, DiscoveryTaskSummaryDto, DiscoveryTaskType} from '../../../../domain/library.dto';
import {Album, Artist} from '../../../../domain/library.model';
import {LoadingState} from '../../../../domain/common.model';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {LibraryService} from '../../../../service/library.service';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {DesktopJsonDetailsComponent} from '../../common/desktop-json-details.component';
import {UnknownArtistPipe} from '../../../common/unknown-artist.pipe';
import {UnknownAlbumPipe} from '../../../common/unknown-album.pipe';
import {formatFileSize} from '../../../../utils/format.utils';

const JSON_PREVIEW_LENGTH = 1000;
const JSON_DETAILS_MAX_LENGTH = 20_000;

@Component({
  imports: [TranslateModule, CommonModule, LoadingIndicatorComponent, ErrorIndicatorComponent, Highlight,
    UnknownArtistPipe, UnknownAlbumPipe],
  selector: 'pony-desktop-discovery-task',
  templateUrl: './desktop-discovery-task.component.html',
  styleUrls: ['./desktop-discovery-task.component.scss']
})
export class DesktopDiscoveryTaskComponent implements OnInit {

  @Input()
  discoveryTaskId!: string;

  @Input()
  taskSummary: DiscoveryTaskSummaryDto | undefined;

  protected readonly activeModal = inject(NgbActiveModal);
  protected readonly LoadingState = LoadingState;
  protected readonly TaskStatus = DiscoveryTaskDto.Status;
  protected readonly TaskType = DiscoveryTaskType;
  protected discoveryTask: DiscoveryTaskDto | undefined;
  protected loadingState = LoadingState.LOADING;

  protected resultPreview = '—';
  protected resultSize = '';
  protected rawRequestsPreview = '—';
  protected rawRequestsSize = '';
  protected rawResponsesPreview = '—';
  protected rawResponsesSize = '';

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly modal = inject(NgbModal);
  private readonly destroyRef = inject(DestroyRef);
  private taskSubscription: Subscription | undefined;
  private refreshSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.refreshSubscription = this.libraryService.observeRefreshRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadTask());
    this.loadTask();
  }

  private loadTask() {
    this.taskSubscription?.unsubscribe();
    this.taskSubscription = this.libraryDiscoveryService.getDiscoveryTask(this.discoveryTaskId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: task => {
        this.discoveryTask = task;
        this.resultPreview = this.createJsonPreview(task.result);
        this.resultSize = this.formatJsonSize(task.result);
        this.rawRequestsPreview = this.createJsonPreview(task.rawRequests);
        this.rawRequestsSize = this.formatJsonSize(task.rawRequests);
        this.rawResponsesPreview = this.createJsonPreview(task.rawResponses);
        this.rawResponsesSize = this.formatJsonSize(task.rawResponses);
        this.loadingState = LoadingState.LOADED;
        if (task.status !== DiscoveryTaskDto.Status.STARTED) {
          this.refreshSubscription?.unsubscribe();
        }
      },
      error: () => this.loadingState = LoadingState.ERROR
    });
  }

  private createJsonPreview(value: string | undefined): string {
    if (value == null) {
      return '—';
    }
    return value.length > JSON_PREVIEW_LENGTH ? value.slice(0, JSON_PREVIEW_LENGTH) + '…' : value;
  }

  private formatJsonSize(value: string | undefined): string {
    return formatFileSize(new Blob([value ?? '']).size);
  }

  protected goToArtist(artistDto: ArtistDto, event?: MouseEvent): void {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    const artist = new Artist(artistDto);
    this.libraryService.selectArtistAndMakeDefault(artist);
    this.libraryService.requestScrollToArtist(artist);
    this.modal.dismissAll();
  }

  protected goToAlbum(albumDto: AlbumDto, artistDto: ArtistDto, event?: MouseEvent): void {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    const album = new Album(albumDto, new Artist(artistDto));
    this.libraryService.selectArtistAndMakeDefault(album.artist);
    this.libraryService.requestScrollToAlbum(album);
    this.modal.dismissAll();
  }

  protected showDetails(value: string | undefined, title: string, field: string): void {
    if (value == null) {
      return;
    }
    if (value.length > JSON_DETAILS_MAX_LENGTH) {
      const file = new File([value], `discovery-task-${this.discoveryTaskId}-${field}.json`, {
        type: 'application/json;charset=utf-8'
      });
      FileSaver.saveAs(file);
      return;
    }
    const modalRef = this.modal.open(DesktopJsonDetailsComponent, {size: 'xl', scrollable: true});
    const details = modalRef.componentInstance as DesktopJsonDetailsComponent;
    details.title = title;
    details.value = value;
  }
}
