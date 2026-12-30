import {AfterViewInit, Component, DestroyRef, ElementRef, EventEmitter, inject, Input, NgZone, OnDestroy, Output, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {EMPTY, fromEvent, Observable, Subscription} from 'rxjs';
import {filter, switchMap, take} from 'rxjs/operators';
import {TranslateModule} from '@ngx-translate/core';

enum ImageLoaderComponentState {
  EMPTY, PENDING, LOADING, ERROR, LOADED
}

@Component({
  imports: [TranslateModule],
  selector: 'pony-image-loader',
  templateUrl: './image-loader.component.html',
  styleUrls: ['./image-loader.component.scss'],
  host: {
    '[class.is-rounded]': 'rounded',
    '[class.is-fitted]': 'fit'
  }
})
export class ImageLoaderComponent implements AfterViewInit, OnDestroy {

  @Input()
  showNewIndicator = false;

  @Input()
  rounded = false;

  @Input()
  fit = false;

  @Output() imageLoad = new EventEmitter<HTMLImageElement>();
  @Output() imageError = new EventEmitter<void>();

  protected readonly State = ImageLoaderComponentState;

  protected state: ImageLoaderComponentState = ImageLoaderComponentState.EMPTY;
  protected animate = true;

  private readonly ngZone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  private static LOADED_URLS = new Set<string>();
  @ViewChild('container') private containerElement?: ElementRef<HTMLElement>;

  private _url: string | undefined;

  private scroller: HTMLElement | undefined;

  private intersectionSubscription: Subscription | undefined;
  private intersectionRetryTimeout: ReturnType<typeof setTimeout> | undefined;
  private foregroundRetrySubscription: Subscription | undefined;

  @Input()
  get url(): string | undefined {
    return this._url;
  }

  set url(url: string | undefined) {
    if (this._url !== url) {
      this.foregroundRetrySubscription?.unsubscribe();
      this._url = url;
      this.animate = !url || !ImageLoaderComponent.LOADED_URLS.has(url);
      this.state = url ? ImageLoaderComponentState.PENDING : ImageLoaderComponentState.EMPTY;
      this.subscribeToIntersections();
    }
  }

  ngAfterViewInit(): void {
    this.scroller = this.findScroller();
    this.subscribeToIntersections();
    // Fix for a bug of intersection not detected during application bootstrap.
    this.intersectionRetryTimeout = setTimeout(() => {
      if (this.state === ImageLoaderComponentState.PENDING) {
        this.subscribeToIntersections();
      }
    }, 50);
  }

  private subscribeToIntersections() {
    this.intersectionSubscription?.unsubscribe();
    if (!this.containerElement || this.state !== ImageLoaderComponentState.PENDING) {
      return;
    }
    this.ngZone.runOutsideAngular(() => {
      this.intersectionSubscription = this.createIntersectionObservable({
        root: this.scroller,
        rootMargin: '0px',
        threshold: 0.001
      }).pipe(
        filter(entry => entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0),
        takeUntilDestroyed(this.destroyRef)
      ).subscribe(() => this.startLoading());
    });
    if (!this.animate) {
      // Check recycled rows after layout updates but before the observer can leave a blank frame.
      queueMicrotask(() => {
        if (!this.destroyRef.destroyed && this.state === ImageLoaderComponentState.PENDING && !this.animate && this.isVisible()) {
          this.startLoading();
        }
      });
    }
  }

  private isVisible(): boolean {
    const rect = this.containerElement!.nativeElement.getBoundingClientRect();
    const bounds = this.scroller?.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 &&
      rect.bottom > (bounds?.top ?? 0) && rect.top < (bounds?.bottom ?? window.innerHeight) &&
      rect.right > (bounds?.left ?? 0) && rect.left < (bounds?.right ?? window.innerWidth);
  }

  private findScroller(): HTMLElement | undefined {
    let currentParent = this.containerElement!.nativeElement.parentElement;
    while (currentParent) {
      if (currentParent.hasAttribute('data-pony-image-loader-scroller')) {
        return currentParent;
      } else {
        currentParent = currentParent.parentElement;
      }
    }
    return undefined;
  }

  private createIntersectionObservable(intersectionOptions: IntersectionObserverInit): Observable<IntersectionObserverEntry> {
    return new Observable(subscriber => {
      const intersectionObserver = new IntersectionObserver(
        (entries) => subscriber.next(entries[0]),
        intersectionOptions
      );
      intersectionObserver.observe(this.containerElement!.nativeElement);
      return () => {
        intersectionObserver.disconnect();
      };
    });
  }

  private startLoading() {
    this.ngZone.run(() => {
      this.state = ImageLoaderComponentState.LOADING;
      this.intersectionSubscription?.unsubscribe();
      this.intersectionSubscription = undefined;
    });
  }

  ngOnDestroy(): void {
    clearTimeout(this.intersectionRetryTimeout);
  }

  protected onLoaded(image: HTMLImageElement) {
    this.state = ImageLoaderComponentState.LOADED;
    ImageLoaderComponent.LOADED_URLS.add(this._url!);
    this.imageLoad.emit(image);
  }

  protected onError() {
    this.state = ImageLoaderComponentState.ERROR;
    this.foregroundRetrySubscription = fromEvent(document, 'visibilitychange').pipe(
      switchMap(() => document.hidden
        ? EMPTY
        : this.createIntersectionObservable({root: null}).pipe(take(1))),
      filter(entry => entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0),
      take(1),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.startLoading());
    this.imageError.emit();
  }

  protected onAnimationEnd() {
    this.animate = false;
  }
}
