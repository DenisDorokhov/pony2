import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {map, of, switchMap} from 'rxjs';
import {TranslateModule} from '@ngx-translate/core';
import {Album} from '../../../domain/library.model';
import {AlbumDiscoveryDataDto, AlbumDiscoveryDto} from '../../../domain/library.dto';
import {ErrorDto} from '../../../domain/common.dto';
import {LoadingState} from '../../../domain/common.model';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {LibraryService} from '../../../service/library.service';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ErrorContainerComponent} from '../../common/error-container.component';
import {UnknownAlbumPipe} from '../../common/unknown-album.pipe';
import {MobileBackHeaderComponent} from '../mobile-back-header.component';

@Component({
  imports: [MobileBackHeaderComponent, ReactiveFormsModule, RouterLink, TranslateModule, LoadingIndicatorComponent, ErrorIndicatorComponent, ErrorContainerComponent, UnknownAlbumPipe],
  selector: 'pony-mobile-album-edit',
  templateUrl: './mobile-album-edit.component.html',
  styleUrl: './mobile-album-edit.component.scss',
})
export class MobileAlbumEditComponent implements OnInit {

  protected readonly albumId = inject(ActivatedRoute).snapshot.paramMap.get('albumId')!;

  protected album: Album | undefined;

  protected readonly LoadingState = LoadingState;
  protected readonly releaseTypes = Object.values(AlbumDiscoveryDataDto.ReleaseType);
  protected readonly form = new FormGroup({
    overrideReleaseType: new FormControl<AlbumDiscoveryDataDto.ReleaseType | null>(null)
  });

  protected discovery: AlbumDiscoveryDto | undefined;
  protected error: ErrorDto | undefined;
  protected loadingState = LoadingState.LOADING;

  private readonly discoveryService = inject(LibraryDiscoveryService);
  private readonly libraryService = inject(LibraryService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly router = inject(Router);
  private discoveryEnabled = false;

  ngOnInit(): void {
    this.discoveryService.observeDiscoveryStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(status => {
      this.discoveryEnabled = status?.discoveryEnabled === true;
    });
    const navigation = this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation();
    const initialData = navigation?.extras.info;
    const model = initialData instanceof Album && initialData.id === this.albumId ? of(initialData) :
      this.libraryService.getArtistSongsByAlbumId(this.albumId).pipe(map(songs => songs.albumSongs.find(song => song.album.id === this.albumId)?.album));
    model.pipe(
      switchMap(album => {
        this.album = album;
        return this.discoveryService.getAlbumDiscovery(this.albumId);
      }),
      takeUntilDestroyed(this.destroyRef)
    )
      .subscribe({
        next: discovery => {
          this.discovery = discovery;
          this.form.patchValue({overrideReleaseType: discovery.overrideReleaseType ?? null});
          this.loadingState = LoadingState.LOADED;
        },
        error: error => {
          this.error = error;
          this.loadingState = LoadingState.ERROR;
        }
      });
  }

  protected get saveDisabled(): boolean {
    return !this.discoveryEnabled || !this.discovery || this.loadingState === LoadingState.LOADING;
  }

  protected save() {
    if (this.saveDisabled) {
      return;
    }
    this.loadingState = LoadingState.LOADING;
    this.error = undefined;
    this.discoveryService.updateAlbumDiscovery({
      albumId: this.albumId,
      overrideReleaseType: this.form.getRawValue().overrideReleaseType ?? undefined
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.loadingState = LoadingState.LOADED;
          this.libraryService.requestRefresh();
          this.router.navigate(['/library/m/album', this.albumId]);
        },
        error: error => {
          this.error = error;
          this.loadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
        }
      });
  }
}
