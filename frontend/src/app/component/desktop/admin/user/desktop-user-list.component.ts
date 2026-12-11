import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {NgbActiveModal, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {UserDto, UserPageDto} from '../../../../domain/user.dto';
import {CommonModule} from '@angular/common';
import {UserService} from '../../../../service/user.service';
import {LoadingState} from '../../../../domain/common.model';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {DesktopUserComponent} from './desktop-user.component';
import {AuthenticationService} from '../../../../service/authentication.service';
import {NotificationService} from '../../../../service/notification.service';
import {Subscription} from 'rxjs';

@Component({
    imports: [TranslateModule, CommonModule, ErrorIndicatorComponent, LoadingIndicatorComponent],
    selector: 'pony-desktop-user-list',
    templateUrl: './desktop-user-list.component.html',
    styleUrls: ['./desktop-user-list.component.scss']
})
export class DesktopUserListComponent implements OnInit {

  protected readonly activeModal = inject(NgbActiveModal);
  protected readonly authenticationService = inject(AuthenticationService);
  protected LoadingState = LoadingState;
  protected UserRole = UserDto.Role;

  protected loadingState: LoadingState = LoadingState.LOADING;

  protected users: UserDto[] = [];
  protected page: UserPageDto | undefined;
  protected emptyRowCount = 5;

  private readonly userService = inject(UserService);
  private readonly modal = inject(NgbModal);
  private readonly translateService = inject(TranslateService);
  private readonly notificationService = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private pageSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.loadPage();
  }

  private loadPage(pageIndex = 0, pageSize = 5) {
    this.pageSubscription?.unsubscribe();
    this.pageSubscription = this.userService.getAllUsers(pageIndex, pageSize).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: userPage => {
        this.users = userPage.users;
        this.page = userPage;
        this.emptyRowCount = Math.max(0, 5 - this.users.length);
        this.loadingState = LoadingState.LOADED;
      },
      error: () => {
        this.loadingState = LoadingState.ERROR;
      }
    });
  }

  protected loadPreviousPage() {
    if (this.page && this.page.pageIndex > 0) {
      this.loadPage(this.page.pageIndex - 1);
    }
  }

  protected loadNextPage() {
    if (this.page && this.page.pageIndex < (this.page.totalPages - 1)) {
      this.loadPage(this.page.pageIndex + 1);
    }
  }

  protected createUser() {
    this.modal.open(DesktopUserComponent).closed.subscribe(user => {
      if (user) {
        this.loadPage();
      }
    });
  }

  protected editUser(user: UserDto) {
    const modalRef = this.modal.open(DesktopUserComponent);
    const desktopUserComponent: DesktopUserComponent = modalRef.componentInstance;
    desktopUserComponent.user = user;
    modalRef.closed.subscribe(user => {
      if (user) {
        this.loadPage();
        if (user.id === this.authenticationService.currentUser!.id) {
          this.authenticationService.authenticate().subscribe();
        }
      }
    });
  }

  protected deleteUser(user: UserDto) {
    if (window.confirm(this.translateService.instant('userList.deletionConfirmation'))) {
      this.loadingState = LoadingState.LOADING;
      this.userService.deleteUser(user.id).subscribe({
        next: () => {
          this.loadingState = LoadingState.LOADED;
          this.loadPage();
        },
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
