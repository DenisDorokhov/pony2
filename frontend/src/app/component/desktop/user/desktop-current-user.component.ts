import {Component, DestroyRef, inject, OnInit, output} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {NgbActiveModal, NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {ErrorContainerComponent} from '../../common/error-container.component';
import {FormBuilder, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {LoadingState} from '../../../domain/common.model';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {CurrentUserUpdateCommandDto, UserDto} from '../../../domain/user.dto';
import {ErrorDto} from '../../../domain/common.dto';
import {UserService} from '../../../service/user.service';
import {AuthenticationService} from '../../../service/authentication.service';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {NotificationService} from '../../../service/notification.service';
import {DesktopOpenSubsonicApiKeyComponent} from './desktop-open-subsonic-api-key.component';

@Component({
  imports: [TranslateModule, ErrorContainerComponent, ReactiveFormsModule, LoadingIndicatorComponent, ErrorIndicatorComponent],
  selector: 'pony-desktop-current-user',
  templateUrl: './desktop-current-user.component.html',
  styleUrls: ['./desktop-current-user.component.scss'],
  host: {'[class.profile-page]': '!activeModal'},
})
export class DesktopCurrentUserComponent implements OnInit {

  readonly saved = output<void>();
  readonly apiKeyGenerated = output<string>();

  protected readonly activeModal = inject(NgbActiveModal, {optional: true});
  protected LoadingState = LoadingState;

  protected user!: UserDto;

  protected form: FormGroup;
  protected error: ErrorDto | undefined;
  protected loadingState = LoadingState.LOADING;

  private readonly formBuilder = inject(FormBuilder);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly userService = inject(UserService);
  private readonly notificationService = inject(NotificationService);
  private readonly translateService = inject(TranslateService);
  private readonly modal = inject(NgbModal);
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
      next: user => {
        this.loadingState = LoadingState.LOADED;
        if (this.activeModal) {
          this.activeModal.close(user);
        } else {
          this.saved.emit();
        }
      },
      error: error => {
        this.error = error;
        this.loadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
      }
    });
  }

  protected generateOpenSubsonicApiKey() {
    this.userService.generateCurrentUserOpenSubsonicApiKey().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: apiKey => {
        if (this.activeModal) {
          const modalRef = this.modal.open(DesktopOpenSubsonicApiKeyComponent, {size: '400px'});
          const desktopOpenSubsonicApiKeyComponent: DesktopOpenSubsonicApiKeyComponent = modalRef.componentInstance;
          desktopOpenSubsonicApiKeyComponent.apiKey = apiKey.value;
        } else {
          this.apiKeyGenerated.emit(apiKey.value);
        }
      },
      error: () => {
        this.notificationService.error(
          this.translateService.instant('notification.generateApiKeyTitle'),
          this.translateService.instant('notification.generateApiKeyErrorText')
        );
      }
    });
  }
}
