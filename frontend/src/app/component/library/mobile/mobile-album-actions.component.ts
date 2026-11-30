import {Component, EventEmitter, inject, Input, OnChanges, OnDestroy, Output, SimpleChanges, TemplateRef} from '@angular/core';
import {NgbActiveOffcanvas, NgbOffcanvas, NgbOffcanvasRef} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {merge, Subscription, take} from 'rxjs';
import {AlbumSongs, Song} from '../../../domain/library.model';
import {UnknownAlbumPipe} from '../../../pipe/unknown-album.pipe';
import {LibraryService} from '../../../service/library.service';
import {PlaybackService} from '../../../service/playback.service';
import {ImageLoaderComponent} from '../../common/image-loader.component';
import {MobilePlaylistAddSongComponent} from './mobile-playlist-add-song.component';

@Component({
  imports: [ImageLoaderComponent, TranslateModule, UnknownAlbumPipe],
  selector: 'pony-mobile-album-actions',
  templateUrl: './mobile-album-actions.component.html',
  styleUrl: './mobile-album-actions.component.scss',
})
export class MobileAlbumActionsComponent implements OnChanges, OnDestroy {

  private readonly libraryService = inject(LibraryService);
  private readonly playbackService = inject(PlaybackService);
  private readonly offcanvas = inject(NgbOffcanvas);
  private actionsRef: NgbOffcanvasRef | undefined;
  private playlistPickerSubscription: Subscription | undefined;

  @Input({required: true})
  albumSongs!: AlbumSongs;

  @Output() switchQueueRequested = new EventEmitter<Song>();

  ngOnChanges(changes: SimpleChanges): void {
    const previousAlbumSongs: AlbumSongs | undefined = changes['albumSongs']?.previousValue;
    if (previousAlbumSongs && previousAlbumSongs.album.id !== this.albumSongs.album.id) {
      this.dismissActions();
    }
  }

  ngOnDestroy(): void {
    this.dismissActions();
  }

  private dismissActions(): void {
    this.playlistPickerSubscription?.unsubscribe();
    this.playlistPickerSubscription = undefined;
    this.actionsRef?.dismiss();
  }

  protected showActions(template: TemplateRef<unknown>): void {
    const panel = this.offcanvas.open(template, {position: 'bottom', panelClass: 'h-auto rounded-top-4'});
    this.actionsRef = panel;
    merge(panel.closed, panel.dismissed).pipe(take(1)).subscribe(() => this.actionsRef = undefined);
  }

  protected playNext(): void {
    this.playbackService.playListNext(this.albumSongs.songs);
  }

  protected switchQueue(): void {
    const firstSong = this.albumSongs.songs[0];
    if (firstSong) {
      this.switchQueueRequested.emit(firstSong);
    }
  }

  protected addToQueue(): void {
    this.playbackService.addListToQueue(this.albumSongs.songs);
  }

  protected createQueue(): void {
    const songs = this.albumSongs.songs;
    if (songs.length) {
      this.playbackService.createListQueue(songs);
    }
  }

  protected download(): void {
    this.libraryService.downloadAlbum(this.albumSongs.album.id);
  }

  protected selectOrCreatePlaylist(panel: NgbActiveOffcanvas): void {
    const actionsRef = this.actionsRef;
    if (!actionsRef) {
      return;
    }
    const songs = this.albumSongs.songs;
    this.playlistPickerSubscription = actionsRef.hidden.pipe(take(1))
      .subscribe(() => {
        this.playlistPickerSubscription = undefined;
        const picker = this.offcanvas.open(MobilePlaylistAddSongComponent, {position: 'bottom', panelClass: 'h-auto rounded-top-4'});
        this.actionsRef = picker;
        (picker.componentInstance as MobilePlaylistAddSongComponent).songs = songs;
        merge(picker.closed, picker.dismissed).pipe(take(1)).subscribe(() => this.actionsRef = undefined);
      });
    panel.close();
  }
}
