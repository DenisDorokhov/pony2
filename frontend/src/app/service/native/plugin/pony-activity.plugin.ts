import {registerPlugin} from '@capacitor/core';
import type {Theme} from '../../theme.service';

export const ponyActivity = registerPlugin<{
  setTheme(options: {theme: Theme; followSystem: boolean}): Promise<void>;
  clearNavigationHistory(): Promise<void>;
}>('PonyActivity');
