// ---------------------------------------------------------------------------
// Stage 51.6 — version gate for the store app. The server (MIN_APP_VERSION env) refuses
// app builds older than the minimum: HTTP 426 `{error:'update_required'}` / WS
// `{t:'UPDATE_REQUIRED'}`. The website sends no app version and is never gated.
// Pure compare + a tiny latch the App subscribes to.
// ---------------------------------------------------------------------------

const SEMVER_RE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

function parse(v: string): [number, number, number] | null {
  const m = SEMVER_RE.exec(v);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** True when `app` is older than `min`. Empty/invalid `min` → false; invalid `app` → true. */
export function isBelowMinVersion(app: string, min: string): boolean {
  const m = parse(min);
  if (!m) return false;
  const a = parse(app);
  if (!a) return true;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== m[i]) return a[i] < m[i];
  }
  return false;
}

let required = false;
const listeners = new Set<() => void>();

export function isUpdateRequired(): boolean { return required; }

export function markUpdateRequired(): void {
  if (required) return;
  required = true;
  for (const l of [...listeners]) l();
}

export function onUpdateRequired(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
