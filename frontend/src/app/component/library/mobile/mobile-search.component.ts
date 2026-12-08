import {Component, DestroyRef, ElementRef, inject, Input, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {RouterLink} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {catchError, distinctUntilChanged, EMPTY, map, Subject, switchMap, timer} from 'rxjs';
import {LoadingState} from '../../../domain/common.model';
import {SearchResult, Song} from '../../../domain/library.model';
import {UnknownAlbumPipe} from '../../../pipe/unknown-album.pipe';
import {UnknownArtistPipe} from '../../../pipe/unknown-artist.pipe';
import {UnknownSongPipe} from '../../../pipe/unknown-song.pipe';
import {LibraryService} from '../../../service/library.service';
import {PlaylistService} from '../../../service/playlist.service';
import {ThemeService} from '../../../service/theme.service';
import {AutoFocusDirective} from '../../common/auto-focus.directive';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';

@Component({
  imports: [
    RouterLink, TranslateModule, AutoFocusDirective, ImageLoaderComponent, LoadingIndicatorComponent,
    ErrorIndicatorComponent, NoContentIndicatorComponent, UnknownArtistPipe, UnknownAlbumPipe, UnknownSongPipe,
  ],
  selector: 'pony-mobile-search',
  templateUrl: './mobile-search.component.html',
  styleUrl: './mobile-search.component.scss',
})
export class MobileSearchComponent implements OnInit {

  private readonly libraryService = inject(LibraryService);
  private readonly playlistService = inject(PlaylistService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly queryChanges = new Subject<string>();
  private scrollOffset = 0;
  private _active = false;

  protected readonly themeService = inject(ThemeService);

  @ViewChild('results', {static: true})
  private results!: ElementRef<HTMLElement>;

  protected readonly LoadingState = LoadingState;
  protected query = '';
  protected loadingState: LoadingState | undefined;
  protected searchResult: SearchResult | undefined;
  protected likedSongIds = new Set<string>();

  @Input()
  get active(): boolean {
    return this._active;
  }

  set active(active: boolean) {
    if (!active && this.results?.nativeElement.clientHeight) {
      this.scrollOffset = this.results.nativeElement.scrollTop;
    }
    this._active = active;
    if (active && this.scrollOffset) {
      requestAnimationFrame(() => {
        if (this.active) {
          this.results.nativeElement.scrollTop = this.scrollOffset;
        }
      });
    }
  }

  ngOnInit(): void {
    this.queryChanges.pipe(
      map(query => query.trim()),
      distinctUntilChanged(),
      switchMap(query => {
        this.searchResult = undefined;
        if (query.length < 2) {
          this.loadingState = undefined;
          return EMPTY;
        }
        this.loadingState = LoadingState.LOADING;
        return timer(200).pipe(
          switchMap(() => this.libraryService.search(query)),
          catchError(() => {
            this.loadingState = LoadingState.ERROR;
            return EMPTY;
          }),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(result => {
      this.searchResult = result;
      this.loadingState = result.artists.length || result.songs.length || result.albums.length ?
        LoadingState.LOADED : LoadingState.EMPTY;
    });
    this.playlistService.observeLikePlaylist().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(playlist => {
      this.likedSongIds = new Set(playlist?.songs.map(entry => entry.song.id));
    });
  }

  protected search(query: string): void {
    this.query = query;
    this.queryChanges.next(query);
  }

  protected isTopTrack(song: Song): boolean {
    return this.libraryService.isTopTrack(song);
  }
}
