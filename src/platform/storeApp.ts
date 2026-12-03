// ---------------------------------------------------------------------------
// Store-app detection (Stage 50). The Google Play / App Store builds wrap the same
// site, but some content stays web-only — today the chat stickers (third-party GIFs).
//
// A page counts as the store app when ANY of these holds:
//   • it was launched with `?app=android|ios` (the TWA start URL carries it);
//   • `document.referrer` is `android-app://…` (a TWA launch, also for builds made
//     before the start URL had the flag, and for deep links opened in the app);
//   • a native shell (Capacitor) reports a native platform.
// The answer is remembered in sessionStorage — NOT localStorage: a TWA shares Chrome's
// storage with the website, and the site in a normal Chrome tab must keep its stickers.
// ---------------------------------------------------------------------------

export type StoreApp = 'android' | 'ios' | null;

const KEY = 'cardMajlis.storeApp';

export interface StoreAppEnv {
  search: string;
  referrer: string;
  /** `window.Capacitor` when a native shell injected it. */
  capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } | null;
  session?: { getItem(k: string): string | null; setItem(k: string, v: string): void } | null;
}

/** Pure: which store app (if any) this page runs in. */
export function detectStoreApp(env: StoreAppEnv): StoreApp {
  const flag = new URLSearchParams(env.search).get('app');
  if (flag === 'android' || flag === 'ios') return flag;
  if (env.referrer.startsWith('android-app://')) return 'android';
  const cap = env.capacitor;
  if (cap?.isNativePlatform?.()) return cap.getPlatform?.() === 'ios' ? 'ios' : 'android';
  const saved = env.session?.getItem(KEY) ?? null;
  return saved === 'android' || saved === 'ios' ? saved : null;
}

let cached: StoreApp | undefined;

/** The store app this page runs in, detected once per page load and kept for the tab. */
export function storeApp(): StoreApp {
  if (cached !== undefined) return cached;
  // The bundled Capacitor app (Stage 51) is always a store app.
  if (import.meta.env.VITE_APP_TARGET === 'native') return (cached = 'android');
  if (typeof window === 'undefined') return (cached = null);
  let session: StoreAppEnv['session'] = null;
  try { session = window.sessionStorage; } catch { /* storage blocked */ }
  cached = detectStoreApp({
    search: window.location.search,
    referrer: document.referrer ?? '',
    capacitor: (window as unknown as { Capacitor?: StoreAppEnv['capacitor'] }).Capacitor ?? null,
    session,
  });
  if (cached) { try { session?.setItem(KEY, cached); } catch { /* non-fatal */ } }
  return cached;
}

/** Chat stickers are web-only: hidden in the store apps (owner decision 2026-12-03). */
export function stickersAllowed(): boolean {
  return storeApp() === null;
}

/** Test seam. */
export function resetStoreAppCache(): void { cached = undefined; }
