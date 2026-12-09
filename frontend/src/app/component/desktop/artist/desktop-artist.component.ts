import {Component, inject, Input, OnDestroy, OnInit} from '@angular/core';
import {Subscription} from 'rxjs';
import {Artist} from '../../../domain/library.model';
import {LibraryService} from '../../../service/library.service';
import {PlaybackService} from '../../../service/playback.service';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {UnknownArtistPipe} from '../../common/unknown-artist.pipe';
import {PlaybackState} from '../../../service/audio-player.service';
import {shouldShowNewIndicator} from '../../../utils/indicator.utils';
import {InstallationService} from '../../../service/installation.service';
import {DesktopSelectableButtonDirective} from '../common/desktop-selectable-button.directive';
import {NgbModal} from '@ng-bootstrap/ng-bootstrap';
import {DesktopArtworkComponent} from '../desktop-artwork.component';

@Component({
  imports: [DesktopSelectableButtonDirective, TranslateModule, ImageLoaderComponent, UnknownArtistPipe],
  selector: 'pony-desktop-artist',
  templateUrl: './desktop-artist.component.html',
  styleUrls: ['./desktop-artist.component.scss'],
  host: {
    '[class.selected]': 'selected',
    '[class.current]': 'playbackState === PlaybackState.LOADING || playbackState === PlaybackState.PLAYING || playbackState === PlaybackState.PAUSED'
  }
})
export class DesktopArtistComponent implements OnInit, OnDestroy {

  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly translateService = inject(TranslateService);
  private readonly installationService = inject(InstallationService);
  private readonly modal = inject(NgbModal);

  static readonly HEIGHT = 69;

  PlaybackState = PlaybackState;

  genreNames: string[] = [];

  showNewIndicator = false;

  private _artist!: Artist;

  get artist(): Artist {
    return this._artist;
  }

  @Input()
  set artist(artist: Artist) {

    this._artist = artist;

    this.showNewIndicator = shouldShowNewIndicator(artist.updateDate, this.installationService.installationStatus) ||
      shouldShowNewIndicator(artist.creationDate, this.installationService.installationStatus);

    this.genreNames = this.artist.genres.map(genre => {
      if (genre.name) {
        return genre.name;
      }
      return this.translateService.instant('library.genre.unknownLabel');
    });

    this.selected = this.libraryService.selectedArtist?.id === this.artist.id;

    if (this.playbackService.lastPlaybackEvent.song?.album.artist.id === this.artist.id) {
      this.playbackState = this.playbackService.lastPlaybackEvent.state;
    } else {
      this.playbackState = undefined;
    }
  }

  selected = false;
  playbackState: PlaybackState | undefined;

  private selectedArtistSubscription: Subscription | undefined;
  private playbackEventSubscription: Subscription | undefined;

  ngOnInit(): void {
    this.selectedArtistSubscription = this.libraryService.observeSelectedArtist()
      .subscribe(artist => {
        this.selected = artist != null && artist.id === this.artist.id;
      });
    this.playbackEventSubscription = this.playbackService.observePlaybackEvent()
      .subscribe(playbackEvent => {
        if (playbackEvent.song && playbackEvent.song.album.artist.id === this.artist.id) {
          this.playbackState = playbackEvent.state;
        } else {
          this.playbackState = undefined;
        }
      });
  }

  ngOnDestroy(): void {
    this.selectedArtistSubscription?.unsubscribe();
    this.playbackEventSubscription?.unsubscribe();
  }

  select(event?: MouseEvent) {
    if (event?.altKey) {
      event.preventDefault();
      return;
    }
    this.libraryService.selectArtistAndMakeDefault(this.artist);
  }

  openArtwork(event: MouseEvent) {
    if (event.altKey) {
      event.preventDefault();
      return;
    }
    const artworkUrl = this.artist.discoveryData?.avatarExternalImageUrl || this.artist.largeArtworkUrl;
    if (artworkUrl) {
      event.stopPropagation();
      const modalRef = this.modal.open(DesktopArtworkComponent, {size: '400px'});
      const desktopArtworkComponent: DesktopArtworkComponent = modalRef.componentInstance;
      desktopArtworkComponent.url = artworkUrl;
    }
  }
}
