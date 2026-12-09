import {Component, inject, OnDestroy, OnInit} from '@angular/core';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {NgbActiveModal, NgbDropdownModule} from '@ng-bootstrap/ng-bootstrap';
import {PlaybackHistory, PlaybackHistorySong, Song} from '../../domain/library.model';
import {LoadingState} from '../../domain/common.model';
import {ErrorIndicatorComponent} from '../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../common/loading-indicator.component';
import {PlaybackHistoryService} from '../../service/playback-history.service';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {DesktopLargeSongComponent} from './song/desktop-large-song.component';
import {NoContentIndicatorComponent} from '../common/no-content-indicator.component';
import {LibraryService} from '../../service/library.service';
import {PlaybackEvent} from '../../service/audio-player.service';
import {PlaybackService} from '../../service/playback.service';
import {Subscription} from 'rxjs';
import {formatTimeDifference} from '../../utils/format.utils';

@Component({
  imports: [
    TranslateModule,
    NgbDropdownModule,
    ErrorIndicatorComponent,
    LoadingIndicatorComponent,
    CdkFixedSizeVirtualScroll,
    CdkVirtualScrollableElement,
    CdkVirtualScrollViewport,
    NoContentIndicatorComponent,
    CdkVirtualForOf,
    DesktopLargeSongComponent
  ],
  selector: 'pony-desktop-history',
  templateUrl: './desktop-history.component.html',
  styleUrls: ['./desktop-history.component.scss']
})
export class DesktopHistoryComponent implements OnInit, OnDestroy {

  readonly activeModal = inject(NgbActiveModal);

  private readonly playbackHistoryService = inject(PlaybackHistoryService);
  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly translateService = inject(TranslateService);

  readonly LoadingState = LoadingState;

  readonly rowHeight = DesktopLargeSongComponent.HEIGHT;
  readonly viewPortPadding = 16;

  loadingState: LoadingState = LoadingState.LOADING;
  playbackHistory: PlaybackHistory | undefined;
  selectedIndex = -1;
  lastPlaybackEvent: PlaybackEvent | undefined;

  private subscriptions: Subscription[] = [];

  ngOnDestroy(): void {
    this.subscriptions.forEach(subscription => subscription.unsubscribe());
  }

  ngOnInit(): void {
    this.playbackHistoryService.getHistory().subscribe({
      next: playbackHistory => {
        this.loadingState = LoadingState.LOADED;
        this.playbackHistory = playbackHistory;
      },
      error: () => this.loadingState = LoadingState.ERROR
    });
    this.subscriptions.push(this.playbackService.observePlaybackEvent()
      .subscribe(playbackEvent => this.lastPlaybackEvent = playbackEvent));
  }

  onSongDoubleClick(index: number) {
    this.switchQueue(index);
  }

  private switchQueue(index: number) {
    this.playbackService.switchQueue(this.collectSongs(), index);
  }

  private collectSongs(): Song[] {
    return this.playbackHistory!.songs.map(next => next.song);
  }

  switchQueueTail(index: number) {
    this.playbackService.switchListQueueTail(this.collectSongs(), index);
  }

  selectIndex(i: number) {
    this.selectedIndex = i;
  }

  onPlaybackClick(index: number) {
    const playlistSong = this.playbackHistory!.songs[index];
    if (playlistSong.song.id === this.lastPlaybackEvent?.song?.id) {
      this.playbackService.playOrPause();
    } else {
      this.switchQueue(index);
    }
  }

  goToSong(song: Song) {
    this.libraryService.selectArtistAndMakeDefault(song.album.artist);
    this.libraryService.selectSong(song);
    this.libraryService.requestScrollToSong(song);
    this.activeModal.close();
  }

  formatTimeDifference(song: PlaybackHistorySong) {
    const difference = new Date().getTime() / 1000 - song.creationDate.getTime() / 1000;
    return formatTimeDifference(difference, this.translateService);
  }
}
