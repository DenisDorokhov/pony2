import {Location} from '@angular/common';
import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormBuilder, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {Router} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {ErrorDto} from '../../../domain/common.dto';
import {LoadingState} from '../../../domain/common.model';
import {CurrentUserUpdateCommandDto, UserDto} from '../../../domain/user.dto';
import {AuthenticationService} from '../../../service/authentication.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {NotificationService} from '../../../service/notification.service';
import {UserService} from '../../../service/user.service';
import {ErrorContainerComponent} from '../../common/error-container.component';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {MobileBackHeaderComponent} from '../mobile-back-header.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobileOpenSubsonicApiKeyComponent} from './mobile-open-subsonic-api-key.component';
import {MobilePanelId, readMobileNavigationState} from '../mobile-navigation.model';

@Component({
  imports: [
    ErrorContainerComponent, ErrorIndicatorComponent, LoadingIndicatorComponent, MobileBackHeaderComponent,
    MobileOpenSubsonicApiKeyComponent, MobilePanelDirective, ReactiveFormsModule, TranslateModule,
  ],
  selector: 'pony-mobile-profile',
  templateUrl: './mobile-profile.component.html',
  styleUrl: './mobile-profile.component.scss',
})
export class MobileProfileComponent implements OnInit {

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected apiKey: string | undefined;

  protected LoadingState = LoadingState;

  protected user!: UserDto;

  protected form: FormGroup;
  protected error: ErrorDto | undefined;
  protected loadingState = LoadingState.LOADING;

  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly formBuilder = inject(FormBuilder);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly userService = inject(UserService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.form = this.formBuilder.group({
      name: '',
      email: '',
      oldPassword: '',
      newPassword: '',
      repeatNewPassword: '',
    });
  }

  ngOnInit(): void {
    this.authenticationService.authenticate().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: user => {
        this.user = user;
        this.form.controls['name'].setValue(this.user.name);
        this.form.controls['email'].setValue(this.user.email);
        this.loadingState = LoadingState.LOADED;
      },
      error: () => {
        this.loadingState = LoadingState.ERROR;
      }
    });
  }

  protected save() {
    const formValue = this.form.value;
    const command: CurrentUserUpdateCommandDto = {
      name: formValue.name,
      email: formValue.email,
      oldPassword: formValue.oldPassword,
      newPassword: formValue.newPassword === '' ? undefined : formValue.newPassword,
      repeatNewPassword: formValue.repeatNewPassword === '' ? undefined : formValue.repeatNewPassword,
    };
    this.loadingState = LoadingState.LOADING;
    this.userService.updateCurrentUser(command).subscribe({
      next: () => {
        if (!this.destroyRef.destroyed) {
          this.loadingState = LoadingState.LOADED;
          this.returnToSettings();
        }
      },
      error: error => {
        this.error = error;
        this.loadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
      }
    });
  }

  private returnToSettings(): void {
    this.authenticationService.authenticate().subscribe();
    const state = readMobileNavigationState(this.location.getState());
    if (state.returnToSettings) {
      this.location.back();
    } else {
      this.router.navigate(['/library/m/settings'], {replaceUrl: true});
    }
  }

  protected generateOpenSubsonicApiKey() {
    this.userService.generateCurrentUserOpenSubsonicApiKey().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: apiKey => {
        this.showApiKey(apiKey.value);
      },
      error: () => {
        this.notificationService.error(
          this.translateService.instant('notification.generateApiKeyTitle'),
          this.translateService.instant('notification.generateApiKeyErrorText')
        );
      }
    });
  }

  private showApiKey(apiKey: string): void {
    this.apiKey = apiKey;
    this.mobileViewOverlayService.show(MobilePanelId.API_KEY);
  }
}
