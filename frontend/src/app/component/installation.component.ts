import {Component, DestroyRef, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormArray, FormBuilder, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {ErrorDto} from '../domain/common.dto';
import {InstallationService} from '../service/installation.service';
import {Router, RouterLink} from '@angular/router';
import {InstallationCommandDto} from '../domain/installation.dto';
import {ErrorComponent} from './common/error.component';
import {ErrorContainerComponent} from './common/error-container.component';
import {TranslateModule} from '@ngx-translate/core';
import {AutoFocusDirective} from './common/auto-focus.directive';
import {catchError, EMPTY, mergeMap} from 'rxjs';
import {AuthenticationService, Credentials} from '../service/authentication.service';
import {ThemeService} from '../service/theme.service';
import {ServerConnectionService} from '../service/native/server-connection.service';
import {InitializerService} from '../service/initializer.service';
import {isNative} from '../utils/platform.utils';

@Component({
  imports: [ReactiveFormsModule, RouterLink, TranslateModule, AutoFocusDirective, ErrorComponent, ErrorContainerComponent],
  selector: 'pony-installation',
  templateUrl: './installation.component.html',
  styleUrl: './installation.component.scss'
})
export class InstallationComponent {

  private readonly installationService = inject(InstallationService);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly initializerService = inject(InitializerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly router = inject(Router);

  protected readonly themeService = inject(ThemeService);
  protected readonly serverOrigin = inject(ServerConnectionService, {optional: true})?.origin;
  protected readonly isNative = isNative;

  form: FormGroup;
  error: ErrorDto | undefined;

  get libraryFolders(): FormArray {
    return this.form.get('libraryFolders') as FormArray;
  }

  constructor() {
    this.form = this.formBuilder.group({
      installationSecret: '',
      libraryFolders: this.formBuilder.array([
        this.formBuilder.group({path: ''})
      ]),
      adminName: '',
      adminEmail: '',
      adminPassword: '',
      repeatAdminPassword: '',
    });
  }

  addLibraryFolder() {
    this.libraryFolders.push(this.formBuilder.group({path: ''}));
  }

  removeLibraryFolder(i: number) {
    this.libraryFolders.removeAt(i);
  }

  install() {
    const installationCommand = this.form.value as InstallationCommandDto;
    installationCommand.startScanJobAfterInstallation = true;
    this.form.disable();
    this.installationService.install(installationCommand).pipe(
      mergeMap(() => {
        this.error = undefined;
        return this.signIn({
          email: installationCommand.adminEmail,
          password: installationCommand.adminPassword,
        });
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: () => this.router.navigate(['/library'], {replaceUrl: true}),
      error: error => {
        this.error = error;
        this.form.enable();
      },
    });
  }

  private signIn(credentials: Credentials) {
    const authentication = this.authenticationService.authenticate(credentials);
    if (!this.isNative()) {
      return authentication;
    }
    return this.installationService.requestInstallationStatus().pipe(
      mergeMap(status => {
        if (status?.installed !== true) {
          return this.showStartupError();
        }
        return authentication.pipe(catchError(() => {
          this.router.navigate(['/login'], {replaceUrl: true});
          return EMPTY;
        }));
      }),
      mergeMap(() => this.initializerService.initLibrary()),
      catchError(() => this.showStartupError()),
    );
  }

  private showStartupError() {
    this.router.navigate(['/server'], {replaceUrl: true, queryParams: {startupError: true}});
    return EMPTY;
  }
}
