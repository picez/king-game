// Stage 51.8 — Capacitor config for the Card Majlis Android app.
// The web bundle comes from the root `npm run build:app` (dist-app/).
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.cardmajlis.app',
  appName: 'Card Majlis',
  webDir: '../dist-app',
  android: { allowMixedContent: false },
  server: { androidScheme: 'https' },
  // The app is always dark (Midnight navy): style DARK = light bar icons whatever the phone theme.
  // Inset handling is left at the plugin default so the safe-area insets are unchanged.
  plugins: {
    SystemBars: { style: 'DARK' },
    // Stage 52.1: Midnight splash; main.tsx calls SplashScreen.hide() after the first render,
    // the timed auto-hide is only a safety net if the web bundle never gets that far.
    SplashScreen: { launchAutoHide: true, launchShowDuration: 4000, backgroundColor: '#0B0E15' },
  },
};

export default config;
