import {
  ApplicationConfig,
  importProvidersFrom,
  inject,
  provideAppInitializer,
  provideZoneChangeDetection
} from '@angular/core';
import {provideRouter} from '@angular/router';

import {routes} from './app.routes';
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

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({eventCoalescing: true}),
    provideRouter(routes),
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
    provideAppInitializer(() => {
      return (inject(InitializerService) as InitializerService).initialize();
    }),
    {
      provide: HTTP_INTERCEPTORS,
      useClass: SecurityInterceptor,
      multi: true,
    }
  ]
};
