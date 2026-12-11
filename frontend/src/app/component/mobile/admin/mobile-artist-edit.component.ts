import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {map, of, switchMap} from 'rxjs';
import {TranslateModule} from '@ngx-translate/core';
import {Artist} from '../../../domain/library.model';
import {ArtistDiscoveryDto} from '../../../domain/library.dto';
import {CountryCode} from '../../../domain/country.model';
import {ErrorDto} from '../../../domain/common.dto';
import {LoadingState} from '../../../domain/common.model';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {LibraryService} from '../../../service/library.service';
import {CountryService} from '../../../service/country.service';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ErrorContainerComponent} from '../../common/error-container.component';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {MobileBackHeaderComponent} from '../mobile-back-header.component';

@Component({
  imports: [MobileBackHeaderComponent, ReactiveFormsModule, RouterLink, TranslateModule, LoadingIndicatorComponent, ErrorIndicatorComponent, ErrorContainerComponent, UnknownArtistPipe],
  selector: 'pony-mobile-artist-edit',
  templateUrl: './mobile-artist-edit.component.html',
  styleUrl: './mobile-artist-edit.component.scss',
})
export class MobileArtistEditComponent implements OnInit {

  protected readonly artistId = inject(ActivatedRoute).snapshot.paramMap.get('artistId')!;

  protected artist: Artist | undefined;

  protected readonly LoadingState = LoadingState;
  protected readonly countries = inject(CountryService).getCountries();
  protected readonly form = new FormGroup({
    overrideCountryCode: new FormControl<CountryCode | null>(null)
  });

  protected discovery: ArtistDiscoveryDto | undefined;
  protected discoveredCountryLabel = '';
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
    const model = initialData instanceof Artist && initialData.id === this.artistId ? of(initialData) :
      this.libraryService.getArtistSongs(this.artistId).pipe(map(songs => songs.artist));
    model.pipe(
      switchMap(artist => {
        this.artist = artist;
        return this.discoveryService.getArtistDiscovery(this.artistId);
      }),
      takeUntilDestroyed(this.destroyRef)
    )
      .subscribe({
        next: discovery => {
          this.discovery = discovery;
          const country = this.countries.find(country => country.code === discovery.countryCode);
          this.discoveredCountryLabel = country ? `${country.countryName} (${country.code})` : discovery.countryCode ?? '';
          this.form.patchValue({overrideCountryCode: discovery.overrideCountryCode ?? null});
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
    this.discoveryService.updateArtistDiscovery({
      artistId: this.artistId,
      overrideCountryCode: this.form.getRawValue().overrideCountryCode ?? undefined
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.loadingState = LoadingState.LOADED;
          this.libraryService.requestRefresh();
          this.router.navigate(['/library/m/artist', this.artistId]);
        },
        error: error => {
          this.error = error;
          this.loadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
        }
      });
  }
}
