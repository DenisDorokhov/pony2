import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule} from '@ngx-translate/core';
import {CommonModule} from '@angular/common';
import {DiscoveryJobDetailsDto, DiscoveryJobDto, DiscoveryType, LogMessageDto, SongDto} from '../../../../domain/library.dto';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {Subscription} from 'rxjs';
import {LibraryDiscoveryService} from '../../../../service/library-discovery.service';
import {LoadingState} from '../../../../domain/common.model';
import {LoadingIndicatorComponent} from '../../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../../common/error-indicator.component';
import {LibraryService} from '../../../../service/library.service';
import {UnknownArtistPipe} from '../../../common/unknown-artist.pipe';
import {UnknownAlbumPipe} from '../../../common/unknown-album.pipe';
import {UnknownGenrePipe} from '../../../common/unknown-genre.pipe';
import {UnknownSongPipe} from '../../../common/unknown-song.pipe';
import {MobileBackHeaderComponent} from '../../mobile-back-header.component';

@Component({
    imports: [MobileBackHeaderComponent, TranslateModule, CommonModule, RouterLink, LoadingIndicatorComponent, ErrorIndicatorComponent,
      UnknownArtistPipe, UnknownAlbumPipe, UnknownGenrePipe, UnknownSongPipe],
    selector: 'pony-mobile-discovery-job',
    templateUrl: './mobile-discovery-job.component.html',
    styleUrl: './mobile-discovery-job.component.scss'
})
export class MobileDiscoveryJobComponent implements OnInit {

  protected DiscoveryJobStatus = DiscoveryJobDto.Status;
  protected DiscoveryType = DiscoveryType;
  protected LogMessageLevel = LogMessageDto.Level;
  protected LoadingState = LoadingState;
  protected discoveryJobDetails: DiscoveryJobDetailsDto | undefined;
  protected exception: string | undefined;
  protected loadingState = LoadingState.LOADING;

  private readonly libraryDiscoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly discoveryJobId = inject(ActivatedRoute).snapshot.paramMap.get('discoveryJobId')!;
  private discoveryJobSubscription: Subscription | undefined;
  private refreshSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.refreshSubscription = this.libraryService.observeRefreshRequest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadDiscoveryJob());
    this.loadDiscoveryJob();
  }

  private loadDiscoveryJob() {
    this.discoveryJobSubscription?.unsubscribe();
    this.discoveryJobSubscription = this.libraryDiscoveryService.getDiscoveryJobDetails(this.discoveryJobId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: details => {
        this.discoveryJobDetails = details;
        this.exception = LogMessageDto.extractException(details.discoveryJob.logMessage);
        this.loadingState = LoadingState.LOADED;
        if (details.discoveryJob.status !== DiscoveryJobDto.Status.STARTING && details.discoveryJob.status !== DiscoveryJobDto.Status.STARTED) {
          this.refreshSubscription?.unsubscribe();
        }
      },
      error: () => {
        this.loadingState = LoadingState.ERROR;
      }
    });
  }

  protected goToSong(songDto: SongDto) {
    this.libraryService.getSongs([songDto.id]).subscribe(songs => {
      if (songs.length > 0) {
        this.router.navigate(['/library/m/album', songs[0].album.id], {info: songs[0]});
      }
    });
  }
}
