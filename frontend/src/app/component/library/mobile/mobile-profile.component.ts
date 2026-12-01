import {Location} from '@angular/common';
import {Component, inject} from '@angular/core';
import {Router} from '@angular/router';
import {AuthenticationService} from '../../../service/authentication.service';
import {MobileOverlayService} from '../../../service/mobile-overlay.service';
import {CurrentUserComponent} from '../modal/current-user.component';
import {OpenSubsonicApiKeyComponent} from '../modal/open-subsonic-api-key.component';
import {MobilePanelDirective} from './mobile-panel.directive';

@Component({
  imports: [CurrentUserComponent, MobilePanelDirective, OpenSubsonicApiKeyComponent],
  selector: 'pony-mobile-profile',
  template: `
    <pony-current-user (saved)="returnToSettings()" (apiKeyGenerated)="showApiKey($event)" />

    @if (apiKey && overlays.has('api-key')) {
      <ng-template ponyMobilePanel="api-key" [modalOptions]="{centered: true}">
        <pony-open-subsonic-api-key [apiKey]="apiKey" />
      </ng-template>
    }
  `,
})
export class MobileProfileComponent {

  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly authenticationService = inject(AuthenticationService);
  protected readonly overlays = inject(MobileOverlayService);
  protected apiKey: string | undefined;

  protected returnToSettings(): void {
    this.authenticationService.authenticate().subscribe();
    const state = this.location.getState() as {returnToSettings?: boolean} | null;
    if (state?.returnToSettings) {
      this.location.back();
    } else {
      this.router.navigate(['/library/m/settings'], {replaceUrl: true});
    }
  }

  protected showApiKey(apiKey: string): void {
    this.apiKey = apiKey;
    this.overlays.show('api-key');
  }
}
