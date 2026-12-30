import {Component, DestroyRef, ElementRef, inject, Input, OnDestroy, OnInit, ViewChild} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {NavigationEnd, Router, RouterLink} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {combineLatest, filter, fromEvent, Subscription, take, takeUntil, timer} from 'rxjs';
import {PlaylistDto} from '../../../domain/library.dto';
import {Playlist, PlaylistSongs} from '../../../domain/library.model';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {MobilePanelId} from '../mobile-navigation.model';
import {PlaylistService} from '../../../service/playlist.service';
import {NoContentIndicatorComponent} from '../../common/no-content-indicator.component';
import {MobileMenuButtonComponent} from '../mobile-menu-button.component';
import {MobilePanelDirective} from '../mobile-panel.directive';
import {MobilePlaylistActionsComponent} from './mobile-playlist-actions.component';
import {MobilePlaylistEditComponent} from './mobile-playlist-edit.component';

@Component({
  imports: [
    MobileMenuButtonComponent, MobilePanelDirective, MobilePlaylistActionsComponent, MobilePlaylistEditComponent,
    NoContentIndicatorComponent, RouterLink, TranslateModule,
  ],
  selector: 'pony-mobile-playlists',
  templateUrl: './mobile-playlists.component.html',
  styleUrl: './mobile-playlists.component.scss',
})
export class MobilePlaylistsComponent implements OnInit, OnDestroy {

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly PlaylistType = PlaylistDto.Type;
  protected playlists: Playlist[] = [];
  protected likePlaylist: PlaylistSongs | undefined;
  protected actionPlaylist: Playlist | undefined;
  protected playlistPress: {x: number; y: number; timer: Subscription; triggered: boolean} | undefined;

  private readonly playlistService = inject(PlaylistService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('scroller', {static: true}) private scroller!: ElementRef<HTMLElement>;

  private scrollOffset = 0;
  private scrollFrame: number | undefined;
  private _active = false;

  @Input()
  get active(): boolean {
    return this._active;
  }

  set active(active: boolean) {
    if (!active) {
      this.cancelPlaylistPress();
    }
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
      this.likePlaylist = likePlaylist;
      const favorites = playlists.find(playlist => playlist.type === PlaylistDto.Type.LIKE) ?? likePlaylist?.playlist;
      this.playlists = playlists.filter(playlist => playlist.type === PlaylistDto.Type.NORMAL);
      if (favorites) {
        this.playlists.unshift(favorites);
      }
      if (this.actionPlaylist) {
        this.actionPlaylist = this.playlists.find(playlist => playlist.id === this.actionPlaylist?.id);
      }
    });
  }

  ngOnDestroy(): void {
    if (this.scrollFrame !== undefined) {
      cancelAnimationFrame(this.scrollFrame);
    }
  }

  protected startPlaylistPress(event: TouchEvent, playlist: Playlist): void {
    this.cancelPlaylistPress();
    if (event.touches.length !== 1) {
      return;
    }
    this.playlistPress = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
      triggered: false,
      timer: timer(500).pipe(
        takeUntil(fromEvent(this.scroller.nativeElement, 'scroll')),
        takeUntilDestroyed(this.destroyRef),
      ).subscribe(() => {
        if (this.playlistPress && this.active && this.playlists.includes(playlist)) {
          this.playlistPress.triggered = true;
          this.showPlaylistActions(playlist);
        }
      }),
    };
  }

  protected movePlaylistPress(event: TouchEvent): void {
    if (!this.playlistPress || this.playlistPress.triggered) {
      return;
    }
    if (event.touches.length !== 1 ||
        Math.hypot(event.touches[0].clientX - this.playlistPress.x, event.touches[0].clientY - this.playlistPress.y) > 10) {
      this.cancelPlaylistPress();
    }
  }

  protected endPlaylistPress(event: TouchEvent): void {
    if (this.playlistPress?.triggered) {
      event.preventDefault();
    }
    this.cancelPlaylistPress();
  }

  protected cancelPlaylistPress(): void {
    this.playlistPress?.timer.unsubscribe();
    this.playlistPress = undefined;
  }

  protected async showPlaylistActions(playlist: Playlist): Promise<void> {
    if (await this.mobileViewOverlayService.show(MobilePanelId.PLAYLIST_ACTIONS)) {
      this.actionPlaylist = playlist;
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
