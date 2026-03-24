import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId:   'com.stackrush.tapbuild',
  appName: 'Stack Rush',
  webDir:  'dist',              // Vite build output directory
  server: {
    androidScheme: 'https',    // Required for Android API 30+
  },
  plugins: {
    AdMob: {
      // ── Replace with real App IDs before App Store / Play Store submission ──
      // These are Google's official test app IDs (safe for dev, earn $0)
      appId: {
        ios:     'ca-app-pub-7120590737445083~5021389476',
        android: 'ca-app-pub-7120590737445083~5021389476', // ⚠️ Android 앱 별도 등록 후 교체 필요
      },
      // tagForChildDirectedTreatment: false,   // COPPA — set true for kids apps
      // tagForUnderAgeOfConsent: false,         // GDPR — set true for EU under-age
    },
  },
};

export default config;
