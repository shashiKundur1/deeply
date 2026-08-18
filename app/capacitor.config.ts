import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.shashidev.deeply',
  appName: 'Deeply',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    CapacitorHttp: { enabled: false },
    SplashScreen: {
      launchShowDuration: 900,
      backgroundColor: '#1a1423',
      showSpinner: false,
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_solace',
      iconColor: '#F5A76C',
    },
  },
};

export default config;
