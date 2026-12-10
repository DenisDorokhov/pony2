import {DatePipe, SlicePipe} from '@angular/common';
import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {catchError, distinctUntilChanged, map, of, startWith, switchMap} from 'rxjs';
import {LogMessageDto, ScanJobDto} from '../../../../domain/library.dto';
import {LibraryScanService} from '../../../../service/library-scan.service';
import {formatDuration, formatFileSize} from '../../../../utils/format.utils';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';
import type {MobileScreenInitialData} from '../../mobile-navigation.model';

@Component({
  imports: [MobileBackHeaderComponent, DatePipe, ErrorIndicatorComponent, LoadingIndicatorComponent, SlicePipe, TranslateModule],
  selector: 'pony-mobile-scan-job',
  templateUrl: './mobile-scan-job.component.html',
  styleUrl: './mobile-scan-job.component.scss',
})
export class MobileScanJobComponent implements OnInit {

  private readonly scanService = inject(LibraryScanService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly translateService = inject(TranslateService);

  protected job: ScanJobDto | null | undefined;
  protected exception: string | undefined;
  protected duration: string | undefined;
  protected songSize: string | undefined;
  protected updates = '';

  ngOnInit(): void {
    this.route.paramMap.pipe(
      map(params => params.get('scanJobId')!),
      distinctUntilChanged(),
      switchMap(id => {
        const navigation = this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation();
        const initialData = navigation?.extras.info as MobileScreenInitialData | undefined;
        if (initialData?.id === id && 'scanType' in initialData) {
          return of(initialData);
        }
        return this.scanService.getScanJob(id).pipe(
          startWith(undefined),
          catchError(() => of(null)),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(job => {
      this.job = job;
      this.exception = LogMessageDto.extractException(job?.logMessage);
      const scanResult = job?.scanResult;
      this.duration = undefined;
      this.songSize = undefined;
      this.updates = '';
      if (scanResult) {
        this.duration = formatDuration(scanResult.duration, this.translateService, 'compact');
        this.songSize = formatFileSize(scanResult.songSize);
        const resultEntries: string[] = [];
        if (scanResult.createdArtistCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.createdArtistCount', {value: scanResult.createdArtistCount}));
        }
        if (scanResult.updatedArtistCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.updatedArtistCount', {value: scanResult.updatedArtistCount}));
        }
        if (scanResult.deletedArtistCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.deletedArtistCount', {value: scanResult.deletedArtistCount}));
        }
        if (scanResult.createdAlbumCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.createdAlbumCount', {value: scanResult.createdAlbumCount}));
        }
        if (scanResult.updatedAlbumCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.updatedAlbumCount', {value: scanResult.updatedAlbumCount}));
        }
        if (scanResult.deletedAlbumCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.deletedAlbumCount', {value: scanResult.deletedAlbumCount}));
        }
        if (scanResult.createdGenreCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.createdGenreCount', {value: scanResult.createdGenreCount}));
        }
        if (scanResult.updatedGenreCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.updatedGenreCount', {value: scanResult.updatedGenreCount}));
        }
        if (scanResult.deletedGenreCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.deletedGenreCount', {value: scanResult.deletedGenreCount}));
        }
        if (scanResult.createdSongCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.createdSongCount', {value: scanResult.createdSongCount}));
        }
        if (scanResult.updatedSongCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.updatedSongCount', {value: scanResult.updatedSongCount}));
        }
        if (scanResult.deletedSongCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.deletedSongCount', {value: scanResult.deletedSongCount}));
        }
        if (scanResult.createdArtworkCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.createdArtworkCount', {value: scanResult.createdArtworkCount}));
        }
        if (scanResult.deletedArtworkCount) {
          resultEntries.push(this.translateService.instant('scanJob.scanResult.deletedArtworkCount', {value: scanResult.deletedArtworkCount}));
        }
        this.updates = resultEntries.join(', ');
      }
    });
  }
}
