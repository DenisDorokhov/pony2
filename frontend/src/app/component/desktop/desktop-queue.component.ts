import {
  afterNextRender,
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  inject,
  Injector,
  OnDestroy,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {NgbActiveModal, NgbDropdown} from '@ng-bootstrap/ng-bootstrap';
import {PlaybackService} from '../../service/playback.service';
import {fromEvent} from 'rxjs';
import {Song} from '../../domain/library.model';
import {LibraryService} from '../../service/library.service';
import {NoContentIndicatorComponent} from '../common/no-content-indicator.component';
import {CdkDrag, CdkDragDrop, CdkDragStart, CdkDropList} from '@angular/cdk/drag-drop';
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollableElement, CdkVirtualScrollViewport} from '@angular/cdk/scrolling';
import {formatDuration} from '../../utils/format.utils';
import {PlaybackEvent} from '../../service/audio-player.service';
import {isMobileBrowser} from '../../utils/mobile.utils';
import {DesktopLargeSongComponent} from './song/desktop-large-song.component';

@Component({
  imports: [
    TranslateModule,
    NoContentIndicatorComponent,
    CdkDropList,
    CdkDrag,
    CdkVirtualScrollableElement,
    CdkVirtualScrollViewport,
    CdkVirtualForOf,
    DesktopLargeSongComponent,
    CdkFixedSizeVirtualScroll
  ],
  selector: 'pony-desktop-queue',
  templateUrl: './desktop-queue.component.html',
  styleUrls: ['./desktop-queue.component.scss']
})
export class DesktopQueueComponent implements OnInit, OnDestroy, AfterViewInit {

  protected readonly activeModal = inject(NgbActiveModal);
  protected readonly rowHeight = DesktopLargeSongComponent.HEIGHT;
  protected readonly viewPortPadding = 16;

  protected queue: Song[] = [];
  protected currentSongIndex = -1;
  protected currentSongShown = false;
  protected selectedIndex = -1;
  protected duration: string | undefined;
  protected dragEnabled = true;

  private readonly playbackService = inject(PlaybackService);
  private readonly libraryService = inject(LibraryService);
  private readonly translateService = inject(TranslateService);
  private readonly injector = inject(Injector);
  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private lastPlaybackEvent: PlaybackEvent | undefined;
  @ViewChild(CdkVirtualScrollViewport) private viewPort!: CdkVirtualScrollViewport;
  @ViewChildren(NgbDropdown) private optionsDropDowns!: QueryList<NgbDropdown>;

  private resumeScrollFrame: number | undefined;
  private dragFromIndex: number | undefined;

  ngOnDestroy(): void {
    if (this.resumeScrollFrame !== undefined) {
      cancelAnimationFrame(this.resumeScrollFrame);
    }
  }

  ngOnInit(): void {
    this.dragEnabled = !isMobileBrowser();
    this.playbackService.observeQueue()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(queue => {
        this.queue = queue;
        this.duration = formatDuration(queue.reduce((result: number, song: Song) => result + song.duration, 0), this.translateService, 'compact');
        if (this.viewPort) {
          this.viewPort.checkViewportSize();
          this.checkIfCurrentSongShown();
        }
      });
    this.playbackService.observePlaybackEvent()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(playbackEvent => this.lastPlaybackEvent = playbackEvent);
    this.playbackService.observeCurrentSong()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.currentSongIndex = this.playbackService.currentSongIndex;
        this.checkIfCurrentSongShown();
      });
  }

  ngAfterViewInit(): void {
    fromEvent(window.document.body, 'wheel').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() =>
      this.closeOptionsDropDowns());
    fromEvent(window.document.body, 'touchstart').pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() =>
      this.closeOptionsDropDowns());
    afterNextRender(() => {
      this.scrollToCurrentSong();
      this.changeDetectorRef.markForCheck();
    }, {injector: this.injector});
  }

  private closeOptionsDropDowns() {
    this.optionsDropDowns.toArray().forEach(dropDown => {
      dropDown.close();
    });
  }

  protected showCurrentSong(): void {
    if (this.resumeScrollFrame !== undefined || this.playbackService.currentSongIndex < 0) {
      return;
    }
    const scroller = this.viewPort.scrollable.getElementRef().nativeElement;
    scroller.classList.add('scroll-paused');
    // Let the browser render with overflow disabled so it stops the active fling.
    this.resumeScrollFrame = requestAnimationFrame(() => {
      this.resumeScrollFrame = requestAnimationFrame(() => {
        this.resumeScrollFrame = undefined;
        scroller.classList.remove('scroll-paused');
        this.scrollToCurrentSong();
      });
    });
  }

  private scrollToCurrentSong(): void {
    const index = this.playbackService.currentSongIndex;
    if (index >= 0) {
      this.selectedIndex = index;
      const viewportHeight = this.viewPort.scrollable.measureViewportSize('vertical');
      const offset = (index + 0.5) * this.rowHeight + this.viewPortPadding - viewportHeight / 2;
      this.viewPort.scrollToOffset(offset);
      this.viewPort.checkViewportSize();
    }
    this.checkIfCurrentSongShown();
  }

  private checkIfCurrentSongShown(): void {
    if (!this.viewPort) {
      return;
    }
    const index = this.playbackService.currentSongIndex;
    const rowTop = index * this.rowHeight + this.viewPortPadding;
    const offset = this.viewPort.measureScrollOffset('top');
    this.currentSongShown = index >= 0 && index < this.queue.length &&
      rowTop + this.rowHeight > offset && rowTop < offset + this.viewPort.getViewportSize();
  }

  protected playSongOnDoubleClick(index: number) {
    this.playbackService.play(index);
  }

  protected onSongKeyDown(event: KeyboardEvent, index: number): void {
    if (event.key !== 'Enter' || event.altKey ||
      (event.target instanceof Element && event.target.closest('button'))) {
      return;
    }
    event.preventDefault();
    this.selectIndex(index);
    this.playbackService.play(index);
  }

  protected goToSong(song: Song) {
    this.libraryService.selectArtistAndMakeDefault(song.album.artist);
    this.libraryService.selectSong(song);
    this.libraryService.requestScrollToSong(song);
    this.activeModal.close();
  }

  protected removeSong(index: number) {
    this.playbackService.removeFromQueue(index);
    this.currentSongIndex = this.playbackService.currentSongIndex;
    if (this.selectedIndex === index) {
      this.selectedIndex = -1;
    }
  }

  protected onDropListDropped(event: CdkDragDrop<any, any>) {
    const toIndex = this.dragFromIndex! - event.previousIndex + event.currentIndex;
    this.playbackService.moveInQueue(this.dragFromIndex!, toIndex);
    this.currentSongIndex = this.playbackService.currentSongIndex;
    this.dragFromIndex = undefined;
    this.selectedIndex = toIndex;
  }

  protected onDragStarted(event: CdkDragStart) {
    this.dragFromIndex = this.resolveDragItemIndex(event.source.element.nativeElement.id);
  }

  private resolveDragItemIndex(id: string): number {
    return Number(id.replaceAll('queueSong_', ''));
  }

  protected onWheel(event: WheelEvent) {
    if (this.dragFromIndex !== undefined) {
      event.preventDefault();
    }
  }

  protected onTouchmove(event: TouchEvent) {
    if (this.dragFromIndex !== undefined) {
      event.preventDefault();
    }
  }

  protected onScroll() {
    this.checkIfCurrentSongShown();
  }

  protected selectIndex(i: number) {
    this.selectedIndex = i;
  }

  protected onPlaybackClick(i: number) {
    if (this.currentSongIndex === i) {
      this.playbackService.playOrPause();
    } else {
      this.playbackService.play(i);
    }
  }

  protected switchQueue(index: number) {
    this.playbackService.switchListQueueTail(this.queue, index);
  }
}
