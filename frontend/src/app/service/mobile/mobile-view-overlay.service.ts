import {Location} from '@angular/common';
import {computed, DestroyRef, inject, Injectable, signal} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, Router, UrlTree} from '@angular/router';
import {filter, firstValueFrom, map, Subject, takeUntil} from 'rxjs';
import {
  MobileNavigationExtras, MobileNavigationState, MobilePanelId, readMobileNavigationState
} from '../../component/mobile/mobile-navigation.model';

@Injectable()
export class MobileViewOverlayService {

  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly panels = signal<{fragment: string; isScreen: boolean; closing: boolean}[]>([]);
  private readonly dialogsHidden = new Subject<void>();
  private readonly followingLink = signal(false);
  readonly linkNavigationPending = this.followingLink.asReadonly();
  readonly restoringBrowserReload = computed(() => {
    const navigation = this.router.lastSuccessfulNavigation();
    if (navigation?.previousNavigation !== null || navigation.trigger !== 'imperative') {
      return false;
    }
    const pageLoad = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return pageLoad?.type === 'reload';
  });
  private readonly fragments = computed(() => this.router.lastSuccessfulNavigation()?.finalUrl?.fragment?.split('/') ?? []);
  private readonly availableFragments = computed(() => {
    if (this.linkNavigationPending()) {
      // Keep the source screen visible while its dialogs close and the router captures the outgoing view.
      return this.panels().filter(panel => panel.isScreen).map(panel => panel.fragment);
    }
    const fragments = this.fragments();
    const panels = this.panels();
    // Open nested panels in order and wait for a replaced panel's closing animation.
    const changed = panels.findIndex((panel, index) => panel.closing || panel.fragment !== fragments[index]);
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
      const previousDepth = readMobileNavigationState(previous?.extras.state).mobileOverlayDepth ?? 0;
      // Back from a refreshed song menu can land on the panel that is already visible.
      if (!this.historyMovePending && navigation?.trigger === 'popstate' && previous?.finalUrl &&
        previousDepth > this.historyDepth &&
        this.router.serializeUrl(previous.finalUrl).startsWith(event.urlAfterRedirects + '/') &&
        visible > 0 && visible <= this.fragments().length) {
        this.close();
      }
    });
  }

  has(name: MobilePanelId, itemId?: string): boolean {
    return this.availableFragments().includes(this.panelFragment(name, itemId));
  }

  private panelFragment(name: MobilePanelId, itemId?: string): string {
    return itemId === undefined ? name : `${name}-${itemId}`;
  }

  isOpen(name: MobilePanelId, itemId?: string): boolean {
    const fragment = this.panelFragment(name, itemId);
    return this.panels().some(panel => panel.fragment === fragment);
  }

  dialogOpened(name: MobilePanelId, itemId?: string): void {
    this.registerPanel(this.panelFragment(name, itemId), false);
  }

  screenOpened(name: MobilePanelId): void {
    this.registerPanel(name, true);
  }

  private registerPanel(fragment: string, isScreen: boolean): void {
    this.panels.update(panels => [...panels, {fragment, isScreen, closing: false}]);
  }

  panelClosing(name: MobilePanelId, itemId?: string): void {
    const fragment = this.panelFragment(name, itemId);
    this.panels.update(panels => panels.map(panel => panel.fragment === fragment ? {...panel, closing: true} : panel));
  }

  panelHidden(name: MobilePanelId, itemId?: string): void {
    const fragment = this.panelFragment(name, itemId);
    this.panels.update(panels => panels.filter(panel => panel.fragment !== fragment));
    if (!this.hasOpenDialogs()) {
      this.dialogsHidden.next();
    }
  }

  private hasOpenDialogs(): boolean {
    return this.panels().some(panel => !panel.isScreen);
  }

  async show(name: MobilePanelId, itemId?: string): Promise<boolean> {
    if (this.historyMovePending || this.router.currentNavigation()) {
      return false;
    }
    const url = this.router.parseUrl(this.router.url);
    const fragments = this.fragments().slice(0, this.panels().length);
    if (fragments.length < this.fragments().length && !await this.closeTo(fragments.length, true)) {
      return false;
    }
    fragments.push(this.panelFragment(name, itemId));
    return this.navigateToFragment(url, fragments, this.historyDepth + 1);
  }

  replace(name: MobilePanelId): void {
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
    if (!await this.goBack(Math.min(steps, depth)) || this.destroyRef.destroyed) {
      return false;
    }
    if (steps > depth) {
      return this.navigateToFragment(this.router.parseUrl(this.router.url), fragments.slice(0, remaining), 0, replaceUrl);
    }
    return true;
  }

  async followLink(event: MouseEvent, commands: unknown[], extras?: MobileNavigationExtras): Promise<void> {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    if (this.historyMovePending || this.linkNavigationPending() || this.router.currentNavigation()) {
      return;
    }
    this.followingLink.set(true);
    try {
      if (!await this.goBack(this.historyDepth) || this.destroyRef.destroyed) {
        return;
      }

      const target = this.router.createUrlTree(commands);
      const changesScreen = !this.router.isActive(target, {
        paths: 'exact',
        queryParams: 'ignored',
        matrixParams: 'ignored',
        fragment: 'ignored',
      });
      if (changesScreen && this.hasOpenDialogs()) {
        const nextNavigation = this.router.events.pipe(
          filter(event => event instanceof NavigationStart || event instanceof NavigationSkipped),
        );
        const hidden = await firstValueFrom(this.dialogsHidden.pipe(
          map(() => true), takeUntil(nextNavigation), takeUntilDestroyed(this.destroyRef),
        ), {defaultValue: false});
        if (!hidden) {
          return;
        }
      }
      if (!this.destroyRef.destroyed && !this.router.currentNavigation()) {
        await this.navigate(target, extras);
      }
    } finally {
      this.followingLink.set(false);
    }
  }

  private async goBack(depth: number): Promise<boolean> {
    if (!depth) {
      return true;
    }
    const destination = this.router.parseUrl(this.router.url);
    destination.fragment = this.fragments().slice(0, -depth).join('/') || null;
    this.historyMovePending = true;
    const navigation = firstValueFrom(this.router.events.pipe(
      filter(event => event instanceof NavigationEnd || event instanceof NavigationCancel ||
        event instanceof NavigationSkipped || event instanceof NavigationError),
      takeUntilDestroyed(this.destroyRef),
    ), {defaultValue: undefined});
    this.location.historyGo(-depth);
    const end = await navigation;
    this.historyMovePending = false;
    return end instanceof NavigationEnd && this.router.lastSuccessfulNavigation()?.trigger === 'popstate' &&
      end.urlAfterRedirects === this.router.serializeUrl(destination);
  }

  private get historyDepth(): number {
    const depth = readMobileNavigationState(this.router.lastSuccessfulNavigation()?.extras.state).mobileOverlayDepth;
    const count = this.fragments().length;
    return depth !== undefined && depth <= count ? depth : 0;
  }

  private async navigateToFragment(url: UrlTree, fragments: string[], depth: number, replaceUrl = false): Promise<boolean> {
    if (this.historyMovePending || this.router.currentNavigation()) {
      return false;
    }
    url.fragment = fragments.length ? fragments.join('/') : null;
    const state: MobileNavigationState = {...this.router.lastSuccessfulNavigation()?.extras.state, mobileOverlayDepth: depth};
    return this.navigate(url, {replaceUrl, state});
  }

  private navigate(url: UrlTree, {initialData, state, replaceUrl}: MobileNavigationExtras = {}): Promise<boolean> {
    const path = this.router.serializeUrl(url);
    if (!replaceUrl && !url.fragment && this.location.path() === path && this.location.path(true) !== path) {
      // The router compares paths without the current fragment and would replace the anchored entry.
      this.location.go(path, '', this.location.getState());
    }
    return this.router.navigateByUrl(url, {info: initialData, state, replaceUrl});
  }
}
