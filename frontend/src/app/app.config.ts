import {
  ApplicationConfig,
  importProvidersFrom,
  inject,
  provideAppInitializer,
  provideEnvironmentInitializer,
  provideZoneChangeDetection
} from '@angular/core';
import {provideRouter, withViewTransitions} from '@angular/router';

import {routes} from './component/app.routes';
import {MobileViewTransitionService} from './service/mobile/mobile-view-transition.service';
import {InitializerService} from './service/initializer.service';
import {HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi} from '@angular/common/http';
import {CookieModule} from 'ngx-cookie';
import {TranslateLoaderService} from './service/translate-loader.service';
import {TranslateCompiler, TranslateLoader, TranslateModule} from '@ngx-translate/core';
import {TranslateMessageFormatCompiler} from 'ngx-translate-messageformat-compiler';
import {SecurityInterceptor} from './service/security-interceptor.service';
import {ReactiveFormsModule} from '@angular/forms';
import {provideToastr} from 'ngx-toastr';
import {provideAnimations} from '@angular/platform-browser/animations';
import {NgbDateAdapter, NgbDateNativeAdapter} from '@ng-bootstrap/ng-bootstrap';
import {provideHighlightOptions} from 'ngx-highlightjs';
import {isPhoneBrowser} from './utils/mobile.utils';
import {isAndroid} from './utils/platform.utils';
import {NativeConnectivityService} from './service/native/native-connectivity.service';
import {NativeAuthInterceptor} from './service/native/native-auth-interceptor.service';
import {NativeFileExportService} from './service/native/native-file-export.service';
import {NativeHttpInterceptor} from './service/native/native-http-interceptor.service';
import {NativeInitializerService} from './service/native/native-initializer.service';
import {NativePlaybackService} from './service/native/native-playback.service';
import {NativeSessionService} from './service/native/native-session.service';
import {NativeServerConnectionService} from './service/native/native-server-connection.service';
import {NativeTokenStorageService} from './service/native/native-token-storage.service';
import {BrowserPlaybackService, PlaybackService} from './service/playback.service';
import {BrowserTokenStorageService, TokenStorageService} from './service/token-storage.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({eventCoalescing: true}),
    provideRouter(routes, withViewTransitions({
      skipInitialTransition: true,
      onViewTransitionCreated: info => inject(MobileViewTransitionService).onViewTransitionCreated(info),
    })),
    provideEnvironmentInitializer(() => inject(MobileViewTransitionService)),
    provideHttpClient(withInterceptorsFromDi()),
    provideHighlightOptions({
      coreLibraryLoader: () => import('highlight.js/lib/core'),
      languages: {
        json: () => import('highlight.js/lib/languages/json')
      }
    }),
    provideAnimations(),
    provideToastr({
      timeOut: 1500,
      positionClass: isPhoneBrowser() ? 'toast-top-right' : 'toast-top-left',
    }),
    importProvidersFrom(
      ReactiveFormsModule,
      TranslateModule.forRoot({
        loader: {
          provide: TranslateLoader,
          useClass: TranslateLoaderService,
        },
        compiler: {
          provide: TranslateCompiler,
          useClass: TranslateMessageFormatCompiler,
        }
      }),
      CookieModule.withOptions(),
    ),
    {
      provide: NgbDateAdapter,
      useClass: NgbDateNativeAdapter
    },
    {provide: PlaybackService, useClass: isAndroid() ? NativePlaybackService : BrowserPlaybackService},
    {provide: TokenStorageService, useClass: isAndroid() ? NativeTokenStorageService : BrowserTokenStorageService},
    provideAppInitializer(() => {
      return isAndroid() ? inject(NativeInitializerService).initApp() : inject(InitializerService).initApp();
    }),
    {
      provide: HTTP_INTERCEPTORS,
      useClass: SecurityInterceptor,
      multi: true,
    },
    ...(isAndroid() ? [
      NativeConnectivityService,
      NativeFileExportService,
      NativeInitializerService,
      NativeSessionService,
      NativeServerConnectionService,
      {
        provide: HTTP_INTERCEPTORS,
        useClass: NativeAuthInterceptor,
        multi: true,
      },
      {
        provide: HTTP_INTERCEPTORS,
        useClass: NativeHttpInterceptor,
        multi: true,
      },
    ] : []),
  ]
};
