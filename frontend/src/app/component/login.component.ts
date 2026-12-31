import {Component, DestroyRef, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormBuilder, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {ErrorDto} from '../domain/common.dto';
import {LoadingState} from '../domain/common.model';
import {AuthenticationService, Credentials} from '../service/authentication.service';
import {Router, RouterLink} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {ErrorComponent} from './common/error.component';
import {mergeMap, tap} from 'rxjs/operators';
import {InitializerService} from '../service/initializer.service';
import {ThemeService} from '../service/theme.service';
import {ponyActivity} from '../service/native/plugin/pony-activity.plugin';
import {NativeServerConnectionService} from '../service/native/native-server-connection.service';
import {isAndroid, isNative} from '../utils/platform.utils';

@Component({
    imports: [ReactiveFormsModule, TranslateModule, ErrorComponent, RouterLink],
    selector: 'pony-login',
    templateUrl: './login.component.html',
    styleUrl: './login.component.scss'
})
export class LoginComponent {

  protected readonly themeService = inject(ThemeService);
  protected readonly LoadingState = LoadingState;
  protected readonly isNative = isNative;
  protected readonly serverOrigin = inject(NativeServerConnectionService, {optional: true})?.origin;

  protected loginForm: FormGroup;
  protected error: ErrorDto | undefined;
  protected loadingState = LoadingState.EMPTY;

  private readonly authenticationService = inject(AuthenticationService);
  private readonly initializerService = inject(InitializerService);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.loginForm = this.formBuilder.group({
      email: '',
      password: '',
    });
  }

  protected login() {
    this.loadingState = LoadingState.LOADING;
    const credentials = this.loginForm.value as Credentials;
    this.loginForm.disable();
    this.authenticationService.authenticate(credentials).pipe(
      takeUntilDestroyed(this.destroyRef),
      tap(user => console.info(`User ${user.email} has been authenticated.`)),
      mergeMap(() => this.initializerService.initLibrary()),
    ).subscribe({
      next: async () => {
        this.loginForm.enable();
        this.loadingState = LoadingState.LOADED;
        this.error = undefined;
        const navigated = await this.router.navigate(['/library'], {replaceUrl: true});
        if (navigated && isAndroid()) {
          ponyActivity.clearNavigationHistory().catch(error => console.warn('Could not clear Android navigation history.', error));
        }
      },
      error: (error: ErrorDto) => {
        this.error = error;
        this.loginForm.enable();
        this.loadingState = LoadingState.ERROR;
      }
    });
  }
}
