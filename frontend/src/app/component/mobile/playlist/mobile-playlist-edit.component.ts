import {DatePipe} from '@angular/common';
import {afterNextRender, Component, ElementRef, inject, input, OnInit, viewChild} from '@angular/core';
import {FormBuilder, ReactiveFormsModule} from '@angular/forms';
import {NgbActiveOffcanvas} from '@ng-bootstrap/ng-bootstrap';
import {TranslateModule} from '@ngx-translate/core';
import {ErrorDto} from '../../../domain/common.dto';
import {LoadingState} from '../../../domain/common.model';
import {Playlist, Song} from '../../../domain/library.model';
import {PlaylistService} from '../../../service/playlist.service';
import {ErrorContainerComponent} from '../../common/error-container.component';
import {ErrorIndicatorComponent} from '../../common/error-indicator.component';
import {LoadingIndicatorComponent} from '../../common/loading-indicator.component';

@Component({
  imports: [DatePipe, ErrorContainerComponent, ErrorIndicatorComponent, LoadingIndicatorComponent, ReactiveFormsModule, TranslateModule],
  selector: 'pony-mobile-playlist-edit',
  templateUrl: './mobile-playlist-edit.component.html',
  styleUrl: './mobile-playlist-edit.component.scss',
})
export class MobilePlaylistEditComponent implements OnInit {

  readonly playlist = input<Playlist>();
  readonly songs = input<readonly Song[]>();

  protected readonly activeOffcanvas = inject(NgbActiveOffcanvas);
  protected readonly form = inject(FormBuilder).nonNullable.group({name: ''});
  protected readonly LoadingState = LoadingState;
  protected loadingState = LoadingState.LOADED;
  protected error: ErrorDto | undefined;

  private readonly playlistService = inject(PlaylistService);
  private readonly nameInput = viewChild.required<ElementRef<HTMLInputElement>>('nameInput');

  constructor() {
    afterNextRender(() => this.nameInput().nativeElement.focus());
  }

  ngOnInit(): void {
    this.form.controls.name.setValue(this.playlist()?.name ?? '');
  }

  protected save(): void {
    if (this.loadingState === LoadingState.LOADING) {
      return;
    }

    const {name} = this.form.getRawValue();
    const playlist = this.playlist();
    const songs = this.songs();
    const saveRequest = playlist ? this.playlistService.updatePlaylist({
      id: playlist.id,
      overrideName: name,
      overriddenSongIds: songs?.map(song => ({id: undefined, songId: song.id})),
    }) : this.playlistService.createNormalPlaylist({
      name,
      songIds: songs?.map(song => song.id) ?? [],
    });

    this.error = undefined;
    this.loadingState = LoadingState.LOADING;
    saveRequest.subscribe({
      next: result => this.activeOffcanvas.close(result),
      error: error => {
        this.error = error;
        this.loadingState = this.error?.code === ErrorDto.Code.VALIDATION ? LoadingState.LOADED : LoadingState.ERROR;
      },
    });
  }
}
