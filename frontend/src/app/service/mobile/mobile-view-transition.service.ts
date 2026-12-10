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
    let historyDelta = 0;
    if (navigation?.trigger === 'popstate') {
      const currentPosition = this.currentEntry.mobileHistoryPosition;
      const nextPosition = nextEntry.mobileHistoryPosition;
      // History entries created before view transitions have no known direction.
      if (currentPosition === undefined || nextPosition === undefined) {
        return undefined;
      }
      historyDelta = nextPosition - currentPosition;
    }
    const goingBack = historyDelta < 0;
    // The tab or back control describes only the step that created its history entry.
    const singleStep = Math.abs(historyDelta) <= 1;
    const state = goingBack ? this.currentEntry : nextEntry;
    const sameTab = source.mobileTab === target.mobileTab;
    if ((singleStep && state.mobileTabNavigation) ||
      (!sameTab && source.path.length <= 1 && target.path.length <= 1)) {
      return 'mobile-tab-fade';
    }
    if (source.sectionOrder !== undefined && target.sectionOrder !== undefined && source.sectionOrder !== target.sectionOrder) {
      return source.sectionOrder < target.sectionOrder ? 'mobile-tab-forward' : 'mobile-tab-back';
    }

    if (singleStep && state.mobileTransitionBack) {
      return goingBack ? 'mobile-screen-forward' : 'mobile-screen-back';
    }
    if (this.isParentScreen(target, source)) {
      return 'mobile-screen-back';
    }
    if (this.isParentScreen(source, target)) {
      return 'mobile-screen-forward';
    }
    return goingBack ? 'mobile-screen-back' : 'mobile-screen-forward';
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
    return {path, mobileTab: data?.mobileTab, parentSection: data?.parentSection, sectionOrder: page ? data?.sectionOrder : 0};
  }

  private isMobileRoute(root: ActivatedRouteSnapshot): boolean {
    const path = root.firstChild?.routeConfig?.path;
    return path === 'library/m' || path === 'server' || path === 'install' || path === 'login';
  }

  private isPathPrefix(prefix: string[], path: string[]): boolean {
    return prefix.length <= path.length && prefix.every((segment, index) => segment === path[index]);
  }
}
