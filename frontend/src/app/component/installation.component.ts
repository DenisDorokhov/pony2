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
import {catchError, map, mergeMap, of} from 'rxjs';
import {AuthenticationService, Credentials} from '../service/authentication.service';
import {ThemeService} from '../service/theme.service';
import {ponyActivity} from '../service/native/plugin/pony-activity.plugin';
import {NativeServerConnectionService} from '../service/native/native-server-connection.service';
import {InitializerService} from '../service/initializer.service';
import {isAndroid, isNative} from '../utils/platform.utils';

@Component({
  imports: [ReactiveFormsModule, RouterLink, TranslateModule, AutoFocusDirective, ErrorComponent, ErrorContainerComponent],
  selector: 'pony-installation',
  templateUrl: './installation.component.html',
  styleUrl: './installation.component.scss'
})
export class InstallationComponent {

  protected readonly themeService = inject(ThemeService);
  protected readonly serverOrigin = inject(NativeServerConnectionService, {optional: true})?.origin;
  protected readonly isNative = isNative;

  protected form: FormGroup;
  protected error: ErrorDto | undefined;

  private readonly installationService = inject(InstallationService);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly initializerService = inject(InitializerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly router = inject(Router);

  protected get libraryFolders(): FormArray {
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

  protected addLibraryFolder() {
    this.libraryFolders.push(this.formBuilder.group({path: ''}));
  }

  protected removeLibraryFolder(i: number) {
    this.libraryFolders.removeAt(i);
  }

  protected install() {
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
      next: async path => {
        const navigated = await this.router.navigate([path], {replaceUrl: true});
        if (navigated && isAndroid()) {
          ponyActivity.clearNavigationHistory().catch(error => console.warn('Could not clear Android navigation history.', error));
        }
      },
      error: error => {
        this.error = error;
        this.form.enable();
      },
    });
  }

  private signIn(credentials: Credentials) {
    return this.authenticationService.authenticate(credentials).pipe(
      mergeMap(() => this.initializerService.initLibrary().pipe(
        map(() => '/library'),
        catchError(() => this.authenticationService.logout().pipe(map(() => '/login'))),
      )),
      catchError(() => of('/login')),
    );
  }
}
