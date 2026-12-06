import type {CapacitorConfig} from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'net.dorokhov.pony2',
  appName: 'Pony',
  webDir: 'dist/android/browser',
  android: {
    path: '../android',
    loggingBehavior: 'none',
  },
  plugins: {
    CapacitorCookies: {
      disabled: true,
    },
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
