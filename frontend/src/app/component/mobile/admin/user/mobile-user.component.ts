import {DatePipe, Location} from '@angular/common';
import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormBuilder, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {ActivatedRoute, Router} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {catchError, EMPTY, Observable, of, switchMap} from 'rxjs';
import {ErrorDto} from '../../../../domain/common.dto';
import {LoadingState} from '../../../../domain/common.model';
import {UserCreateCommandDto, UserDto, UserUpdateCommandDto} from '../../../../domain/user.dto';
import {AuthenticationService} from '../../../../service/authentication.service';
import {UserService} from '../../../../service/user.service';
import {ErrorContainerComponent} from '../../../common/error-container.component';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';
import {MobileNavigationState, readMobileNavigationState} from '../../mobile-navigation.model';

@Component({
  imports: [
    MobileBackHeaderComponent, DatePipe, TranslateModule, ReactiveFormsModule, ErrorContainerComponent, ErrorIndicatorComponent,
    LoadingIndicatorComponent,
  ],
  selector: 'pony-mobile-user',
  templateUrl: './mobile-user.component.html',
  styleUrl: './mobile-user.component.scss',
})
export class MobileUserComponent implements OnInit {

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly formBuilder = inject(FormBuilder);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly userService = inject(UserService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly LoadingState = LoadingState;
  protected readonly UserDto = UserDto;
  protected titleKey = 'user.createHeader';
  protected backState: MobileNavigationState | undefined;
  protected loadingState = LoadingState.LOADING;
  protected user: UserDto | undefined;
  protected form: FormGroup | undefined;
  protected error: ErrorDto | undefined;

  ngOnInit(): void {
    this.route.paramMap.pipe(
      switchMap(params => {
        const state = readMobileNavigationState(this.location.getState());
        this.backState = state.returnToUsers && state.userListOffset !== undefined ? {userListOffset: state.userListOffset} : undefined;
        this.loadingState = LoadingState.LOADING;
        this.form = undefined;
        this.error = undefined;
        const userId = params.get('userId');
        this.titleKey = userId ? 'user.editHeader' : 'user.createHeader';
        const request: Observable<UserDto | undefined> = userId ? this.userService.getUserById(userId) : of(undefined);
        return request.pipe(
          catchError(() => {
            this.loadingState = LoadingState.ERROR;
            return EMPTY;
          }),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(user => {
      this.user = user;
      this.form = this.formBuilder.group({
        id: user?.id ?? undefined,
        name: user?.name ?? '',
        email: user?.email ?? '',
        role: user?.role ?? UserDto.Role.USER,
        password: '',
        repeatPassword: '',
        newPassword: '',
        repeatNewPassword: '',
      });
      if (user && user.id === this.authenticationService.currentUser?.id) {
        this.form.controls['role'].disable();
      }
      this.loadingState = LoadingState.LOADED;
    });
  }

  protected save(): void {
    if (!this.form || this.loadingState === LoadingState.LOADING) {
      return;
    }
    const formValue = this.form.value;
    let observable: Observable<UserDto>;
    if (this.user) {
      const command: UserUpdateCommandDto = {
        id: formValue.id,
        name: formValue.name,
        email: formValue.email,
        newPassword: formValue.newPassword === '' ? undefined : formValue.newPassword,
        repeatNewPassword: formValue.repeatNewPassword === '' ? undefined : formValue.repeatNewPassword,
        role: formValue.role ?? this.user.role
      };
      observable = this.userService.updateUser(command);
    } else {
      const command: UserCreateCommandDto = {
        name: formValue.name,
        email: formValue.email,
        password: formValue.password,
        repeatPassword: formValue.repeatPassword === '' ? undefined : formValue.repeatPassword,
        role: formValue.role
      };
      observable = this.userService.createUser(command);
    }
    this.loadingState = LoadingState.LOADING;
    observable.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: user => {
        this.loadingState = LoadingState.LOADED;
        if (user.id === this.authenticationService.currentUser?.id) {
          this.authenticationService.authenticate().subscribe();
        }
        this.returnToUsers();
      },
      error: error => {
        this.error = error;
        this.loadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
      }
    });
  }

  protected returnToUsers(): void {
    const state = readMobileNavigationState(this.location.getState());
    if (state.returnToUsers) {
      this.location.back();
    } else {
      this.router.navigate(['/library/m/settings/users'], {queryParamsHandling: 'preserve', replaceUrl: true});
    }
  }
}
