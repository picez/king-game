// ---------------------------------------------------------------------------
// Who is speaking (Stage 45.2) — a level meter on each voice stream, local only.
//
// Every 100ms each watched stream's loudness (RMS of the waveform, 0..1) goes through a small
// hysteresis: it turns ON as soon as the level passes START, and turns OFF only after it has
// stayed under STOP for HOLD_MS — so the indicator does not flicker between words. Nothing is
// sent anywhere: each client measures the audio it already receives.
//
// The pure part (`nextSpeaking`, `rmsOf`) is unit-tested; `SpeakingMonitor` is the thin
// Web Audio wrapper (AudioContext + one AnalyserNode per stream).
// ---------------------------------------------------------------------------

export const SPEAK_START = 0.03;
export const SPEAK_STOP = 0.015;
export const SPEAK_HOLD_MS = 400;
export const SPEAK_POLL_MS = 100;

export interface SpeakState { speaking: boolean; quietSince: number | null; }

export const SILENT: SpeakState = { speaking: false, quietSince: null };

/** One step of the hysteresis for a stream whose current level is `level` at time `now`. */
export function nextSpeaking(prev: SpeakState, level: number, now: number): SpeakState {
  if (level >= SPEAK_START) return { speaking: true, quietSince: null };
  if (!prev.speaking) return SILENT;
  if (level >= SPEAK_STOP) return { speaking: true, quietSince: null };
  const quietSince = prev.quietSince ?? now;
  return now - quietSince >= SPEAK_HOLD_MS ? SILENT : { speaking: true, quietSince };
}

/** Root-mean-square of a waveform buffer (samples in -1..1). */
export function rmsOf(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

interface Watched { source: MediaStreamAudioSourceNode; analyser: AnalyserNode; buf: Float32Array<ArrayBuffer>; state: SpeakState; }

/**
 * Measures several MediaStreams and reports the set of ids currently speaking whenever it
 * changes. Never throws: without Web Audio it simply reports nobody.
 */
export class SpeakingMonitor {
  private ctx: AudioContext | null = null;
  private readonly watched = new Map<string, Watched>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = '';

  constructor(private readonly onChange: (ids: string[]) => void) {}

  /** Create/resume the AudioContext — call from a user gesture (Join voice / enable audio). */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctx = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
          ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        this.ctx = new Ctx();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch { /* no Web Audio → no indicator */ }
  }

  watch(id: string, stream: MediaStream): void {
    this.unwatch(id);
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || stream.getAudioTracks().length === 0) return;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser); // analysis only — NOT connected to the speakers
      this.watched.set(id, { source, analyser, buf: new Float32Array(analyser.fftSize), state: SILENT });
      if (!this.timer) this.timer = setInterval(() => this.tick(), SPEAK_POLL_MS);
    } catch { /* stream not analysable */ }
  }

  unwatch(id: string): void {
    const w = this.watched.get(id);
    if (!w) return;
    try { w.source.disconnect(); } catch { /* ignore */ }
    this.watched.delete(id);
    if (this.watched.size === 0 && this.timer) { clearInterval(this.timer); this.timer = null; }
    this.emit();
  }

  dispose(): void {
    for (const id of [...this.watched.keys()]) this.unwatch(id);
    try { void this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null;
  }

  private tick(): void {
    const now = Date.now();
    for (const w of this.watched.values()) {
      w.analyser.getFloatTimeDomainData(w.buf);
      w.state = nextSpeaking(w.state, rmsOf(w.buf), now);
    }
    this.emit();
  }

  private emit(): void {
    const ids = [...this.watched].filter(([, w]) => w.state.speaking).map(([id]) => id).sort();
    const key = ids.join('|');
    if (key === this.last) return;
    this.last = key;
    this.onChange(ids);
  }
}
