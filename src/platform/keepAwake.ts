// ---------------------------------------------------------------------------
// Screen stays on while a game table is shown (Stage 52.2). App only; a no-op on the web.
// ---------------------------------------------------------------------------
import { useEffect } from 'react';
import { nativePlugin } from './native';

interface KeepAwakeApi { keepAwake(): Promise<void>; allowSleep(): Promise<void>; }
interface AppApi {
  addListener(event: 'appStateChange', cb: (s: { isActive: boolean }) => void): Promise<{ remove(): void }> | { remove(): void };
}

/** Holds the wake lock until the returned cleanup runs; released in the background, re-applied on return. */
export function startKeepAwake(): () => void {
  const awake = nativePlugin<KeepAwakeApi>('KeepAwake');
  if (!awake) return () => {};
  const call = (fn: 'keepAwake' | 'allowSleep') => { try { void Promise.resolve(awake[fn]()).catch(() => {}); } catch { /* non-fatal */ } };
  call('keepAwake');
  let removed = false;
  let handle: { remove(): void } | null = null;
  try {
    void Promise.resolve(nativePlugin<AppApi>('App')?.addListener('appStateChange', ({ isActive }) => { if (removed) return; call(isActive ? 'keepAwake' : 'allowSleep'); }))
      .then((h) => { if (!h) return; if (removed) h.remove(); else handle = h; })
      .catch(() => {});
  } catch { /* non-fatal */ }
  return () => { removed = true; handle?.remove(); handle = null; call('allowSleep'); };
}

export function useKeepAwake(active: boolean): void {
  useEffect(() => (active ? startKeepAwake() : undefined), [active]);
}
