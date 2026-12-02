import { describe, it, expect } from 'vitest';
import { nextSpeaking, rmsOf, SILENT, SPEAK_HOLD_MS, SPEAK_START, SPEAK_STOP } from './speaking';

describe('nextSpeaking — hysteresis so the indicator does not flicker', () => {
  it('turns on as soon as the level passes the start threshold', () => {
    expect(nextSpeaking(SILENT, SPEAK_START, 0).speaking).toBe(true);
    expect(nextSpeaking(SILENT, SPEAK_START - 0.001, 0).speaking).toBe(false);
  });

  it('a level between stop and start does not START speaking but keeps it going', () => {
    const mid = (SPEAK_START + SPEAK_STOP) / 2;
    expect(nextSpeaking(SILENT, mid, 0).speaking).toBe(false);
    const on = nextSpeaking(SILENT, 0.2, 0);
    expect(nextSpeaking(on, mid, 100)).toEqual({ speaking: true, quietSince: null });
  });

  it('stays on through a short pause, turns off after the hold time', () => {
    let s = nextSpeaking(SILENT, 0.2, 0);
    s = nextSpeaking(s, 0, 100);
    expect(s).toEqual({ speaking: true, quietSince: 100 });
    s = nextSpeaking(s, 0, 100 + SPEAK_HOLD_MS - 1);
    expect(s.speaking).toBe(true);
    s = nextSpeaking(s, 0, 100 + SPEAK_HOLD_MS);
    expect(s).toEqual(SILENT);
  });

  it('a word during the pause resets the hold', () => {
    let s = nextSpeaking(SILENT, 0.2, 0);
    s = nextSpeaking(s, 0, 100);
    s = nextSpeaking(s, 0.1, 300);
    expect(s).toEqual({ speaking: true, quietSince: null });
    s = nextSpeaking(s, 0, 400);
    expect(nextSpeaking(s, 0, 400 + SPEAK_HOLD_MS - 1).speaking).toBe(true);
  });
});

describe('rmsOf', () => {
  it('is 0 for silence and an empty buffer, the amplitude for a square wave', () => {
    expect(rmsOf([])).toBe(0);
    expect(rmsOf([0, 0, 0])).toBe(0);
    expect(rmsOf([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5);
  });
});
