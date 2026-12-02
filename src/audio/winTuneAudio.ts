// ---------------------------------------------------------------------------
// The one AudioContext the victory tunes use, and its unlock (Stage 47.2 fix).
//
// Mobile browsers keep an AudioContext created WITHOUT a user gesture suspended, and
// `resume()` outside a gesture is refused. The finish screen appears on its own (no tap),
// so a context created there stayed silent — the tune played from the Level menu (a ▶ tap)
// but never after a match. Fix: while a tune is worn, the first tap/key anywhere creates
// and resumes the context (plus a silent one-sample buffer for iOS), so by the finish it
// is already running. If it still is not, the tune waits for the next tap (≤15 s).
// Tiny on purpose: it is loaded with the looks store, the scores stay in winTunes.ts.
// ---------------------------------------------------------------------------

type AC = AudioContext;
let ctxRef: AC | null = null;
const GESTURES = ['pointerdown', 'touchend', 'keydown'] as const;

export function audioCtx(): AC | null {
  if (ctxRef) return ctxRef;
  const g = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = g.AudioContext ?? g.webkitAudioContext;
  if (!C) return null;
  try { ctxRef = new C(); } catch { return null; }
  return ctxRef;
}

export function audioRunning(): boolean { return ctxRef?.state === 'running'; }

/** Inside a gesture: create/resume the context and tick a silent buffer (iOS unlock). */
function unlockNow(): void {
  const ctx = audioCtx();
  if (!ctx) return;
  try {
    if (ctx.state !== 'running') void ctx.resume().catch(() => { /* still blocked */ });
    const b = ctx.createBuffer(1, 1, 22050);
    const s = ctx.createBufferSource();
    s.buffer = b; s.connect(ctx.destination); s.start(0);
  } catch { /* ignore */ }
}

let armed = false;
const waiting = new Set<() => void>();

function onGesture(): void {
  unlockNow();
  const run = [...waiting];
  waiting.clear();
  // resume() settles asynchronously; give it a tick before the queued tune schedules.
  if (run.length) setTimeout(() => run.forEach((f) => f()), 30);
  if (audioRunning() || ctxRef?.state === 'running') disarm();
  else setTimeout(() => { if (audioRunning() && !waiting.size) disarm(); }, 100);
}

function disarm(): void {
  if (!armed || typeof window === 'undefined') return;
  armed = false;
  for (const g of GESTURES) window.removeEventListener(g, onGesture, true);
}

/** Listen for the first gesture so the context is running before any finish. Idempotent. */
export function armWinTuneUnlock(): void {
  if (armed || typeof window === 'undefined' || audioRunning()) return;
  armed = true;
  for (const g of GESTURES) window.addEventListener(g, onGesture, { capture: true, passive: true });
}

/** Run `fn` at the next gesture (the context is blocked now); dropped after `ms`. */
export function onNextGesture(fn: () => void, ms = 15_000): void {
  waiting.add(fn);
  armed = false; // re-arm even if a previous unlock disarmed
  armWinTuneUnlock();
  setTimeout(() => { waiting.delete(fn); }, ms);
}

/** Test-only. */
export function __resetWinTuneAudioForTests(): void {
  disarm(); waiting.clear(); ctxRef = null;
}
