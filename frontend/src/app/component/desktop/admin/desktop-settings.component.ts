import {Component, inject, OnInit} from '@angular/core';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
import {ConfigService} from '../../../service/config.service';
import {LoadingState} from '../../../domain/common.model';
import {ConfigDto} from '../../../domain/config.dto';
import {FormArray, FormBuilder, FormGroup, FormsModule, ReactiveFormsModule} from '@angular/forms';
import {ErrorDto} from '../../../domain/common.dto';
import {AutoFocusDirective} from '../../common/auto-focus.directive';
import {ErrorContainerComponent} from '../../common/error-container.component';
import {CommonModule} from '@angular/common';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {LibraryScanService} from '../../../service/library-scan.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {NotificationService} from '../../../service/notification.service';
import {PlaylistService} from '../../../service/playlist.service';
import {LibraryService} from '../../../service/library.service';
import {PlaybackHistoryService} from '../../../service/playback-history.service';

@Component({
    imports: [TranslateModule, CommonModule, ReactiveFormsModule, AutoFocusDirective, ErrorContainerComponent, ErrorIndicatorComponent, LoadingIndicatorComponent, FormsModule],
    selector: 'pony-desktop-settings',
    templateUrl: './desktop-settings.component.html',
    styleUrls: ['./desktop-settings.component.scss']
})
export class DesktopSettingsComponent implements OnInit{

  protected readonly activeModal = inject(NgbActiveModal);
  protected LoadingState = LoadingState;

  protected config: ConfigDto | undefined;
  protected showAdvanced = false;

  protected form: FormGroup;
  protected formLibraryFolders: FormArray;
  protected error: ErrorDto | undefined;
  protected backupPlaylistsFileToRestore: File | undefined;
  protected backupHistoryFileToRestore: File | undefined;
  protected discoveryCacheRegion = '';

  protected primaryLoadingState = LoadingState.LOADING;
  protected secondaryLoadingState = LoadingState.LOADED;

  private readonly configService = inject(ConfigService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly translateService = inject(TranslateService);
  private readonly libraryScanService = inject(LibraryScanService);
  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly notificationService = inject(NotificationService);
  private readonly playlistService = inject(PlaylistService);
  private readonly libraryService = inject(LibraryService);
  private readonly playbackHistoryService = inject(PlaybackHistoryService);

  constructor() {
    this.formLibraryFolders = this.formBuilder.array([
      this.formBuilder.group({path: ''})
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
    this.configService.getConfig().subscribe({
      next: config => {
        this.config = config;
        this.formLibraryFolders.clear();
        this.config.libraryFolders.forEach(next =>
          this.formLibraryFolders.push(this.formBuilder.group({path: next.path})));
        this.form.patchValue({
          discoveryEnabled: this.config.discoveryEnabled,
          llmUrl: this.config.llmUrl ?? '',
          llmModel: this.config.llmModel ?? '',
          llmApiKey: this.config.llmApiKey ?? '',
        });
        this.updateLlmControls();
        this.primaryLoadingState = LoadingState.LOADED;
      },
      error: () => {
        this.primaryLoadingState = LoadingState.ERROR;
      }
    });
  }

  protected addLibraryFolder() {
    this.formLibraryFolders.push(this.formBuilder.group({path: ''}));
  }

  protected removeLibraryFolder(i: number) {
    this.formLibraryFolders.removeAt(i);
  }

  protected updateLlmControls() {
    const discoveryEnabled = this.form.get('discoveryEnabled')!.value;
    for (const field of ['llmUrl', 'llmModel', 'llmApiKey']) {
      if (discoveryEnabled) {
        this.form.get(field)!.enable();
      } else {
        this.form.get(field)!.disable();
      }
    }
  }

  protected save() {
    const formValue = this.form.getRawValue();
    const configToSave: ConfigDto = {
      updateDate: this.config?.updateDate,
      libraryFolders: formValue.libraryFolders,
      discoveryEnabled: formValue.discoveryEnabled,
      llmUrl: formValue.llmUrl === '' ? undefined : formValue.llmUrl,
      llmModel: formValue.llmModel === '' ? undefined : formValue.llmModel,
      llmApiKey: formValue.llmApiKey === '' ? undefined : formValue.llmApiKey,
    };
    this.primaryLoadingState = LoadingState.LOADING;
    this.configService.saveConfig(configToSave).subscribe({
      next: config => {
        this.primaryLoadingState = LoadingState.LOADED;
        this.libraryDiscoveryService.updateAndScheduleDiscoveryStatusUpdate();
        if (this.config!.discoveryEnabled !== config.discoveryEnabled) {
          this.libraryService.requestRefresh();
        }
        if (JSON.stringify(this.config!.libraryFolders) !== JSON.stringify(config.libraryFolders)) {
          this.notificationService.success(
            this.translateService.instant('notification.settingsTitle'),
            this.translateService.instant('notification.settingsUpdatedText')
          );
          if (window.confirm(this.translateService.instant('settings.startScanJobConfirmation'))) {
            this.libraryScanService.startScanJob().subscribe();
          }
        }
        this.activeModal.close(config);
      },
      error: error => {
        this.error = error;
        this.primaryLoadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
      }
    });
  }

  protected createPlaylistsBackup() {
    this.secondaryLoadingState = LoadingState.LOADING;
    this.playlistService.backupPlaylists().subscribe({
      next: () => this.secondaryLoadingState = LoadingState.LOADED,
      error: () => this.secondaryLoadingState = LoadingState.ERROR
    });
  }

  protected restorePlaylistsBackup() {
    this.secondaryLoadingState = LoadingState.LOADING;
    this.playlistService.restorePlaylists(this.backupPlaylistsFileToRestore!).subscribe({
      next: dto => {
        this.secondaryLoadingState = LoadingState.LOADED;
        let message = this.translateService.instant('settings.restorePlaylistsBackupSuccess', { count: dto.userPlaylists.length });
        if (dto.notFoundUserEmails.length > 0) {
          message += '\n' + this.translateService.instant('settings.restorePlaylistsBackupUserEmailsNotFound', { values: dto.notFoundUserEmails.join(', ') });
        }
        if (dto.notFoundSongPaths.length > 0) {
          message += '\n' + this.translateService.instant('settings.restorePlaylistsBackupSongPathsNotFound', { values: dto.notFoundSongPaths.join(', ') });
        }
        window.alert(message);
      },
      error: () => this.secondaryLoadingState = LoadingState.ERROR
    });
  }

  protected onPlaylistsBackupFileChange(event: Event) {
    const fileList = (event.target as any).files as FileList;
    this.backupPlaylistsFileToRestore = fileList.item(0) ?? undefined;
  }

  protected createHistoryBackup() {
    this.secondaryLoadingState = LoadingState.LOADING;
    this.playbackHistoryService.backupHistory().subscribe({
      next: () => this.secondaryLoadingState = LoadingState.LOADED,
      error: () => this.secondaryLoadingState = LoadingState.ERROR
    });
  }

  protected restoreHistoryBackup() {
    this.secondaryLoadingState = LoadingState.LOADING;
    this.playbackHistoryService.restoreHistory(this.backupHistoryFileToRestore!).subscribe({
      next: dto => {
        this.secondaryLoadingState = LoadingState.LOADED;
        let message = this.translateService.instant('settings.restoreHistoryBackupSuccess', { count: dto.restoredSongCount });
        if (dto.notFoundUserEmails.length > 0) {
          message += '\n' + this.translateService.instant('settings.restoreHistoryBackupUserEmailsNotFound', { values: dto.notFoundUserEmails.join(', ') });
        }
        if (dto.notFoundSongCount > 0) {
          message += '\n' + this.translateService.instant('settings.restoreHistoryBackupSongNotFoundCount', { count: dto.notFoundSongCount });
        }
        window.alert(message);
      },
      error: () => this.secondaryLoadingState = LoadingState.ERROR
    });
  }

  protected onHistoryBackupFileChange(event: Event) {
    const fileList = (event.target as any).files as FileList;
    this.backupHistoryFileToRestore = fileList.item(0) ?? undefined;
  }

  protected reBuildSearchIndex() {
    this.secondaryLoadingState = LoadingState.LOADING;
    this.libraryService.reBuildSearchIndex().subscribe({
      next: () => {
        this.secondaryLoadingState = LoadingState.LOADED;
        this.notificationService.success(
          this.translateService.instant('notification.settingsTitle'),
          this.translateService.instant('notification.reBuildIndexStartedText')
        );
      },
      error: () => this.secondaryLoadingState = LoadingState.ERROR
    });
  }

  protected reGenerateArtworkThumbnails() {
    this.secondaryLoadingState = LoadingState.LOADING;
    this.libraryService.reGenerateArtworkThumbnails().subscribe({
      next: () => {
        this.secondaryLoadingState = LoadingState.LOADED;
        this.notificationService.success(
          this.translateService.instant('notification.settingsTitle'),
          this.translateService.instant('notification.reGenerateArtworkThumbnailsStartedText')
        );
      },
      error: () => this.secondaryLoadingState = LoadingState.ERROR
    });
  }

  protected cleanDiscoveryData() {
    if (!window.confirm(this.translateService.instant('settings.cleanDiscoveryDataConfirmation'))) {
      return;
    }
    const deleteOverrides = window.confirm(this.translateService.instant('settings.deleteDiscoveryOverridesConfirmation'));
    this.secondaryLoadingState = LoadingState.LOADING;
    this.libraryService.cleanDiscoveryData(deleteOverrides).subscribe({
      next: () => {
        this.secondaryLoadingState = LoadingState.LOADED;
        this.libraryService.requestRefresh();
        this.notificationService.success(
          this.translateService.instant('notification.settingsTitle'),
          this.translateService.instant('notification.cleanDiscoveryDataText')
        );
      },
      error: response => {
        this.secondaryLoadingState = LoadingState.ERROR;
        if (response.error?.code === ErrorDto.Code.CONCURRENT_LIBRARY_JOB) {
          this.notificationService.error(
            this.translateService.instant('notification.settingsTitle'),
            this.translateService.instant('notification.cleanDiscoveryDataBusyText')
          );
        }
      }
    });
  }

  protected clearDiscoveryCache() {
    if (!window.confirm(this.translateService.instant('settings.clearDiscoveryCacheConfirmation'))) {
      return;
    }
    const region = this.discoveryCacheRegion.trim();
    this.secondaryLoadingState = LoadingState.LOADING;
    this.libraryService.clearDiscoveryCache(region === '' ? undefined : region).subscribe({
      next: () => {
        this.secondaryLoadingState = LoadingState.LOADED;
        this.notificationService.success(
          this.translateService.instant('notification.settingsTitle'),
          this.translateService.instant('notification.clearDiscoveryCacheText')
        );
      },
      error: () => this.secondaryLoadingState = LoadingState.ERROR
    });
  }

  protected downloadLlmEvaluation() {
    this.libraryService.downloadLlmEvaluation();
  }
}
