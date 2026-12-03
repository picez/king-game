/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** Set to 'native' by the Capacitor app build (Stage 51). */
  readonly VITE_APP_TARGET?: 'native';
  /** '1' when the app build found mobile/android/app/google-services.json (Stage 52.7). */
  readonly VITE_PUSH?: string;
}
