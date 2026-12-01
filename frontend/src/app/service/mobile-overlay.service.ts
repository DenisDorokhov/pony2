import {Location} from '@angular/common';
import {computed, DestroyRef, inject, Injectable, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationEnd, NavigationExtras, Router, UrlTree} from '@angular/router';
import {filter, firstValueFrom} from 'rxjs';

@Injectable()
export class MobileOverlayService {

  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly panels = signal<{name: string; closing: boolean}[]>([]);
  private readonly fragments = computed(() => this.router.lastSuccessfulNavigation()?.finalUrl?.fragment?.split('/') ?? []);
  private readonly availableFragments = computed(() => {
    const fragments = this.fragments();
    const panels = this.panels();
    // Open nested panels in order and wait for a replaced panel's closing animation.
    const changed = panels.findIndex((panel, index) => panel.closing || panel.name !== fragments[index]);
    return fragments.slice(0, changed < 0 ? panels.length + 1 : changed);
  });
  private historyMovePending = false;

  constructor() {
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe(event => {
      const navigation = this.router.lastSuccessfulNavigation();
      const previous = navigation?.previousNavigation;
      const visible = this.panels().length;
      // Back from a refreshed song menu can land on the panel that is already visible.
      if (!this.historyMovePending && navigation?.trigger === 'popstate' && previous?.finalUrl &&
        previous.extras.state?.['mobileOverlayDepth'] > this.historyDepth &&
        this.router.serializeUrl(previous.finalUrl).startsWith(event.urlAfterRedirects + '/') &&
        visible > 0 && visible <= this.fragments().length) {
        this.close();
      } else {
        this.historyMovePending = false;
      }
    });
  }

  has(name: string, canOpen = true): boolean {
    return this.availableFragments().includes(name) && (canOpen || this.panels().some(panel => panel.name === name));
  }

  panelOpened(name: string): void {
    this.panels.update(panels => [...panels, {name, closing: false}]);
  }

  panelClosing(name: string): void {
    this.panels.update(panels => panels.map(panel => panel.name === name ? {name, closing: true} : panel));
  }

  panelHidden(name: string): void {
    this.panels.update(panels => panels.filter(panel => panel.name !== name));
  }

  async show(name: string): Promise<boolean> {
    if (this.historyMovePending || this.router.currentNavigation()) {
      return false;
    }
    const url = this.router.parseUrl(this.router.url);
    const fragments = this.fragments().slice(0, this.panels().length);
    if (fragments.length < this.fragments().length && !await this.closeTo(fragments.length, true)) {
      return false;
    }
    fragments.push(name);
    return this.navigateToFragment(url, fragments, this.historyDepth + 1);
  }

  replace(name: string): void {
    const url = this.router.parseUrl(this.router.url);
    const fragments = [...this.fragments()];
    if (fragments.length) {
      fragments[fragments.length - 1] = name;
      this.navigateToFragment(url, fragments, this.historyDepth, true);
    }
  }

  close(count = 1): void {
    if (this.historyMovePending || this.destroyRef.destroyed) {
      return;
    }
    const remaining = Math.min(this.fragments().length, this.panels().length) - count;
    if (remaining >= 0) {
      this.closeTo(remaining);
    }
  }

  private async closeTo(remaining: number, replaceUrl = false): Promise<boolean> {
    const fragments = this.fragments();
    const steps = fragments.length - remaining;
    const depth = this.historyDepth;
    await this.goBack(Math.min(steps, depth));
    if (this.destroyRef.destroyed) {
      return false;
    }
    if (steps > depth) {
      return this.navigateToFragment(this.router.parseUrl(this.router.url), fragments.slice(0, remaining), 0, replaceUrl);
    }
    return true;
  }

  async followLink(event: MouseEvent, commands: unknown[], extras?: NavigationExtras): Promise<void> {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    if (this.historyMovePending) {
      return;
    }
    await this.goBack(this.historyDepth);
    if (!this.destroyRef.destroyed) {
      await this.navigate(this.router.createUrlTree(commands), extras);
    }
  }

  private async goBack(depth: number): Promise<void> {
    if (depth > 0) {
      this.historyMovePending = true;
      const navigation = firstValueFrom(this.router.events.pipe(
        filter(event => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      ), {defaultValue: undefined});
      this.location.historyGo(-depth);
      await navigation;
    }
  }

  private get historyDepth(): number {
    const depth = this.router.lastSuccessfulNavigation()?.extras.state?.['mobileOverlayDepth'];
    const count = this.fragments().length;
    return typeof depth === 'number' && Number.isInteger(depth) && depth >= 0 && depth <= count ? depth : 0;
  }

  private async navigateToFragment(url: UrlTree, fragments: string[], depth: number, replaceUrl = false): Promise<boolean> {
    if (this.historyMovePending || this.router.currentNavigation()) {
      return false;
    }
    url.fragment = fragments.length ? fragments.join('/') : null;
    return this.navigate(url, {
      replaceUrl,
      state: {...this.router.lastSuccessfulNavigation()?.extras.state, mobileOverlayDepth: depth},
    });
  }

  private navigate(url: UrlTree, extras?: NavigationExtras): Promise<boolean> {
    const path = this.router.serializeUrl(url);
    if (!extras?.replaceUrl && !url.fragment && this.location.path() === path && this.location.path(true) !== path) {
      // The router compares paths without the current fragment and would replace the anchored entry.
      this.location.go(path, '', this.location.getState());
    }
    return this.router.navigateByUrl(url, extras);
  }
}
