import {Component, DestroyRef, inject, Input, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule} from '@ngx-translate/core';
import {Subscription} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {PlaybackHistory} from '../../../domain/library.model';
import {PlaybackHistoryService} from '../../../service/playback-history.service';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobileSongListComponent} from './mobile-song-list.component';

@Component({
  imports: [ErrorIndicatorComponent, LoadingIndicatorComponent, MobileSongListComponent, NoContentIndicatorComponent, TranslateModule],
  selector: 'pony-mobile-history',
  templateUrl: './mobile-history.component.html',
  styles: ':host { display: flex; flex-direction: column; min-width: 0; min-height: 0; }',
})
export class MobileHistoryComponent implements OnInit {

  private readonly playbackHistoryService = inject(PlaybackHistoryService);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild(MobileSongListComponent, {static: true}) private songList!: MobileSongListComponent;

  private historyRequest: Subscription | undefined;
  private scrollOffset = 0;
  private _active = false;

  protected readonly LoadingState = LoadingState;
  protected loadingState = LoadingState.LOADING;
  protected playbackHistory: PlaybackHistory | undefined;

  @Input()
  get active(): boolean {
    return this._active;
  }

  set active(active: boolean) {
    this._active = active;
    if (active && this.songList) {
      this.loadHistory();
    } else if (!active) {
      this.historyRequest?.unsubscribe();
    }
  }

  ngOnInit(): void {
    if (this.active && !this.historyRequest) {
      this.loadHistory();
    }
  }

  protected rememberScroll(offset: number): void {
    if (this.active && this.loadingState === LoadingState.LOADED) {
      this.scrollOffset = offset;
    }
  }

  private loadHistory(): void {
    this.loadingState = LoadingState.LOADING;
    this.historyRequest = this.playbackHistoryService.getHistory().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: history => {
        this.playbackHistory = history;
        this.loadingState = history.songs.length ? LoadingState.LOADED : LoadingState.EMPTY;
        this.songList.restoreOffset(this.scrollOffset);
      },
      error: () => {
        this.playbackHistory = undefined;
        this.loadingState = LoadingState.ERROR;
      },
    });
  }
}
