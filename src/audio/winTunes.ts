// ---------------------------------------------------------------------------
// Victory tunes (Stage 46.1) — the level-reward finish melodies (LEVEL_REWARDS slot
// `winTune`). An explicit OPT-IN exception to the Stage 15.4 "sound is alert-only"
// rule, requested by the owner: a tune plays ONLY when the viewer won, has equipped
// one AND has sound switched on (subtle/full scale the volume; off = silence).
//
// Everything is synthesized at runtime with Web Audio — oscillators, envelopes, a
// generated-noise reverb — so there are no audio files to download and every phrase
// is an original composition. Each tune is a pure SCORE (a list of notes) that tests
// can check without audio; `playWinTune` renders a score. Nothing touches the audio
// hardware until the first play, and every failure degrades to silence.
// ---------------------------------------------------------------------------

import { getSoundPreference } from './soundPreferenceStore';
import { soundTierVolume, type SoundPreference } from './soundPreference';
import { audioCtx, onNextGesture } from './winTuneAudio';

export const WIN_TUNE_IDS = ['fanfare', 'jazz', 'oriental', 'orchestra'] as const;
export type WinTuneId = typeof WIN_TUNE_IDS[number];

export function isWinTuneId(id: unknown): id is WinTuneId {
  return (WIN_TUNE_IDS as readonly unknown[]).includes(id);
}

export type Voice =
  | 'brass' | 'epiano' | 'bell' | 'bass' | 'oud' | 'ney' | 'strings'
  | 'timpani' | 'dum' | 'tak' | 'hat' | 'cymbal' | 'swell' | 'drone';

export interface TuneNote {
  /** Start, seconds from the downbeat. */
  at: number;
  /** Held length, seconds (the voice's own release rings on after it). */
  dur: number;
  /** MIDI note number (60 = middle C). Ignored by unpitched voices. */
  midi: number;
  voice: Voice;
  /** 0..1 relative loudness. */
  vel: number;
}

const n = (at: number, dur: number, midi: number, voice: Voice, vel = 0.8): TuneNote => ({ at, dur, midi, voice, vel });
const chord = (at: number, dur: number, midis: number[], voice: Voice, vel = 0.5) => midis.map((m) => n(at, dur, m, voice, vel));

// ── The four scores (all original) ───────────────────────────────────────────────

/** Fanfare — a bright brass call in C: rising pickup, a turn, and a held top C on a full chord. */
function fanfare(): TuneNote[] {
  return [
    n(0, 0.1, 67, 'brass', 0.6), n(0.1, 0.1, 72, 'brass', 0.65), n(0.2, 0.1, 76, 'brass', 0.7),
    n(0.32, 0.42, 79, 'brass', 0.9), ...chord(0.32, 0.42, [60, 67], 'brass', 0.4),
    n(0.8, 0.13, 76, 'brass', 0.7), n(0.96, 0.13, 79, 'brass', 0.75),
    n(1.12, 0.3, 81, 'brass', 0.85), ...chord(1.12, 0.3, [65, 69], 'brass', 0.4),
    n(1.44, 0.14, 79, 'brass', 0.75), ...chord(1.44, 0.14, [67, 71, 74], 'brass', 0.38),
    n(1.64, 1.25, 84, 'brass', 0.95), ...chord(1.64, 1.25, [60, 64, 67, 72], 'brass', 0.42),
    n(0, 0.2, 36, 'timpani', 0.7), n(0.32, 0.2, 43, 'timpani', 0.6), n(1.12, 0.2, 41, 'timpani', 0.6),
    n(1.64, 0.4, 36, 'timpani', 1), n(1.64, 1.4, 0, 'cymbal', 0.55),
  ];
}

/** Jazz — a swung bebop line over ii–V–I (Dm9 · G13 · Cmaj9) on electric piano and upright bass. */
function jazz(): TuneNote[] {
  const sw = (k: number) => Math.floor(k / 2) * 0.375 + (k % 2) * 0.25; // swung eighths
  const line = [69, 72, 76, 79, 77, 76, 75, 74];
  return [
    ...line.map((m, k) => n(sw(k), k % 2 ? 0.11 : 0.22, m, 'bell', k % 2 ? 0.55 : 0.75)),
    n(1.5, 0.2, 76, 'bell', 0.7), n(1.75, 0.11, 79, 'bell', 0.55), n(1.88, 0.11, 83, 'bell', 0.6),
    n(2.02, 1.2, 86, 'bell', 0.85),
    ...chord(0, 0.7, [53, 57, 60, 64], 'epiano', 0.42),           // Dm9 (rootless)
    ...chord(0.75, 0.7, [53, 59, 64], 'epiano', 0.42),            // G13
    ...chord(1.5, 1.7, [52, 59, 62, 67], 'epiano', 0.45),         // Cmaj9
    n(0, 0.34, 38, 'bass'), n(0.375, 0.34, 45, 'bass', 0.7), n(0.75, 0.34, 43, 'bass'), n(1.125, 0.34, 47, 'bass', 0.7),
    n(1.5, 1.2, 36, 'bass', 0.9),
    n(0.375, 0.05, 0, 'hat', 0.5), n(1.125, 0.05, 0, 'hat', 0.5), n(1.875, 0.05, 0, 'hat', 0.45),
    n(1.5, 1.2, 0, 'cymbal', 0.25),
  ];
}

/** Oriental — a quick oud run up maqam Hijaz on D over a darbuka groove, landing on a ney-held tonic. */
function oriental(): TuneNote[] {
  // Hijaz on D: D Eb F# G A Bb C D
  const run: [number, number, number][] = [
    [0, 0.16, 62], [0.15, 0.16, 63], [0.3, 0.16, 66], [0.45, 0.16, 67], [0.6, 0.2, 69],
    [0.78, 0.26, 70], [1.05, 0.14, 69], [1.2, 0.14, 67], [1.35, 0.14, 66], [1.5, 0.14, 67],
    [1.68, 0.34, 69], [2.06, 0.14, 66], [2.22, 0.16, 63], [2.4, 1.1, 62],
  ];
  return [
    ...run.map(([at, d, m]) => n(at, d, m, 'oud', at === 2.4 ? 0.85 : 0.72)),
    // a little tremolo (risha) on the high A before it falls
    n(1.86, 0.06, 69, 'oud', 0.4), n(1.94, 0.06, 69, 'oud', 0.35),
    n(2.4, 1.25, 74, 'ney', 0.55),
    n(0, 3.4, 50, 'drone', 0.35),
    // maqsum-like: dum · tak tak · dum · tak
    n(0, 0.3, 0, 'dum', 0.9), n(0.36, 0.06, 0, 'tak', 0.6), n(0.54, 0.06, 0, 'tak', 0.5), n(0.72, 0.3, 0, 'dum', 0.8),
    n(1.08, 0.06, 0, 'tak', 0.6), n(1.44, 0.3, 0, 'dum', 0.85), n(1.8, 0.06, 0, 'tak', 0.55), n(1.98, 0.06, 0, 'tak', 0.45),
    n(2.4, 0.4, 0, 'dum', 1),
  ];
}

/** Orchestra — strings swell through Ab → Bb → C (bVI–bVII–I) under rising horns, timpani roll and a crash. */
function orchestra(): TuneNote[] {
  const roll = Array.from({ length: 11 }, (_, i) => n(1.2 + i * 0.06, 0.08, 36, 'timpani', 0.25 + i * 0.05));
  return [
    ...chord(0, 1.1, [44, 56, 60, 63], 'strings', 0.5),
    ...chord(1.0, 0.95, [46, 58, 62, 65], 'strings', 0.58),
    ...chord(1.88, 1.75, [36, 48, 60, 64, 67, 72], 'strings', 0.66),
    n(0.2, 0.8, 75, 'brass', 0.45), n(1.0, 0.85, 77, 'brass', 0.55), n(1.88, 1.6, 79, 'brass', 0.7),
    n(1.88, 1.6, 72, 'brass', 0.4),
    ...roll, n(1.88, 0.5, 36, 'timpani', 1),
    n(1.15, 0.73, 0, 'swell', 0.5), n(1.88, 1.6, 0, 'cymbal', 0.6),
    n(1.92, 0.5, 84, 'bell', 0.4), n(2.02, 0.5, 88, 'bell', 0.38), n(2.12, 0.5, 91, 'bell', 0.36), n(2.22, 0.9, 96, 'bell', 0.34),
  ];
}

const SCORES: Record<WinTuneId, () => TuneNote[]> = { fanfare, jazz, oriental, orchestra };

export function winTuneScore(id: WinTuneId): TuneNote[] { return SCORES[id](); }

/** How long the written notes last (s) — the reverb tail rings a little longer. */
export function winTuneLength(id: WinTuneId): number {
  return Math.max(...winTuneScore(id).map((x) => x.at + x.dur));
}

export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

// ── When to play ────────────────────────────────────────────────────────────────

export interface WinTuneContext {
  /** True only for the viewer's own win / team win. */
  viewerWon: boolean;
  /** The equipped tune (already level-checked) or null. */
  tune: string | null | undefined;
  pref: SoundPreference;
  /** Backgrounded tab — never start music there. */
  hidden: boolean;
}

/** The tune to play for this finish, or null (loss/draw, nothing equipped, muted, hidden). */
export function winTuneToPlay(c: WinTuneContext): WinTuneId | null {
  if (!c.viewerWon || c.pref === 'off' || c.hidden) return null;
  return isWinTuneId(c.tune) ? c.tune : null;
}

/** A finish without an identity counts as the same one for this long (StrictMode / quick remounts). */
export const ANON_FINISH_WINDOW_MS = 30_000;
const claimed = new Map<string, number>();

/**
 * Claim the tune for one finished match: true the FIRST time for `key` (or, without a
 * key, once per ANON_FINISH_WINDOW_MS), false for re-renders / remounts of the same result.
 */
export function claimWinTune(key: string | null | undefined, now: number): boolean {
  const k = key || '∅';
  const last = claimed.get(k);
  if (last !== undefined && (key ? true : now - last < ANON_FINISH_WINDOW_MS)) return false;
  if (claimed.size > 50) claimed.clear(); // a session never needs more
  claimed.set(k, now);
  return true;
}

/** Test-only. */
export function __resetWinTunesForTests(): void { claimed.clear(); }

// ── Rendering (Web Audio) ────────────────────────────────────────────────────────

type Ctx = BaseAudioContext;
const noises = new WeakMap<Ctx, AudioBuffer>();
const impulses = new WeakMap<Ctx, AudioBuffer>();

function noiseBuffer(ctx: Ctx): AudioBuffer {
  let noise = noises.get(ctx);
  if (noise) return noise;
  noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noises.set(ctx, noise);
  return noise;
}

/** A small hall: 1.8s of decaying stereo noise. */
function impulseBuffer(ctx: Ctx): AudioBuffer {
  let impulse = impulses.get(ctx);
  if (impulse) return impulse;
  const len = Math.floor(ctx.sampleRate * 1.8);
  impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
  }
  impulses.set(ctx, impulse);
  return impulse;
}

/** Attack → hold → exponential release on a gain param. */
function env(p: AudioParam, t: number, peak: number, attack: number, hold: number, release: number): number {
  p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setValueAtTime(peak, t + attack + hold);
  p.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
  return t + attack + hold + release + 0.05;
}

function osc(ctx: Ctx, type: OscillatorType, hz: number, start: number, stop: number, out: AudioNode, detune = 0): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(hz, start);
  o.detune.value = detune;
  o.connect(out);
  o.start(start);
  o.stop(stop);
  return o;
}

function noiseSrc(ctx: Ctx, start: number, stop: number, out: AudioNode): void {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx);
  s.loop = true;
  s.connect(out);
  s.start(start, Math.random() * 0.5);
  s.stop(stop);
}

function vibrato(ctx: Ctx, target: AudioParam, start: number, stop: number, rate: number, cents: number): void {
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  lfo.frequency.value = rate;
  depth.gain.setValueAtTime(0, start);
  depth.gain.linearRampToValueAtTime(cents, start + 0.25); // vibrato blooms after the attack
  lfo.connect(depth).connect(target);
  lfo.start(start);
  lfo.stop(stop);
}

/** Render one note into `out` (the dry bus). */
function voice(ctx: Ctx, x: TuneNote, t: number, out: AudioNode): void {
  const hz = midiToHz(x.midi);
  const g = ctx.createGain();
  g.connect(out);
  const v = x.vel;
  switch (x.voice) {
    case 'brass': {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.Q.value = 1.2;
      f.frequency.setValueAtTime(hz * 1.5, t);
      f.frequency.linearRampToValueAtTime(Math.min(9000, hz * 6), t + 0.06);
      f.frequency.exponentialRampToValueAtTime(Math.min(6000, hz * 3.2), t + 0.3);
      f.connect(g);
      const end = env(g.gain, t, 0.16 * v, 0.035, x.dur, 0.16);
      const a = osc(ctx, 'sawtooth', hz, t, end, f, -6);
      const b = osc(ctx, 'sawtooth', hz, t, end, f, 6);
      if (x.dur > 0.4) { vibrato(ctx, a.detune, t + 0.15, end, 5.2, 9); vibrato(ctx, b.detune, t + 0.15, end, 5.0, 9); }
      break;
    }
    case 'epiano': { // a soft tine: sine + a quickly fading bell partial
      const end = env(g.gain, t, 0.2 * v, 0.006, 0.05, x.dur + 0.6);
      osc(ctx, 'sine', hz, t, end, g);
      const bell = ctx.createGain();
      bell.connect(g);
      env(bell.gain, t, 0.5, 0.004, 0, 0.25);
      osc(ctx, 'sine', hz * 4, t, t + 0.4, bell);
      break;
    }
    case 'bell': { // vibraphone-like: sine + 4th harmonic with a slow shimmer
      const end = env(g.gain, t, 0.2 * v, 0.004, 0.02, x.dur + 0.5);
      const o = osc(ctx, 'sine', hz, t, end, g);
      if (x.dur > 0.5) vibrato(ctx, o.detune, t, end, 5.5, 6);
      const hi = ctx.createGain();
      hi.connect(g);
      env(hi.gain, t, 0.28, 0.003, 0, 0.35);
      osc(ctx, 'sine', hz * 4, t, t + 0.5, hi);
      break;
    }
    case 'bass': {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 650; f.connect(g);
      const end = env(g.gain, t, 0.38 * v, 0.008, x.dur * 0.4, x.dur * 0.7 + 0.1);
      osc(ctx, 'triangle', hz, t, end, f);
      osc(ctx, 'sine', hz, t, end, f);
      break;
    }
    case 'oud': { // plucked: a bright filter snap that darkens, a tiny pitch settle
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.Q.value = 3;
      f.frequency.setValueAtTime(3200, t);
      f.frequency.exponentialRampToValueAtTime(700, t + 0.22);
      f.connect(g);
      const end = env(g.gain, t, 0.2 * v, 0.004, 0, x.dur + 0.35);
      const o = osc(ctx, 'sawtooth', hz, t, end, f);
      o.frequency.setValueAtTime(hz * 1.012, t);
      o.frequency.exponentialRampToValueAtTime(hz, t + 0.04);
      osc(ctx, 'triangle', hz * 2, t, end, f);
      break;
    }
    case 'ney': { // breathy flute: sine + band-passed breath, slow attack, wide vibrato
      const end = env(g.gain, t, 0.13 * v, 0.18, x.dur, 0.35);
      const o = osc(ctx, 'sine', hz, t, end, g);
      osc(ctx, 'triangle', hz, t, end, g).detune.value = 3;
      vibrato(ctx, o.detune, t + 0.2, end, 5.4, 14);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = hz * 2; bp.Q.value = 2;
      const breath = ctx.createGain(); breath.gain.value = 0.18;
      bp.connect(breath).connect(g);
      noiseSrc(ctx, t, end, bp);
      break;
    }
    case 'drone': {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 500; f.connect(g);
      const end = env(g.gain, t, 0.07 * v, 0.4, x.dur - 0.4, 0.6);
      osc(ctx, 'sawtooth', hz, t, end, f, -4);
      osc(ctx, 'sawtooth', hz, t, end, f, 4);
      break;
    }
    case 'strings': { // ensemble: three detuned saws, slow bow attack, gentle vibrato
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.Q.value = 0.6;
      f.frequency.setValueAtTime(900, t);
      f.frequency.linearRampToValueAtTime(2600, t + Math.min(0.7, x.dur));
      f.connect(g);
      const end = env(g.gain, t, 0.065 * v, Math.min(0.55, x.dur * 0.6), x.dur * 0.4, 0.5);
      for (const d of [-9, 0, 9]) {
        const o = osc(ctx, 'sawtooth', hz, t, end, f, d);
        vibrato(ctx, o.detune, t + 0.1, end, 5 + d / 30, 7);
      }
      break;
    }
    case 'timpani': {
      const end = env(g.gain, t, 0.5 * v, 0.004, 0, x.dur + 0.5);
      const o = osc(ctx, 'sine', hz * 1.45, t, end, g);
      o.frequency.exponentialRampToValueAtTime(hz, t + 0.06);
      const thud = ctx.createBiquadFilter();
      thud.type = 'lowpass'; thud.frequency.value = 400;
      const tg = ctx.createGain();
      env(tg.gain, t, 0.3 * v, 0.002, 0, 0.08);
      thud.connect(tg).connect(out);
      noiseSrc(ctx, t, t + 0.15, thud);
      break;
    }
    case 'dum': {
      const end = env(g.gain, t, 0.6 * v, 0.003, 0, 0.32);
      const o = osc(ctx, 'sine', 120, t, end, g);
      o.frequency.exponentialRampToValueAtTime(62, t + 0.12);
      break;
    }
    case 'tak': {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2800; bp.Q.value = 1.4; bp.connect(g);
      const end = env(g.gain, t, 0.5 * v, 0.001, 0, 0.07);
      noiseSrc(ctx, t, end, bp);
      osc(ctx, 'triangle', 520, t, t + 0.05, bp);
      break;
    }
    case 'hat': {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 7500; hp.connect(g);
      const end = env(g.gain, t, 0.22 * v, 0.001, 0, 0.05);
      noiseSrc(ctx, t, end, hp);
      break;
    }
    case 'cymbal': {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 5200; hp.connect(g);
      const end = env(g.gain, t, 0.14 * v, 0.004, 0, x.dur);
      noiseSrc(ctx, t, end, hp);
      break;
    }
    case 'swell': { // a reversed-cymbal rush into the downbeat
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.setValueAtTime(2500, t);
      hp.frequency.exponentialRampToValueAtTime(7000, t + x.dur); hp.connect(g);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12 * v, t + x.dur);
      g.gain.linearRampToValueAtTime(0, t + x.dur + 0.03);
      noiseSrc(ctx, t, t + x.dur + 0.05, hp);
      break;
    }
  }
}

/** Loudness trims so the four tunes sound equally loud (measured RMS in an offline render). */
const TRIM: Record<WinTuneId, number> = { fanfare: 1, jazz: 0.55, oriental: 1.2, orchestra: 1 };

/** Build the mix (dry bus → hall reverb [+ echo] → compressor) and schedule every note from t0. */
export function scheduleWinTune(ctx: BaseAudioContext, id: WinTuneId, vol: number, dest: AudioNode, t0: number): GainNode {
  const master = ctx.createGain();
  master.gain.value = 0.75 * vol * TRIM[id];
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  master.connect(comp).connect(dest);
  const dry = ctx.createGain();
  dry.connect(master);
  const verb = ctx.createConvolver();
  verb.buffer = impulseBuffer(ctx);
  const wet = ctx.createGain();
  wet.gain.value = id === 'orchestra' ? 0.42 : id === 'jazz' ? 0.2 : 0.3;
  dry.connect(verb).connect(wet).connect(master);
  if (id === 'oriental' || id === 'jazz') { // a soft dotted-eighth echo on the lead
    const delay = ctx.createDelay(1);
    delay.delayTime.value = id === 'jazz' ? 0.28 : 0.27;
    const fb = ctx.createGain(); fb.gain.value = 0.22;
    const send = ctx.createGain(); send.gain.value = 0.18;
    dry.connect(send).connect(delay).connect(fb).connect(delay);
    fb.connect(master);
  }

  for (const x of winTuneScore(id)) voice(ctx, x, t0 + x.at, dry);
  return master;
}

// ── the one tune that is sounding now ────────────────────────────────────────
type Playing = { id: WinTuneId; master: GainNode; ctx: BaseAudioContext; done: ReturnType<typeof setTimeout> };
let playing: Playing | null = null;
const tuneListeners = new Set<() => void>();
function setPlaying(next: Playing | null): void {
  playing = next;
  tuneListeners.forEach((l) => l());
}

/** Fade out and cut the tune that is sounding (if any). */
export function stopWinTune(): void {
  const p = playing;
  if (!p) return;
  clearTimeout(p.done);
  try {
    const now = p.ctx.currentTime;
    p.master.gain.cancelScheduledValues(now);
    p.master.gain.setValueAtTime(p.master.gain.value, now);
    p.master.gain.linearRampToValueAtTime(0, now + 0.08);
    setTimeout(() => { try { p.master.disconnect(); } catch { /* already gone */ } }, 120);
  } catch { /* context gone */ }
  setPlaying(null);
}

/** The id of the tune sounding now, or null — for ▶/■ buttons. */
export function playingWinTune(): WinTuneId | null { return playing?.id ?? null; }
export function subscribeWinTune(fn: () => void): () => void {
  tuneListeners.add(fn);
  return () => { tuneListeners.delete(fn); };
}

export interface PlayWinTuneEnv {
  preference(): SoundPreference;
  isHidden(): boolean;
}
const defaultEnv: PlayWinTuneEnv = {
  preference: () => getSoundPreference(),
  isHidden: () => typeof document !== 'undefined' && document.hidden === true,
};

/**
 * Play a victory tune now. A hard no-op when sound is off, the tab is hidden, the id
 * is unknown or Web Audio is missing/blocked. Never throws. Returns true if scheduled.
 */
export function playWinTune(id: string, env: PlayWinTuneEnv = defaultEnv): boolean {
  try {
    if (!isWinTuneId(id)) return false;
    const pref = env.preference();
    const vol = soundTierVolume(pref);
    if (vol <= 0 || env.isHidden()) return false;
    const ctx = audioCtx();
    if (!ctx) return false;
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      stopWinTune(); // one tune at a time: a new one cuts the previous (no overlap)
      const master = scheduleWinTune(ctx, id, vol, ctx.destination, ctx.currentTime + 0.06);
      const done = setTimeout(() => {
        try { master.disconnect(); } catch { /* already gone */ }
        if (playing?.master === master) setPlaying(null);
      }, (winTuneLength(id) + 2.4) * 1000);
      setPlaying({ id, master, ctx, done });
    };
    if (ctx.state === 'running') { start(); return true; }
    // A context the browser keeps suspended (no gesture yet: the finish screen opens on its
    // own) would hold the score frozen. Start when resume() lands, or at the next tap.
    const tryResume = () => {
      void ctx.resume().then(() => { if (ctx.state === 'running') start(); }).catch(() => { /* blocked */ });
    };
    tryResume();
    onNextGesture(() => { if (!started) tryResume(); });
    return true;
  } catch {
    return false;
  }
}
