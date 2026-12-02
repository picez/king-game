import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVEL_REWARDS } from '../../progress/levels';
import { WIN_EFFECT_IDS, buildWinEffect, effectAlpha, isWinEffectId } from './winEffects';
import { winEffectToShow } from './WinnerCelebration';

/** A canvas context that accepts every call and records nothing — enough to run a scene. */
function fakeCtx(): CanvasRenderingContext2D {
  const grad = { addColorStop: () => {} };
  const calls = { n: 0 };
  return new Proxy({ calls } as unknown as CanvasRenderingContext2D, {
    get(target, prop) {
      if (prop === 'calls') return calls;
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => grad;
      if (prop in (target as object)) return (target as unknown as Record<string | symbol, unknown>)[prop];
      return () => { calls.n++; };
    },
    set(target, prop, value) { (target as unknown as Record<string | symbol, unknown>)[prop] = value; return true; },
  });
}

describe('victory effects (Stage 46.1)', () => {
  it('every winEffect reward id is implemented (and nothing extra)', () => {
    const rewardIds = LEVEL_REWARDS.filter((r) => r.slot === 'winEffect').map((r) => r.id);
    for (const id of rewardIds) expect(isWinEffectId(id), id).toBe(true);
    expect([...WIN_EFFECT_IDS].sort()).toEqual([...rewardIds].sort());
  });

  it.each([...WIN_EFFECT_IDS])('%s is a short one-shot that draws at phone and thumbnail size', (id) => {
    for (const [w, h] of [[390, 760], [40, 40]]) {
      const scene = buildWinEffect(id, w, h);
      expect(scene.duration).toBeGreaterThanOrEqual(3000);
      expect(scene.duration).toBeLessThanOrEqual(4000);
      expect(scene.posterAt).toBeLessThan(scene.duration);
      const ctx = fakeCtx();
      for (const t of [0, 300, scene.posterAt, scene.duration - 1]) scene.draw(ctx, t);
      expect((ctx as unknown as { calls: { n: number } }).calls.n, `${id} ${w}x${h} drew nothing`).toBeGreaterThan(0);
    }
  });

  it('fades in, holds and is fully gone at the end', () => {
    expect(effectAlpha(0, 3800)).toBe(0);
    expect(effectAlpha(1500, 3800)).toBe(1);
    expect(effectAlpha(3800, 3800)).toBe(0);
    expect(effectAlpha(3700, 3800)).toBeLessThan(0.2);
  });

  it('shows only for the viewer win with an effect worn, and never with motion off', () => {
    expect(winEffectToShow(true, 'confetti', 'full')).toBe('confetti');
    expect(winEffectToShow(true, 'aurora', 'reduced')).toBe('aurora');
    expect(winEffectToShow(true, 'aurora', 'off')).toBeNull();
    expect(winEffectToShow(false, 'confetti', 'full')).toBeNull();
    expect(winEffectToShow(true, null, 'full')).toBeNull();
    expect(winEffectToShow(true, 'nope', 'full')).toBeNull();
  });

  it('the effect layer never takes taps and has no infinite loop', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/winner.css'), 'utf8');
    const fx = css.slice(css.indexOf('.win-fx {'));
    expect(fx.slice(0, fx.indexOf('}'))).toContain('pointer-events: none');
    expect(css).not.toMatch(/animation[^;{]*:[^;]*infinite/);
  });
});
