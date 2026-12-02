// Stage 47.2 regression: the victory tune never played after a match on phones, because
// the finish screen created the AudioContext without a gesture (it stays suspended and
// resume() is refused). The tune must now wait for the unlock instead of being lost.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetWinTuneAudioForTests, armWinTuneUnlock } from './winTuneAudio';
import { playWinTune, playingWinTune, stopWinTune } from './winTunes';

/** Any Web Audio node/param: every property is a no-op function or a nested fake. */
function fakeNode(): unknown {
  const target = function () { /* callable */ } as unknown as Record<string, unknown>;
  return new Proxy(target, {
    get(t, k) {
      if (k === 'connect') return (x: unknown) => x;
      if (k === 'value') return (t.value as number) ?? 1;
      if (k === 'then') return undefined;
      if (!(k in t)) t[k as string] = fakeNode();
      return t[k as string];
    },
    set(t, k, v) { t[k as string] = v; return true; },
    apply() { return fakeNode(); },
  });
}

let gestureAllowed = false;
class FakeCtx {
  state: 'suspended' | 'running' = 'suspended';
  currentTime = 0;
  sampleRate = 22050;
  destination = fakeNode();
  resume(): Promise<void> {
    if (gestureAllowed) this.state = 'running';
    return gestureAllowed ? Promise.resolve() : new Promise(() => { /* pending until a gesture */ });
  }
  createBuffer(_c: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
  createBufferSource() { return fakeNode(); }
  createGain() { return fakeNode(); }
  createOscillator() { return fakeNode(); }
  createBiquadFilter() { return fakeNode(); }
  createConvolver() { return fakeNode(); }
  createDelay() { return fakeNode(); }
  createStereoPanner() { return fakeNode(); }
  createWaveShaper() { return fakeNode(); }
  createDynamicsCompressor() { return fakeNode(); }
  createPeriodicWave() { return fakeNode(); }
}

const env = { preference: () => 'full' as const, isHidden: () => false };
const g = globalThis as unknown as Record<string, unknown>;
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('victory tune audio unlock (Stage 47.2)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    gestureAllowed = false;
    g.AudioContext = FakeCtx;
    g.window = new EventTarget();
    __resetWinTuneAudioForTests();
  });
  afterEach(() => {
    stopWinTune();
    __resetWinTuneAudioForTests();
    delete g.AudioContext; delete g.window;
    vi.useRealTimers();
  });

  it('a finish with the audio still locked waits and plays at the next tap', async () => {
    expect(playWinTune('fanfare', env)).toBe(true);
    await flush();
    expect(playingWinTune()).toBeNull(); // nothing scheduled into a frozen context

    gestureAllowed = true; // the player taps
    (g.window as EventTarget).dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(50);
    await flush();
    expect(playingWinTune()).toBe('fanfare');
  });

  it('a tap before the finish (looks store arms it) unlocks: the tune starts at once', async () => {
    armWinTuneUnlock();
    gestureAllowed = true;
    (g.window as EventTarget).dispatchEvent(new Event('pointerdown'));
    await flush();
    gestureAllowed = false; // no gesture at the finish itself
    expect(playWinTune('jazz', env)).toBe(true);
    expect(playingWinTune()).toBe('jazz');
  });

  it('a locked tune is dropped if nobody taps within 15 s', async () => {
    playWinTune('oriental', env);
    vi.advanceTimersByTime(16_000);
    gestureAllowed = true;
    (g.window as EventTarget).dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(50);
    await flush();
    expect(playingWinTune()).toBeNull();
  });
});
