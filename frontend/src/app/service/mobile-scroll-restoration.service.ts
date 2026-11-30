import {inject, Injectable} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationStart, Router} from '@angular/router';
import {filter} from 'rxjs';

@Injectable()
export class MobileScrollRestorationService {

  private readonly router = inject(Router);
  private readonly offsets = new Map<number, number>();
  private restoredNavigationId: number | undefined;

  constructor() {
    this.router.events.pipe(
      filter(event => event instanceof NavigationStart),
      takeUntilDestroyed(),
    ).subscribe(event => this.restoredNavigationId = event.restoredState?.navigationId);
  }

  restoreOffset(): number | undefined {
    const restoredId = this.restoredNavigationId;
    this.restoredNavigationId = undefined;
    if (restoredId !== undefined) {
      const offset = this.offsets.get(restoredId);
      if (offset !== undefined) {
        this.saveOffset(offset);
      }
      return offset;
    }
    return undefined;
  }

  saveOffset(offset: number): void {
    const id = this.router.lastSuccessfulNavigation()?.id;
    if (id !== undefined) {
      this.offsets.set(id, offset);
    }
  }
}
