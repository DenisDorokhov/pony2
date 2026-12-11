import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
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
export class DesktopHistoryComponent implements OnInit {

  protected readonly activeModal = inject(NgbActiveModal);
  protected readonly LoadingState = LoadingState;

  protected readonly rowHeight = DesktopLargeSongComponent.HEIGHT;
  protected readonly viewPortPadding = 16;

  protected loadingState: LoadingState = LoadingState.LOADING;
  protected playbackHistory: PlaybackHistory | undefined;
  protected selectedIndex = -1;
  protected lastPlaybackEvent: PlaybackEvent | undefined;

  private readonly playbackHistoryService = inject(PlaybackHistoryService);
  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.playbackHistoryService.getHistory().subscribe({
      next: playbackHistory => {
        this.loadingState = LoadingState.LOADED;
        this.playbackHistory = playbackHistory;
      },
      error: () => this.loadingState = LoadingState.ERROR
    });
    this.playbackService.observePlaybackEvent()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(playbackEvent => this.lastPlaybackEvent = playbackEvent);
  }

  protected onSongDoubleClick(index: number) {
    this.switchQueue(index);
  }

  private switchQueue(index: number) {
    this.playbackService.switchQueue(this.collectSongs(), index);
  }

  private collectSongs(): Song[] {
    return this.playbackHistory!.songs.map(next => next.song);
  }

  protected switchQueueTail(index: number) {
    this.playbackService.switchListQueueTail(this.collectSongs(), index);
  }

  protected selectIndex(i: number) {
    this.selectedIndex = i;
  }

  protected onPlaybackClick(index: number) {
    const playlistSong = this.playbackHistory!.songs[index];
    if (playlistSong.song.id === this.lastPlaybackEvent?.song?.id) {
      this.playbackService.playOrPause();
    } else {
      this.switchQueue(index);
    }
  }

  protected goToSong(song: Song) {
    this.libraryService.selectArtistAndMakeDefault(song.album.artist);
    this.libraryService.selectSong(song);
    this.libraryService.requestScrollToSong(song);
    this.activeModal.close();
  }

  protected formatTimeDifference(song: PlaybackHistorySong) {
    const difference = new Date().getTime() / 1000 - song.creationDate.getTime() / 1000;
    return formatTimeDifference(difference, this.translateService);
  }
}
