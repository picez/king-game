import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GATE_CLOSE, GATE_HOLD_MS, GATE_OPEN, GATE_SHUT, gateMicStream, nextGate, noiseGateEnabled, setNoiseGateEnabled,
} from './noiseGate';
import { getMicStream, micConstraints } from './webrtc';

describe('voice noise gate (Stage 47.2)', () => {
  it('opens on speech at once, rides out short pauses, closes after the hold', () => {
    let s = nextGate(GATE_SHUT, GATE_OPEN, 0);
    expect(s.open).toBe(true);
    s = nextGate(s, GATE_CLOSE / 2, 100);           // a breath between words
    expect(s.open).toBe(true);
    s = nextGate(s, GATE_CLOSE / 2, 100 + GATE_HOLD_MS - 1);
    expect(s.open).toBe(true);
    s = nextGate(s, GATE_CLOSE / 2, 100 + GATE_HOLD_MS);
    expect(s.open).toBe(false);
  });

  it('background below the open threshold never opens a shut gate', () => {
    let s = GATE_SHUT;
    for (let t = 0; t < 2000; t += 20) s = nextGate(s, (GATE_OPEN + GATE_CLOSE) / 2, t);
    expect(s.open).toBe(false);
  });

  it('a level between close and open keeps an open gate open (hysteresis)', () => {
    let s = nextGate(GATE_SHUT, 0.5, 0);
    for (let t = 0; t < 2000; t += 20) s = nextGate(s, (GATE_OPEN + GATE_CLOSE) / 2, t);
    expect(s.open).toBe(true);
  });

  it('asks the browser for its own noise suppression / echo cancellation / auto gain explicitly', () => {
    expect(micConstraints()).toMatchObject({ noiseSuppression: true, echoCancellation: true, autoGainControl: true, channelCount: 1 });
    expect(micConstraints()).not.toHaveProperty('voiceIsolation');
    expect(micConstraints({ voiceIsolation: true })).toMatchObject({ voiceIsolation: true });
  });
});

describe('mic acquisition with the gate', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const store = new Map<string, string>();
  const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
  const raw = { getAudioTracks: () => [{}], getTracks: () => [] } as unknown as MediaStream;
  afterEach(() => { delete g.AudioContext; store.clear(); vi.unstubAllGlobals(); });

  it('"mute the background" is on by default and remembered per device', () => {
    vi.stubGlobal('localStorage', ls);
    expect(noiseGateEnabled()).toBe(true);
    setNoiseGateEnabled(false);
    expect(noiseGateEnabled()).toBe(false);
  });

  it('without Web Audio, or when its context stays suspended, the raw mic is used (voice never breaks)', async () => {
    expect(await gateMicStream(raw)).toBe(raw);
    g.AudioContext = class { state = 'suspended'; resume() { return new Promise(() => {}); } close() { return Promise.resolve(); } };
    vi.useFakeTimers();
    const p = gateMicStream(raw);
    await vi.advanceTimersByTimeAsync(500);
    expect(await p).toBe(raw);
    vi.useRealTimers();
  });

  it('a refused permission still surfaces as an error; a constraint problem falls back to audio:true', async () => {
    vi.stubGlobal('localStorage', ls);
    setNoiseGateEnabled(false);
    const denied = Object.assign(new Error('no'), { name: 'NotAllowedError' });
    const calls: unknown[] = [];
    vi.stubGlobal('navigator', { mediaDevices: { getSupportedConstraints: () => ({}), getUserMedia: async (c: unknown) => { calls.push(c); throw denied; } } });
    await expect(getMicStream()).rejects.toBe(denied);
    expect(calls).toHaveLength(1);

    calls.length = 0;
    vi.stubGlobal('navigator', { mediaDevices: { getSupportedConstraints: () => ({}), getUserMedia: async (c: { audio: unknown }) => {
      calls.push(c);
      if (c.audio !== true) throw Object.assign(new Error('x'), { name: 'OverconstrainedError' });
      return raw;
    } } });
    expect(await getMicStream()).toBe(raw);
    expect(calls).toEqual([{ audio: micConstraints() }, { audio: true }]);
  });
});
