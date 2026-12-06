import {Component, DestroyRef, inject} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormBuilder, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {ErrorDto} from '../domain/common.dto';
import {LoadingState} from '../domain/common.model';
import {AuthenticationService, Credentials} from '../service/authentication.service';
import {Router, RouterLink} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {ErrorComponent} from './common/error.component';
import {forkJoin} from 'rxjs';
import {mergeMap, tap} from 'rxjs/operators';
import {PlaybackService} from '../service/playback.service';
import {PlaylistService} from '../service/playlist.service';
import {LibraryService} from '../service/library.service';
import {ThemeService} from '../service/theme.service';
import {ServerConnectionService} from '../service/native/server-connection.service';
import {isNative} from '../utils/platform.utils';

@Component({
    imports: [ReactiveFormsModule, TranslateModule, ErrorComponent, RouterLink],
    selector: 'pony-login',
    templateUrl: './login.component.html',
    styleUrl: './login.component.scss'
})
export class LoginComponent {

  private readonly authenticationService = inject(AuthenticationService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly libraryService = inject(LibraryService);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly themeService = inject(ThemeService);
  protected readonly LoadingState = LoadingState;
  protected readonly isNative = isNative;
  protected readonly serverOrigin = inject(ServerConnectionService, {optional: true})?.origin;

  loginForm: FormGroup;
  error: ErrorDto | undefined;
  protected loadingState = LoadingState.EMPTY;

  constructor() {
    this.loginForm = this.formBuilder.group({
      email: '',
      password: '',
    });
  }

  login() {
    this.loadingState = LoadingState.LOADING;
    const credentials = this.loginForm.value as Credentials;
    this.authenticationService.authenticate(credentials).pipe(
      takeUntilDestroyed(this.destroyRef),
      tap(user => console.info(`User ${user.email} has been authenticated.`)),
      mergeMap(() => forkJoin({
        queueState: this.playbackService.restoreQueueState(),
        library: this.libraryService.initialize(),
        playlist: this.playlistService.initialize(),
      })),
    ).subscribe({
      next: () => {
        this.loadingState = LoadingState.LOADED;
        this.error = undefined;
        // Loading can finish after the user goes back. Keep the screen they returned to.
        if (!this.destroyRef.destroyed) {
          this.router.navigate(['/library'], {replaceUrl: true});
        }
      },
      error: (error: ErrorDto) => {
        this.error = error;
        this.loadingState = LoadingState.ERROR;
      }
    });
  }
}
