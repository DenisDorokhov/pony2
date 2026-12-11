import {DatePipe, Location} from '@angular/common';
import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormBuilder, ReactiveFormsModule} from '@angular/forms';
import {Router} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {ErrorDto} from '../../../domain/common.dto';
import {LoadingState} from '../../../domain/common.model';
import {ConfigDto} from '../../../domain/config.dto';
import {ConfigService} from '../../../service/config.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {LibraryScanService} from '../../../service/library-scan.service';
import {LibraryService} from '../../../service/library.service';
import {NotificationService} from '../../../service/notification.service';
import {ErrorComponent} from '../../common/error.component';
import {ErrorContainerComponent} from '../../common/error-container.component';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {MobileBackHeaderComponent} from '../mobile-back-header.component';
import {readMobileNavigationState} from '../mobile-navigation.model';

@Component({
  imports: [
    MobileBackHeaderComponent, DatePipe, TranslateModule, ReactiveFormsModule, ErrorComponent, ErrorContainerComponent,
    ErrorIndicatorComponent, LoadingIndicatorComponent,
  ],
  selector: 'pony-mobile-system-settings',
  templateUrl: './mobile-system-settings.component.html',
  styleUrl: './mobile-system-settings.component.scss',
})
export class MobileSystemSettingsComponent implements OnInit {

  protected readonly LoadingState = LoadingState;
  protected config: ConfigDto | undefined;
  protected error: ErrorDto | undefined;
  protected loadingState = LoadingState.LOADING;

  protected readonly formLibraryFolders;
  protected readonly form;

  private readonly configService = inject(ConfigService);
  private readonly formBuilder = inject(FormBuilder).nonNullable;
  private readonly translateService = inject(TranslateService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly notificationService = inject(NotificationService);
  private readonly libraryService = inject(LibraryService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.formLibraryFolders = this.formBuilder.array([
      this.formBuilder.group({path: ''}),
    ]);
    this.form = this.formBuilder.group({
      libraryFolders: this.formLibraryFolders,
      discoveryEnabled: false,
      llmUrl: '',
      llmModel: '',
      llmApiKey: '',
    });
  }

  ngOnInit(): void {
    this.configService.getConfig().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: config => {
        this.config = config;
        this.formLibraryFolders.clear();
        config.libraryFolders.forEach(folder =>
          this.formLibraryFolders.push(this.formBuilder.group({path: folder.path})));
        if (this.formLibraryFolders.length === 0) {
          this.addLibraryFolder();
        }
        this.form.patchValue({
          discoveryEnabled: config.discoveryEnabled,
          llmUrl: config.llmUrl ?? '',
          llmModel: config.llmModel ?? '',
          llmApiKey: config.llmApiKey ?? '',
        });
        this.updateLlmControls();
        this.loadingState = LoadingState.LOADED;
      },
      error: () => {
        this.loadingState = LoadingState.ERROR;
      },
    });
  }

  protected addLibraryFolder(): void {
    this.formLibraryFolders.push(this.formBuilder.group({path: ''}));
  }

  protected removeLibraryFolder(index: number): void {
    this.formLibraryFolders.removeAt(index);
  }

  protected updateLlmControls(): void {
    const discoveryEnabled = this.form.controls.discoveryEnabled.value;
    for (const field of ['llmUrl', 'llmModel', 'llmApiKey'] as const) {
      if (discoveryEnabled) {
        this.form.controls[field].enable();
      } else {
        this.form.controls[field].disable();
      }
    }
  }

  protected save(): void {
    const previousConfig = this.config;
    if (!previousConfig || this.loadingState === LoadingState.LOADING) {
      return;
    }
    const formValue = this.form.getRawValue();
    const configToSave: ConfigDto = {
      updateDate: previousConfig.updateDate,
      libraryFolders: formValue.libraryFolders,
      discoveryEnabled: formValue.discoveryEnabled,
      llmUrl: formValue.llmUrl === '' ? undefined : formValue.llmUrl,
      llmModel: formValue.llmModel === '' ? undefined : formValue.llmModel,
      llmApiKey: formValue.llmApiKey === '' ? undefined : formValue.llmApiKey,
    };
    this.loadingState = LoadingState.LOADING;
    this.configService.saveConfig(configToSave).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: config => {
        this.loadingState = LoadingState.LOADED;
        this.libraryDiscoveryService.updateAndScheduleDiscoveryStatusUpdate();
        if (previousConfig.discoveryEnabled !== config.discoveryEnabled) {
          this.libraryService.requestRefresh();
        }
        if (JSON.stringify(previousConfig.libraryFolders) !== JSON.stringify(config.libraryFolders)) {
          this.notificationService.success(
            this.translateService.instant('notification.settingsTitle'),
            this.translateService.instant('notification.settingsUpdatedText'),
          );
          if (window.confirm(this.translateService.instant('settings.startScanJobConfirmation'))) {
            this.libraryScanService.startScanJob().subscribe();
          }
        }
        this.returnToSettings();
      },
      error: error => {
        this.error = error;
        this.loadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
      },
    });
  }

  protected returnToSettings(): void {
    const state = readMobileNavigationState(this.location.getState());
    if (state.returnToSettings) {
      this.location.back();
    } else {
      this.router.navigate(['/library/m/settings'], {replaceUrl: true});
    }
  }
}
