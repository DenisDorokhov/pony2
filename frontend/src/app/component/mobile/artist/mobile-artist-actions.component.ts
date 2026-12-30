import {Component, EventEmitter, inject, Input, Output} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {TranslateModule} from '@ngx-translate/core';
import {Artist} from '../../../domain/library.model';
import {UserDto} from '../../../domain/user.dto';
import {AuthenticationService} from '../../../service/authentication.service';
import {LibraryDiscoveryService} from '../../../service/library-discovery.service';
import {MobileViewOverlayService} from '../../../service/mobile/mobile-view-overlay.service';
import {MobileActionArtworkComponent} from '../mobile-action-artwork.component';
import {MobilePanelId} from '../mobile-navigation.model';
import {MobilePanelDirective} from '../mobile-panel.directive';

@Component({
  imports: [MobileActionArtworkComponent, MobilePanelDirective, TranslateModule],
  selector: 'pony-mobile-artist-actions',
  templateUrl: './mobile-artist-actions.component.html',
  styleUrl: './mobile-artist-actions.component.scss',
})
export class MobileArtistActionsComponent {
  @Input({required: true}) artist!: Artist;
  @Input() container?: HTMLElement;
  @Input() playbackDisabled = false;
  @Output() radioRequested = new EventEmitter<void>();
  @Output() shuffleRequested = new EventEmitter<void>();

  protected readonly mobileViewOverlayService = inject(MobileViewOverlayService);
  protected readonly MobilePanelId = MobilePanelId;
  protected readonly discoveryStatus = toSignal(inject(LibraryDiscoveryService).observeDiscoveryStatus());

  private readonly authenticationService = inject(AuthenticationService);

  protected get isAdmin(): boolean {
    return this.authenticationService.currentUser?.role === UserDto.Role.ADMIN;
  }
}
