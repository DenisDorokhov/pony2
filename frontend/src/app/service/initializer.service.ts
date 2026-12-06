import {inject, Injectable} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';
import {EMPTY, forkJoin} from 'rxjs';
import {catchError, mergeMap, tap} from 'rxjs/operators';
import {InstallationService} from './installation.service';
import {AuthenticationService} from './authentication.service';
import {PlaybackService} from './playback.service';
import {PlaylistService} from './playlist.service';
import {LibraryService} from './library.service';

@Injectable({
  providedIn: 'root'
})
export class InitializerService {

  private readonly translateService = inject(TranslateService);
  private readonly installationService = inject(InstallationService);
  private readonly authenticationService = inject(AuthenticationService);
  private readonly playbackService = inject(PlaybackService);
  private readonly playlistService = inject(PlaylistService);
  private readonly libraryService = inject(LibraryService);

  initApp(): Promise<any> {

    this.translateService.setDefaultLang('en');
    this.translateService.use('en');

    window.document.title = this.translateService.instant('noSongTitle');

    // Avoid the browser recovering its previous scroll position, the app will control this explicitly.
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }

    return this.installationService.requestInstallationStatus()
      .pipe(
        mergeMap(installationStatus => {
          if (installationStatus.installed) {
            return this.authenticationService.authenticate()
              .pipe(
                mergeMap(() => this.initLibrary()),
                catchError(() => EMPTY),
              );
          } else {
            return EMPTY;
          }
        }),
        tap({
          next: () => {
            (window as any).ponyBootstrapSuccess = true;
          },
          error: () => {
            (window as any).ponyBootstrapError = true;
          }
        }),
      )
      .toPromise();
  }

  initLibrary() {
    return forkJoin({
      queueState: this.playbackService.restoreQueueState(),
      library: this.libraryService.initialize(),
      playlist: this.playlistService.initialize(),
    });
  }
}
