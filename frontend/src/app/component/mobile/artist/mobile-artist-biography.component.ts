import {
  Component, DestroyRef, ElementRef, EventEmitter, HostListener, inject, Input, NgZone, OnChanges, OnDestroy,
  Output, SimpleChanges, ViewChild
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {TranslateModule} from '@ngx-translate/core';
import {Subscription} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {Artist, ArtistBiography} from '../../../domain/library.model';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {UnknownGenrePipe} from '../../common/unknown-genre.pipe';
import {CountryService} from '../../../service/country.service';
import {LibraryService} from '../../../service/library.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {
  ARTIST_BIOGRAPHY_LINKS, ArtistBiographyImageCrop, ArtistBiographyTextPart, cropArtistBiographyImage,
  formatArtistBiographyText
} from '../../../utils/artist-biography.utils';
import {dominantImageColor} from '../../../utils/image-color.utils';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';

@Component({
  imports: [
    ErrorIndicatorComponent, ImageLoaderComponent, LoadingIndicatorComponent, NoContentIndicatorComponent,
    TranslateModule, UnknownArtistPipe, UnknownGenrePipe
  ],
  selector: 'pony-mobile-artist-biography',
  templateUrl: './mobile-artist-biography.component.html',
  styleUrls: ['./mobile-artist-biography.component.scss'],
  host: {
    '(keydown.escape)': 'closeRequested.emit()',
    '[style.--biography-image-color]': 'imageColor',
  },
})
export class MobileArtistBiographyComponent implements OnChanges, OnDestroy {

  private readonly libraryService = inject(LibraryService);
  private readonly countryService = inject(CountryService);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly ngZone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);

  @Input({required: true}) artistId!: string;

  @Output() closeRequested = new EventEmitter<void>();

  @ViewChild('scroller', {static: true}) private scroller!: ElementRef<HTMLElement>;
  @ViewChild('topbar', {static: true}) private topbar!: ElementRef<HTMLElement>;
  @ViewChild('article') private articleElement?: ElementRef<HTMLElement>;
  @ViewChild('image') private imageElement?: ElementRef<HTMLImageElement>;
  @ViewChild('similarArtists') private similarArtistsElement?: ElementRef<HTMLElement>;

  @ViewChild('biographyContent')
  private set biographyContent(element: ElementRef<HTMLElement> | undefined) {
    this.textResizeObserver?.disconnect();
    this.biographyContentElement = element;
    if (element) {
      this.textResizeObserver = new ResizeObserver(() => this.ngZone.run(() => {
        const content = element.nativeElement;
        const lineHeight = parseFloat(getComputedStyle(content).lineHeight);
        this.biographyCanExpand = !!this.biography?.similarArtists.length &&
          content.scrollHeight > lineHeight * 9 + 1;
      }));
      this.textResizeObserver.observe(element.nativeElement);
    }
  }

  protected readonly LoadingState = LoadingState;
  protected readonly similarArtistPreviewCount = 4;
  protected loadingState = LoadingState.LOADING;
  protected biography: ArtistBiography | undefined;
  protected countryName: string | undefined;
  protected countryFlagCode: string | undefined;
  protected paragraphs: ArtistBiographyTextPart[][] = [];
  protected links: {url: string; label: string; icon: string}[] = [];
  protected crop: ArtistBiographyImageCrop | undefined;
  protected imageFailed = false;
  protected imageColor: string | undefined;
  protected biographyCanExpand = false;
  protected biographyExpanded = false;
  protected similarArtistsExpanded = false;

  private biographySubscription: Subscription | undefined;
  private imageResizeObserver: ResizeObserver | undefined;
  private textResizeObserver: ResizeObserver | undefined;
  private biographyContentElement: ElementRef<HTMLElement> | undefined;

  protected get visibleSimilarArtists(): Artist[] {
    const artists = this.biography?.similarArtists ?? [];
    return this.similarArtistsExpanded ? artists : artists.slice(0, this.similarArtistPreviewCount);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['artistId']) {
      this.loadBiography();
    }
  }

  private loadBiography(): void {
    this.biographySubscription?.unsubscribe();
    this.imageResizeObserver?.disconnect();
    this.textResizeObserver?.disconnect();
    this.loadingState = LoadingState.LOADING;
    this.biography = undefined;
    this.crop = undefined;
    this.imageFailed = false;
    this.imageColor = undefined;
    this.biographyCanExpand = false;
    this.biographyExpanded = false;
    this.similarArtistsExpanded = false;
    this.biographySubscription = this.libraryService.getArtistBiography(this.artistId).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: biography => {
        this.biography = biography;
        this.countryFlagCode = this.countryService.getFlagCode(biography.artist.discoveryData?.effectiveCountryCode);
        this.countryName = this.countryService.getName(this.countryFlagCode);
        this.paragraphs = formatArtistBiographyText(biography.text);
        this.links = biography.links.map(link => ({...link, ...ARTIST_BIOGRAPHY_LINKS[link.type]}));
        const spotifyArtistId = biography.artist.discoveryData?.spotifyArtistId;
        if (spotifyArtistId) {
          this.links.push({url: `https://open.spotify.com/artist/${encodeURIComponent(spotifyArtistId)}`,
            label: 'Spotify', icon: 'bi-spotify'});
        }
        this.loadingState = LoadingState.LOADED;
      },
      error: () => this.loadingState = LoadingState.ERROR,
    });
  }

  ngOnDestroy(): void {
    this.imageResizeObserver?.disconnect();
    this.textResizeObserver?.disconnect();
  }

  protected onImageLoaded(image: HTMLImageElement): void {
    const color = dominantImageColor(image);
    this.imageColor = color ? `rgb(${color.join(',')})` : undefined;
    this.updateCrop();
    this.imageResizeObserver?.disconnect();
    this.imageResizeObserver = new ResizeObserver(() => this.ngZone.run(() => this.updateCrop()));
    this.imageResizeObserver.observe(this.element.nativeElement);
  }

  @HostListener('window:resize')
  protected updateCrop(): void {
    const image = this.imageElement?.nativeElement;
    const width = this.element.nativeElement.getBoundingClientRect().width;
    const displayWidth = this.articleElement?.nativeElement.getBoundingClientRect().width;
    if (!image || !width || !displayWidth) {
      return;
    }
    const maxHeight = Math.min(300, window.innerHeight * .38);
    const targetHeight = Math.min(maxHeight, Math.max(180, width * .48));
    const crop = cropArtistBiographyImage(image.naturalWidth, image.naturalHeight, width, targetHeight, maxHeight,
      this.biography?.faces);
    if (crop) {
      const scale = Math.min(1, displayWidth / crop.width);
      const imageWidth = crop.width * scale;
      const top = crop.top * scale;
      const height = Math.min(crop.height, image.naturalHeight * imageWidth / image.naturalWidth - top);
      this.crop = {...crop, width: imageWidth, top, height};
    }
  }

  protected onImageError(): void {
    this.imageFailed = true;
    this.imageColor = undefined;
    this.imageResizeObserver?.disconnect();
  }

  protected toggleBiography(): void {
    this.biographyExpanded = !this.biographyExpanded;
    if (!this.biographyExpanded) {
      this.scrollBackTo(this.biographyContentElement?.nativeElement);
    }
  }

  private scrollBackTo(element: HTMLElement | undefined): void {
    if (element) {
      const scroller = this.scroller.nativeElement;
      const visibleTop = this.topbar.nativeElement.getBoundingClientRect().bottom;
      const top = scroller.scrollTop + element.getBoundingClientRect().top - visibleTop - 16;
      scroller.scrollTop = Math.min(scroller.scrollTop, Math.max(0, top));
    }
  }

  protected toggleSimilarArtists(): void {
    this.similarArtistsExpanded = !this.similarArtistsExpanded;
    if (!this.similarArtistsExpanded) {
      this.scrollBackTo(this.similarArtistsElement?.nativeElement);
    }
  }
}
