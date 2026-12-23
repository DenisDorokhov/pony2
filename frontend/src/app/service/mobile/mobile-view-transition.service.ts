import {inject, Injectable} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {
  ActivatedRouteSnapshot, Navigation, NavigationEnd, NavigationSkipped, NavigationSkippedCode, Router, RoutesRecognized, ViewTransitionInfo
} from '@angular/router';
import {MobileLibraryRouteData, MobileNavigationState, readMobileNavigationState} from '../../component/mobile/mobile-navigation.model';
import {isPhoneBrowser} from '../../utils/mobile.utils';
import {isAndroid} from '../../utils/platform.utils';

interface LibraryScreen extends MobileLibraryRouteData {
  path: string[];
}

@Injectable({providedIn: 'root'})
export class MobileViewTransitionService {

  private readonly router = inject(Router);
  private currentEntry: MobileNavigationState = {};

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      const navigation = this.router.currentNavigation();
      if (!navigation) {
        return;
      }
      if (event instanceof RoutesRecognized) {
        this.setHistoryPosition(navigation);
      } else if (event instanceof NavigationEnd || (event instanceof NavigationSkipped &&
        event.code === NavigationSkippedCode.IgnoredSameUrlNavigation && navigation.trigger === 'popstate')) {
        // Different history entries can display the same URL.
        this.currentEntry = readMobileNavigationState(navigation.extras.state);
      }
    });
  }

  private setHistoryPosition(navigation: Navigation): void {
    const extras = navigation.extras;
    if (navigation.trigger === 'popstate' ||
      (!navigation.previousNavigation && readMobileNavigationState(extras.state).mobileHistoryPosition !== undefined)) {
      return;
    }
    const position = this.currentEntry.mobileHistoryPosition ?? 0;
    const pushesEntry = !extras.replaceUrl && !extras.skipLocationChange;
    extras.state = {...extras.state, mobileHistoryPosition: pushesEntry ? position + 1 : position};
  }

  onViewTransitionCreated({transition, from, to}: ViewTransitionInfo): void {
    const type = this.transitionType(from, to);
    if (!type || !transition.types) {
      transition.skipTransition();
      return;
    }
    transition.types.add('mobile-navigation');
    transition.types.add(type);
  }

  private transitionType(from: ActivatedRouteSnapshot, to: ActivatedRouteSnapshot): string | undefined {
    if (!this.isMobileRoute(from) || !this.isMobileRoute(to)) {
      return undefined;
    }
    const source = this.libraryScreen(from);
    const target = this.libraryScreen(to);
    if (!source || !target) {
      const changesPage = from.firstChild?.routeConfig !== to.firstChild?.routeConfig;
      const usesMobileView = source !== undefined || target !== undefined || isAndroid() || isPhoneBrowser();
      return changesPage && usesMobileView ? 'mobile-entry-fade' : undefined;
    }

    if (this.isPathPrefix(source.path, target.path) && source.path.length === target.path.length) {
      return undefined;
    }
    const navigation = this.router.currentNavigation();
    const nextEntry = readMobileNavigationState(navigation?.extras.state);
    // The closing panel provides the animation only when following its link, not on Back or Forward.
    if (navigation?.trigger === 'imperative' && nextEntry.mobileOverlayNavigation) {
      return undefined;
    }
    if (source.path.length <= 1 && target.path.length <= 1) {
      return 'mobile-tab-fade';
    }

    if (navigation?.trigger === 'popstate') {
      const currentPosition = this.currentEntry.mobileHistoryPosition;
      const nextPosition = nextEntry.mobileHistoryPosition;
      if (currentPosition === undefined || nextPosition === undefined || currentPosition === nextPosition) {
        return undefined;
      }
      // A bottom tab tap is recorded on the newer of two adjacent history entries.
      const delta = nextPosition - currentPosition;
      const newerEntry = delta < 0 ? this.currentEntry : nextEntry;
      if (Math.abs(delta) === 1 && newerEntry.mobileTabNavigation) {
        return 'mobile-tab-fade';
      }
      return delta < 0 ? 'mobile-screen-back' : 'mobile-screen-forward';
    }

    if (nextEntry.mobileTabNavigation) {
      return 'mobile-tab-fade';
    }
    return nextEntry.mobileTransitionBack || this.isParentScreen(target, source) ? 'mobile-screen-back' : 'mobile-screen-forward';
  }

  private isParentScreen(parent: LibraryScreen, child: LibraryScreen): boolean {
    return (parent.mobileTab === child.mobileTab && this.isPathPrefix(parent.path, child.path)) ||
      (child.parentSection !== undefined && child.parentSection === parent.path[0]);
  }

  private libraryScreen(root: ActivatedRouteSnapshot): LibraryScreen | undefined {
    const library = root.firstChild;
    if (library?.routeConfig?.path !== 'library/m') {
      return undefined;
    }

    const page = library.firstChild?.firstChild;
    const path: string[] = [];
    for (let route = page; route; route = route.firstChild) {
      path.push(...route.url.map(segment => segment.path));
    }
    const data: MobileLibraryRouteData | undefined = page?.routeConfig?.data;
    return {path, ...data};
  }

  private isMobileRoute(root: ActivatedRouteSnapshot): boolean {
    const path = root.firstChild?.routeConfig?.path;
    return path === 'library/m' || path === 'server' || path === 'install' || path === 'login';
  }

  private isPathPrefix(prefix: string[], path: string[]): boolean {
    return prefix.length <= path.length && prefix.every((segment, index) => segment === path[index]);
  }
}
