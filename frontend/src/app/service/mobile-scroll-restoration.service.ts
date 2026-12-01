import {inject, Injectable} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationStart, Router} from '@angular/router';
import {filter} from 'rxjs';

@Injectable()
export class MobileScrollRestorationService {

  private readonly router = inject(Router);
  private readonly offsets = new Map<number, number>();
  private restoredOffset: number | undefined;

  constructor() {
    this.router.events.pipe(
      filter(event => event instanceof NavigationStart),
      takeUntilDestroyed(),
    ).subscribe(event => {
      const previous = this.router.lastSuccessfulNavigation();
      let offset: number | undefined;
      if (previous && event.url.split('#', 1)[0] === this.router.url.split('#', 1)[0]) {
        offset = this.offsets.get(previous.id);
      } else {
        offset = event.restoredState ? this.offsets.get(event.restoredState.navigationId) : undefined;
        this.restoredOffset = offset;
      }
      if (offset !== undefined) {
        this.offsets.set(event.id, offset);
      }
    });
  }

  restoreOffset(): number | undefined {
    const offset = this.restoredOffset;
    this.restoredOffset = undefined;
    return offset;
  }

  saveOffset(offset: number): void {
    const id = this.router.lastSuccessfulNavigation()?.id;
    if (id !== undefined) {
      this.offsets.set(id, offset);
    }
  }
}
