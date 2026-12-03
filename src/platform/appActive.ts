// ---------------------------------------------------------------------------
// App foreground/background (Stage 52.7). Calls `cb(isActive)` on every Capacitor
// App `appStateChange`. App only; on the website it never fires. Returns an unsubscribe.
// ---------------------------------------------------------------------------
import { nativePlugin } from './native';

interface ListenerHandle { remove(): Promise<void> | void }
interface AppApi {
  addListener(event: 'appStateChange', cb: (s: { isActive: boolean }) => void): Promise<ListenerHandle> | ListenerHandle;
}

export function subscribeAppActive(cb: (active: boolean) => void): () => void {
  const app = nativePlugin<AppApi>('App');
  if (!app) return () => {};
  let stopped = false;
  let handle: ListenerHandle | null = null;
  try {
    void Promise.resolve(app.addListener('appStateChange', (s) => { if (!stopped) cb(!!s?.isActive); }))
      .then((h) => { if (stopped) void Promise.resolve(h.remove()).catch(() => {}); else handle = h; })
      .catch(() => {});
  } catch { /* non-fatal */ }
  return () => { stopped = true; if (handle) void Promise.resolve(handle.remove()).catch(() => {}); handle = null; };
}
