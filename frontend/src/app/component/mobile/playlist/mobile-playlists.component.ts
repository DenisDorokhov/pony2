import {Component, DestroyRef, ElementRef, inject, Input, OnDestroy, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationEnd, Router, RouterLink} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {combineLatest, filter, take} from 'rxjs';
import {PlaylistDto} from '../../../domain/library.dto';
import {Playlist, PlaylistSongs} from '../../../domain/library.model';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {MobilePanelId} from '../mobile-navigation.model';
import {PlaylistService} from '../../../service/playlist.service';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobilePlaylistEditComponent} from './mobile-playlist-edit.component';

@Component({
  imports: [MobilePanelDirective, MobilePlaylistEditComponent, NoContentIndicatorComponent, RouterLink, TranslateModule],
  selector: 'pony-mobile-playlists',
  templateUrl: './mobile-playlists.component.html',
  styleUrl: './mobile-playlists.component.scss',
})
export class MobilePlaylistsComponent implements OnInit, OnDestroy {

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;

  private readonly playlistService = inject(PlaylistService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('scroller', {static: true}) private scroller!: ElementRef<HTMLElement>;

  private scrollOffset = 0;
  private scrollFrame: number | undefined;
  private _active = false;

  protected readonly PlaylistType = PlaylistDto.Type;
  protected playlists: Playlist[] = [];

  @Input()
  get active(): boolean {
    return this._active;
  }

  set active(active: boolean) {
    if (!active && this.scroller?.nativeElement.clientHeight) {
      this.scrollOffset = this.scroller.nativeElement.scrollTop;
    }
    this._active = active;
    if (active && this.scrollOffset) {
      this.scrollFrame = requestAnimationFrame(() => {
        this.scrollFrame = undefined;
        if (this.active) {
          this.scroller.nativeElement.scrollTop = this.scrollOffset;
        }
      });
    }
  }

  ngOnInit(): void {
    combineLatest([this.playlistService.observePlaylists(), this.playlistService.observeLikePlaylist()]).pipe(
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(([playlists, likePlaylist]) => {
      const favorites = playlists.find(playlist => playlist.type === PlaylistDto.Type.LIKE) ?? likePlaylist?.playlist;
      this.playlists = playlists.filter(playlist => playlist.type === PlaylistDto.Type.NORMAL);
      if (favorites) {
        this.playlists.unshift(favorites);
      }
    });
  }

  ngOnDestroy(): void {
    if (this.scrollFrame !== undefined) {
      cancelAnimationFrame(this.scrollFrame);
    }
  }

  protected openCreatedPlaylist(result: unknown): void {
    if (result instanceof PlaylistSongs) {
      this.router.events.pipe(
        filter(event => event instanceof NavigationEnd),
        take(1),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => {
        if (this.router.url === '/library/m/playlists') {
          this.router.navigate(['/library/m/playlist', result.playlist.id]);
        }
      });
    }
  }
}
