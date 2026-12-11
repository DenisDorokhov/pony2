import {inject, Pipe, PipeTransform} from '@angular/core';
import {Artist} from '../../domain/library.model';
import {CountryService} from '../../service/country.service';

@Pipe({
  name: 'ponyArtistSubtitle'
})
export class ArtistSubtitlePipe implements PipeTransform {

  private readonly countryService = inject(CountryService);

  transform(artist: Artist): string {
    const countryCode = this.countryService.getFlagCode(artist.discoveryData?.effectiveCountryCode);
    const countryName = this.countryService.getName(countryCode);
    return [...artist.genres.map(genre => genre.name), countryName].filter(Boolean).join(' · ');
  }
}
