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
    /**
     * Elena's between-sessions work, running when the app is closed.
     *
     * Backed by WorkManager on Android, so it survives the app being swiped away
     * and survives a reboot. Fifteen minutes is the floor Android enforces on
     * periodic work; asking for less does not make it run sooner. The task itself
     * is one Gemini call and is expected to take a second or two, well inside the
     * budget the plugin allows.
     */
    BackgroundRunner: {
      label: 'com.shashidev.deeply.prepare',
      src: 'runner.js',
      event: 'prepare',
      repeat: true,
      interval: 15,
      autoStart: true,
    },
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
