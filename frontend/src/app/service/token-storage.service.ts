import {inject, Injectable, InjectionToken} from '@angular/core';
import {CookieService} from 'ngx-cookie';

export interface TokenStorageService {
  accessToken: string | undefined;
  staticToken: string | undefined;
}

export const TokenStorageService = new InjectionToken<TokenStorageService>('TokenStorageService');

@Injectable()
export class BrowserTokenStorageService implements TokenStorageService {

  private readonly cookieService = inject(CookieService);

  private static readonly ACCESS_TOKEN_LOCAL_STORAGE_KEY: string = 'pony2.AuthenticationService.accessToken';
  private static readonly STATIC_TOKEN_LOCAL_STORAGE_KEY: string = 'pony2.AuthenticationService.staticToken';

  private static readonly STATIC_TOKEN_COOKIE_KEY: string = 'pony2.staticToken';

  private _accessToken: string | undefined;
  private _staticToken: string | undefined;

  constructor() {
    this._accessToken = localStorage.getItem(BrowserTokenStorageService.ACCESS_TOKEN_LOCAL_STORAGE_KEY) ?? undefined;
    this._staticToken = localStorage.getItem(BrowserTokenStorageService.STATIC_TOKEN_LOCAL_STORAGE_KEY) ?? undefined;
    this.cookieService.put(BrowserTokenStorageService.STATIC_TOKEN_COOKIE_KEY, this._staticToken);
  }

  get accessToken(): string | undefined {
    return this._accessToken;
  }

  set accessToken(accessToken: string | undefined) {
    if (accessToken) {
      localStorage.setItem(BrowserTokenStorageService.ACCESS_TOKEN_LOCAL_STORAGE_KEY, accessToken);
    } else {
      localStorage.removeItem(BrowserTokenStorageService.ACCESS_TOKEN_LOCAL_STORAGE_KEY);
    }
    this._accessToken = accessToken;
  }

  get staticToken(): string | undefined {
    return this._staticToken;
  }

  set staticToken(staticToken: string | undefined) {
    if (staticToken) {
      localStorage.setItem(BrowserTokenStorageService.STATIC_TOKEN_LOCAL_STORAGE_KEY, staticToken);
      this.cookieService.put(BrowserTokenStorageService.STATIC_TOKEN_COOKIE_KEY, staticToken);
    } else {
      localStorage.removeItem(BrowserTokenStorageService.STATIC_TOKEN_LOCAL_STORAGE_KEY);
      this.cookieService.remove(BrowserTokenStorageService.STATIC_TOKEN_COOKIE_KEY);
    }
    this._staticToken = staticToken;
  }
}
