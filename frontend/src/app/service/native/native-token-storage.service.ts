import {Injectable} from '@angular/core';
import {TokenStorageService} from '../token-storage.service';

@Injectable()
export class NativeTokenStorageService implements TokenStorageService {
  accessToken: string | undefined;
  staticToken: string | undefined;
}
