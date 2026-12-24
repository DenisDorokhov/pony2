import {inject, Pipe, PipeTransform} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';
import {Artist} from '../../domain/library.model';
import {CountryService} from '../../service/country.service';

@Pipe({
  name: 'ponyArtistSubtitle'
})
export class ArtistSubtitlePipe implements PipeTransform {

  private readonly countryService = inject(CountryService);
  private readonly translateService = inject(TranslateService);

  transform(artist: Artist, showUnknownGenre = true): string {
    const countryCode = this.countryService.getFlagCode(artist.discoveryData?.effectiveCountryCode);
    const countryName = this.countryService.getName(countryCode);
    const genreNames = artist.genres.map(genre =>
      genre.name || (showUnknownGenre ? this.translateService.instant('library.genre.unknownLabel') : undefined));
    return [...genreNames, countryName].filter(Boolean).join(' · ');
  }
}
