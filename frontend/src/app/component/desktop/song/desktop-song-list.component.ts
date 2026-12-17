import {Component, EventEmitter, Input, Output} from '@angular/core';
import {Song} from '../../../domain/library.model';
import {DesktopSongComponent} from './desktop-song.component';

@Component({
  imports: [DesktopSongComponent],
  selector: 'pony-desktop-song-list',
  templateUrl: './desktop-song-list.component.html',
  styleUrls: ['./desktop-song-list.component.scss']
})
export class DesktopSongListComponent {

  @Input() caption!: string;
  @Input() songs!: Song[];
  @Input() showArtist!: boolean;
  @Input() maxColumns!: number;

  @Output() switchQueueRequested = new EventEmitter<Song>();

  protected trackByIndex(index: number) {
    return index;
  }

  protected switchQueue(song: Song) {
    this.switchQueueRequested.emit(song);
  }
}
