// ---------------------------------------------------------------------------
// App foreground/background (Stage 52.7). ONE Capacitor App `appStateChange` listener,
// installed on first use, keeps `isAppActive()` current and fans out to subscribers.
// App only; on the website the state stays "active" and nothing fires.
//
// `followAppState` is the shared helper every WebSocket owner uses (the room socket in
// useNetworkGame, the menu presence socket in usePresence) so the server knows when the
// app is not on screen and a push should be sent instead.
// ---------------------------------------------------------------------------
import { nativePlugin } from './native';

interface ListenerHandle { remove(): Promise<void> | void }
interface AppApi {
  addListener(event: 'appStateChange', cb: (s: { isActive: boolean }) => void): Promise<ListenerHandle> | ListenerHandle;
}

let active = true;
let installed = false;
const subscribers = new Set<(active: boolean) => void>();

function ensureListener(): void {
  if (installed) return;
  const app = nativePlugin<AppApi>('App');
  if (!app) return;
  installed = true;
  try {
    void Promise.resolve(app.addListener('appStateChange', (s) => {
      active = !!s?.isActive;
      for (const cb of [...subscribers]) cb(active);
    })).catch(() => { installed = false; });
  } catch { installed = false; }
}

/** False while the app is in the background. Always true on the website. */
export function isAppActive(): boolean {
  return active;
}

/** Calls `cb(isActive)` on every change. Returns an unsubscribe. */
export function subscribeAppActive(cb: (active: boolean) => void): () => void {
  ensureListener();
  subscribers.add(cb);
  return () => { subscribers.delete(cb); };
}

export interface AppStateSender { send(msg: { t: 'APP_STATE'; active: boolean }): void }

/**
 * Keeps one socket owner's server informed: every change is sent on the CURRENT transport
 * (`getTransport()`), and `connected(t)` — call it right after a (re)connect — tells a
 * freshly opened socket that the app is in the background (a new socket is "active" by
 * default on the server). No-op on the website. `stop()` unsubscribes.
 */
export function followAppState(getTransport: () => AppStateSender | null | undefined): {
  connected(t: AppStateSender): void;
  stop(): void;
} {
  const stop = subscribeAppActive((a) => { getTransport()?.send({ t: 'APP_STATE', active: a }); });
  return {
    connected(t) { if (!active) t.send({ t: 'APP_STATE', active: false }); },
    stop,
  };
}

/** Test-only reset. */
export function resetAppActiveForTests(): void {
  active = true;
  installed = false;
  subscribers.clear();
}
