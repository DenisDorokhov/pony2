import {Location} from '@angular/common';
import {afterNextRender, Component, DestroyRef, ElementRef, inject, Injector, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, ParamMap, Router, RouterLink} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {distinctUntilChanged, map, Subscription} from 'rxjs';
import {LoadingState} from '../../../../domain/common.model';
import {UserDto, UserPageDto} from '../../../../domain/user.dto';
import {AuthenticationService} from '../../../../service/authentication.service';
import {MobileScrollRestorationService} from '../../../../service/mobile/mobile-scroll-restoration.service';
import {NotificationService} from '../../../../service/notification.service';
import {UserService} from '../../../../service/user.service';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';
import {MobileNavigationState, readMobileNavigationState} from '../../mobile-navigation.model';

@Component({
  imports: [MobileBackHeaderComponent, TranslateModule, RouterLink, ErrorIndicatorComponent, LoadingIndicatorComponent],
  selector: 'pony-mobile-user-list',
  templateUrl: './mobile-user-list.component.html',
  styleUrl: './mobile-user-list.component.scss',
  host: {'(scroll)': 'rememberScroll()'},
})
export class MobileUserListComponent implements OnInit {

  protected readonly authenticationService = inject(AuthenticationService);
  private readonly userService = inject(UserService);
  private readonly translateService = inject(TranslateService);
  private readonly notificationService = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly mobileScrollRestorationService = inject(MobileScrollRestorationService);

  protected readonly LoadingState = LoadingState;
  protected readonly UserRole = UserDto.Role;

  protected loadingState = LoadingState.LOADING;
  protected users: UserDto[] = [];
  protected page: UserPageDto | undefined;
  protected readonly scroller = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private pageSubscription: Subscription | undefined;

  protected openUserState(offset: number): MobileNavigationState {
    return {returnToUsers: true, userListOffset: offset};
  }

  ngOnInit(): void {
    const state = readMobileNavigationState(this.location.getState());
    let initialOffset = state.userListOffset;

    this.route.queryParamMap.pipe(
      map(params => this.getPageIndex(params)),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(pageIndex => {
      const offset = this.mobileScrollRestorationService.restoreOffset() ?? initialOffset;
      initialOffset = undefined;
      this.loadPage(pageIndex, offset);
    });
  }

  protected rememberScroll(): void {
    this.mobileScrollRestorationService.saveOffset(this.scroller.scrollTop);
  }

  private loadPage(pageIndex: number, scrollOffset = 0): void {
    this.loadingState = LoadingState.LOADING;
    this.pageSubscription?.unsubscribe();
    this.pageSubscription = this.userService.getAllUsers(pageIndex, 5).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: userPage => {
        if (pageIndex > 0 && pageIndex >= userPage.totalPages) {
          this.changePage(Math.max(0, userPage.totalPages - 1), true);
          return;
        }
        this.users = userPage.users;
        this.page = userPage;
        this.loadingState = LoadingState.LOADED;
        afterNextRender({
          write: () => { this.scroller.scrollTop = scrollOffset; },
        }, {injector: this.injector});
      },
      error: () => {
        this.loadingState = LoadingState.ERROR;
      }
    });
  }

  protected loadPreviousPage(): void {
    if (this.page && this.page.pageIndex > 0) {
      this.changePage(this.page.pageIndex - 1);
    }
  }

  protected loadNextPage(): void {
    if (this.page && this.page.pageIndex < (this.page.totalPages - 1)) {
      this.changePage(this.page.pageIndex + 1);
    }
  }

  private changePage(pageIndex: number, replaceUrl = false): void {
    if (pageIndex === this.getPageIndex(this.route.snapshot.queryParamMap)) {
      this.loadPage(pageIndex);
      return;
    }
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {page: pageIndex ? pageIndex + 1 : null},
      queryParamsHandling: 'merge',
      replaceUrl,
    });
  }

  private getPageIndex(params: ParamMap): number {
    const page = Number(params.get('page'));
    return Number.isSafeInteger(page) && page > 0 ? page - 1 : 0;
  }

  protected deleteUser(user: UserDto): void {
    if (this.loadingState !== LoadingState.LOADED || this.authenticationService.currentUser?.id === user.id) {
      return;
    }
    if (window.confirm(this.translateService.instant('userList.deletionConfirmation'))) {
      this.loadingState = LoadingState.LOADING;
      this.userService.deleteUser(user.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: () => this.changePage(0, true),
        error: () => {
          this.loadingState = LoadingState.LOADED;
          this.notificationService.error(
            this.translateService.instant('userList.userDeletionNotificationTitle'),
            this.translateService.instant('userList.userDeletionNotificationFailed'),
          );
        }
      });
    }
  }
}
