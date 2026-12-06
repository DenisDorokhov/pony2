import {inject, Injectable} from '@angular/core';
import {CanMatch, GuardResult, Router} from '@angular/router';
import {InstallationService} from '../installation.service';

@Injectable({
  providedIn: 'root'
})
export class NativeServerGuard implements CanMatch {

  private readonly installationService = inject(InstallationService);
  private readonly router = inject(Router);

  canMatch(): GuardResult {
    return this.installationService.installationStatus?.installed === true ||
      this.router.createUrlTree(['/server']);
  }
}
