import {Location} from '@angular/common';
import {inject, Injectable} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationEnd, NavigationSkipped, NavigationSkippedCode, NavigationStart, Router} from '@angular/router';
import {Subject} from 'rxjs';
import {readMobileNavigationState} from '../../component/mobile/mobile-navigation.model';

@Injectable()
export class MobileScrollRestorationService {

  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly offsets = new Map<number, number>();
  private readonly revisitedOffsets = new Subject<number>();
  readonly revisitedHistoryOffset = this.revisitedOffsets.asObservable();
  private restoredOffset: number | undefined;
  private skippedHistoryEntryId: number | undefined;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart) {
        this.prepareRestoration(event);
      } else if (event instanceof NavigationEnd) {
        this.skippedHistoryEntryId = undefined;
      } else if (event instanceof NavigationSkipped && event.code === NavigationSkippedCode.IgnoredSameUrlNavigation &&
        this.router.currentNavigation()?.trigger === 'popstate') {
        this.restoreRevisitedEntry();
      }
    });
  }

  private prepareRestoration(event: NavigationStart): void {
    const previousId = this.skippedHistoryEntryId ?? this.router.lastSuccessfulNavigation()?.id;
    let offset: number | undefined;
    if (previousId !== undefined && event.url.split('#', 1)[0] === this.router.url.split('#', 1)[0]) {
      offset = this.offsets.get(previousId);
    } else {
      const restoredId = readMobileNavigationState(event.restoredState).navigationId;
      offset = restoredId === undefined ? undefined : this.offsets.get(restoredId);
      this.restoredOffset = offset;
    }
    if (offset !== undefined) {
      this.offsets.set(event.id, offset);
    }
  }

  private restoreRevisitedEntry(): void {
    // A rapid history traversal can revisit the displayed URL while its previous entry is still rendered.
    const id = readMobileNavigationState(this.location.getState()).navigationId;
    if (id === undefined) {
      return;
    }
    this.skippedHistoryEntryId = id;
    const offset = this.offsets.get(id);
    if (offset !== undefined) {
      this.revisitedOffsets.next(offset);
    }
  }

  restoreOffset(): number | undefined {
    const offset = this.restoredOffset;
    this.restoredOffset = undefined;
    return offset;
  }

  saveOffset(offset: number): void {
    const id = this.skippedHistoryEntryId ?? this.router.lastSuccessfulNavigation()?.id;
    if (id !== undefined) {
      this.offsets.set(id, offset);
    }
  }
}
