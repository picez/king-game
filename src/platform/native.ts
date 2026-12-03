// ---------------------------------------------------------------------------
// Native platform seam (Stage 51.1). The Capacitor Android app bundles the web app;
// this module is the ONE place web code asks "am I in the app?" and reaches native
// plugins through the `window.Capacitor` bridge global (never import @capacitor/*).
// `VITE_APP_TARGET` is read at CALL time so tests can stub it.
// ---------------------------------------------------------------------------

declare const __APP_VERSION__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';

export const SERVER_HTTP = 'https://king-game-cqgd.onrender.com';

const TOKEN_KEY = 'cardMajlis.appToken';

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  Plugins?: Record<string, unknown>;
}

function bridge(): CapacitorBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { Capacitor?: CapacitorBridge }).Capacitor ?? null;
}

/** True inside the bundled Capacitor app. */
export function isNativeApp(): boolean {
  if (import.meta.env.VITE_APP_TARGET === 'native') return true;
  return !!bridge()?.isNativePlatform?.();
}

/** Uploaded-avatar URLs are root-relative (`/api/...`); in the app they must hit the server. */
export function serverMediaUrl(url: string | null): string | null {
  if (url && isNativeApp() && url.startsWith('/api/')) return SERVER_HTTP + url;
  return url;
}

export function nativePlugin<T>(name: 'App' | 'Browser' | 'Preferences' | 'SplashScreen' | 'KeepAwake' | 'Share' | 'InAppReview' | 'AppUpdate' | 'PushNotifications'): T | null {
  return (bridge()?.Plugins?.[name] as T | undefined) ?? null;
}

interface PreferencesApi {
  get(o: { key: string }): Promise<{ value: string | null }>;
  set(o: { key: string; value: string }): Promise<void>;
  remove(o: { key: string }): Promise<void>;
}

let memToken: string | null = null;
/** Bumped by every save so a slower in-flight load never overwrites a newer token. */
let tokenVersion = 0;

function ls(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export async function loadAppToken(): Promise<string | null> {
  const prefs = nativePlugin<PreferencesApi>('Preferences');
  const startedAt = tokenVersion;
  let v: string | null = null;
  try {
    v = prefs ? (await prefs.get({ key: TOKEN_KEY })).value : ls()?.getItem(TOKEN_KEY) ?? null;
  } catch { v = null; }
  if (startedAt === tokenVersion) memToken = v || null;
  return memToken;
}

export async function saveAppToken(t: string | null): Promise<void> {
  tokenVersion++;
  memToken = t || null;
  const prefs = nativePlugin<PreferencesApi>('Preferences');
  try {
    if (prefs) {
      if (memToken) await prefs.set({ key: TOKEN_KEY, value: memToken });
      else await prefs.remove({ key: TOKEN_KEY });
    } else if (memToken) ls()?.setItem(TOKEN_KEY, memToken);
    else ls()?.removeItem(TOKEN_KEY);
  } catch { /* non-fatal: the in-memory copy still works this session */ }
}

/** In-memory copy kept by load/save (for the fetch patch). */
export function getAppTokenSync(): string | null {
  return memToken;
}
