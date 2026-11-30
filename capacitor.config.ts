import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.calcredit.app',
  appName: 'CalCredit',
  webDir: 'dist',
  plugins: {
    FirebaseAuthentication: {
      skipNativeAuth: false,
      providers: ['google.com', 'microsoft.com'],
      serverClientId: '1021203430303-8jvshisq9hq4h2br0q9621mb225b5hfl.apps.googleusercontent.com',
    },
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 2000,
    },
  },
};

export default config;
