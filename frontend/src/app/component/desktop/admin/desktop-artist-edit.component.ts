import {Component, DestroyRef, inject, Input, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormControl, FormGroup, ReactiveFormsModule} from '@angular/forms';
import {NgbActiveModal} from '@ng-bootstrap/ng-bootstrap';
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

@Component({
  imports: [ReactiveFormsModule, TranslateModule, LoadingIndicatorComponent, ErrorIndicatorComponent, ErrorContainerComponent, UnknownArtistPipe],
  selector: 'pony-desktop-artist-edit',
  templateUrl: './desktop-artist-edit.component.html',
  styleUrls: ['./desktop-artist-edit.component.scss']
})
export class DesktopArtistEditComponent implements OnInit {

  @Input() artist!: Artist;

  protected readonly activeModal = inject(NgbActiveModal);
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

  ngOnInit(): void {
    this.discoveryService.getArtistDiscovery(this.artist.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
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

  protected save() {
    if (!this.discovery || this.loadingState === LoadingState.LOADING) {
      return;
    }
    this.loadingState = LoadingState.LOADING;
    this.error = undefined;
    this.discoveryService.updateArtistDiscovery({
      artistId: this.artist.id,
      overrideCountryCode: this.form.getRawValue().overrideCountryCode ?? undefined
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.loadingState = LoadingState.LOADED;
          this.libraryService.requestRefresh();
          this.activeModal.close();
        },
        error: error => {
          this.error = error;
          this.loadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
        }
      });
  }
}
