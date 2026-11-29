import { describe, expect, it } from 'vitest';
import { cardWidth, fanScale } from './PileBoard';

describe('fanScale — long columns fit, face-up corners stay readable', () => {
  it('keeps the full fan when there is room', () => {
    expect(fanScale(3, 4, 20, 6, 500)).toEqual({ ku: 1, kd: 1 });
  });
  it('squeezes face-down strips first, down to a 3px edge', () => {
    // need = 5*20 + 6*6 = 136 in 120: the 16 px come out of the face-down strips only.
    const { ku, kd } = fanScale(5, 6, 20, 6, 120);
    expect(ku).toBe(1);
    expect(6 * kd).toBeGreaterThanOrEqual(3);
    expect(5 * 20 * ku + 6 * 6 * kd).toBeLessThanOrEqual(120 + 1e-6);
  });
  it('then shrinks face-up steps, never overflowing', () => {
    for (const avail of [200, 80, 30, 0]) {
      const { ku, kd } = fanScale(20, 6, 20, 6, avail);
      expect(20 * 20 * ku + 6 * 6 * kd).toBeLessThanOrEqual(avail + 1e-6);
      expect(ku).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('cardWidth', () => {
  it('answers to width, height and the 26 px floor', () => {
    expect(cardWidth(360, 2000, 10, 3.2)).toBe(32);
    expect(cardWidth(2000, 2000, 7, 3.2)).toBe(104);
    expect(cardWidth(360, 100, 10, 12)).toBe(26);
  });
});

import { fitCardWidth } from './PileBoard';
describe('fitCardWidth — a long column shrinks the cards instead of being clipped', () => {
  const cols = (n: number, long?: { up: number; down: number }) => Array.from({ length: n }, (_, i) => (i === 0 && long ? long : { up: 0, down: i }));
  it('keeps the normal size for a fresh deal', () => {
    expect(fitCardWidth(1279, 700, 7, cols(7))).toBe(cardWidth(1279, 700 - 16, 7, 3.2));
  });
  it('shrinks for a 19-card run so the whole column fits with ≥8px corners', () => {
    const w = fitCardWidth(1279, 700, 7, cols(7, { up: 19, down: 0 }));
    const ch = Math.round(w * 1.59);
    expect(w).toBeLessThan(104);
    expect(ch * 2 + 16 + 19 * Math.max(8, ch * 0.36 * 0.35)).toBeLessThanOrEqual(700);
  });
});
