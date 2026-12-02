// ---------------------------------------------------------------------------
// Voice noise reduction (Stage 47.2, owner request: "everything around could be heard").
//
// Two layers on the player's OWN microphone, before it is sent to the other players:
//  1. The browser's built-in processing, now requested explicitly (webrtc.ts constraints):
//     noise suppression, echo cancellation, auto gain, plus voice isolation where offered.
//  2. "Mute the background" (on by default, a toggle in the voice card): a noise GATE —
//     a high-pass filter cuts rumble/hum, and the mic is faded to silence while the player
//     is not talking, so TV, traffic and room chatter do not leak between phrases. A short
//     delay line lets the gate open before the first syllable, so words are not clipped.
//
// The gate runs in Web Audio. If the context cannot start (no Web Audio, a browser that
// keeps it suspended) the RAW mic stream is returned unchanged: voice never breaks for it.
// The pure hysteresis (`nextGate`) is unit-tested; nothing here records or sends audio.
// ---------------------------------------------------------------------------

export const GATE_OPEN = 0.02;
export const GATE_CLOSE = 0.01;
export const GATE_HOLD_MS = 450;
export const GATE_POLL_MS = 20;
export const GATE_LOOKAHEAD_S = 0.04;
export const GATE_HIGHPASS_HZ = 100;

export interface GateState { open: boolean; quietSince: number | null; }
export const GATE_SHUT: GateState = { open: false, quietSince: null };

/** One step of the gate for the mic's current RMS `level` at time `now`. */
export function nextGate(prev: GateState, level: number, now: number): GateState {
  if (level >= GATE_OPEN) return { open: true, quietSince: null };
  if (!prev.open) return GATE_SHUT;
  if (level >= GATE_CLOSE) return { open: true, quietSince: null };
  const quietSince = prev.quietSince ?? now;
  return now - quietSince >= GATE_HOLD_MS ? GATE_SHUT : { open: true, quietSince };
}

// ── the "mute the background" preference (per device) ────────────────────────
const KEY = 'cardmajlis.voiceNoiseGate.v1';
export function noiseGateEnabled(): boolean {
  try { return globalThis.localStorage?.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setNoiseGateEnabled(on: boolean): void {
  try { globalThis.localStorage?.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
}

function rms(buf: Float32Array): number {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return buf.length ? Math.sqrt(s / buf.length) : 0;
}

/**
 * Put the gate on a raw mic stream. Resolves to the processed stream (stopping its track
 * also releases the mic and the audio context), or to `raw` itself when Web Audio cannot run.
 */
export async function gateMicStream(raw: MediaStream): Promise<MediaStream> {
  const g = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = g.AudioContext ?? g.webkitAudioContext;
  if (!C || raw.getAudioTracks().length === 0) return raw;
  let ctx: AudioContext | null = null;
  try {
    ctx = new C();
    if (ctx.state !== 'running') {
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
    }
    if (ctx.state !== 'running') throw new Error('suspended');

    const src = ctx.createMediaStreamSource(raw);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = GATE_HIGHPASS_HZ; hp.Q.value = 0.7;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    const delay = ctx.createDelay(0.2);
    delay.delayTime.value = GATE_LOOKAHEAD_S;
    const gate = ctx.createGain();
    gate.gain.value = 0;
    const dest = ctx.createMediaStreamDestination();
    src.connect(hp);
    hp.connect(analyser);
    hp.connect(delay).connect(gate).connect(dest);

    const buf = new Float32Array(analyser.fftSize);
    let state = GATE_SHUT;
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      const next = nextGate(state, rms(buf), Date.now());
      if (next.open !== state.open && ctx) {
        const now = ctx.currentTime;
        gate.gain.cancelScheduledValues(now);
        gate.gain.setTargetAtTime(next.open ? 1 : 0, now, next.open ? 0.005 : 0.06);
      }
      state = next;
    }, GATE_POLL_MS);

    const out = dest.stream.getAudioTracks()[0];
    const ownCtx = ctx;
    const stopOut = out.stop.bind(out);
    out.stop = () => {
      clearInterval(timer);
      try { stopOut(); } catch { /* ignore */ }
      for (const tr of raw.getTracks()) { try { tr.stop(); } catch { /* ignore */ } }
      void ownCtx.close().catch(() => {});
    };
    return dest.stream;
  } catch {
    try { void ctx?.close().catch(() => {}); } catch { /* ignore */ }
    return raw;
  }
}
