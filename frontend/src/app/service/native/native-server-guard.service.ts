import {inject, Injectable} from '@angular/core';
import {CanMatch, GuardResult, Route, Router} from '@angular/router';
import {InstallationService} from '../installation.service';

@Injectable({
  providedIn: 'root'
})
export class NativeServerGuard implements CanMatch {

  private readonly installationService = inject(InstallationService);
  private readonly router = inject(Router);

  canMatch(route: Route): GuardResult {
    const installed = this.installationService.installationStatus?.installed;
    if (typeof installed !== 'boolean') {
      return this.router.createUrlTree(['/server']);
    }
    if (route.path === 'install') {
      return !installed || this.router.createUrlTree(['/library']);
    }
    return installed || this.router.createUrlTree(['/install']);
  }
}
