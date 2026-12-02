import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LEVEL_REWARDS } from '../../progress/levels';
import {
  detectPlayedCard, PLAY_WINDOW_MS, TRAIL_IDS, trailMode, type ArmedPlay,
} from './cardTrailLogic';
import { TrailBurst } from './CardTrail';

const NOW = 1_000_000;
const armed = (over: Partial<ArmedPlay> = {}): ArmedPlay =>
  ({ id: 'H-10', x: 100, y: 600, at: NOW, handIds: ['S-A', 'H-10', 'D-7', 'C-2'], ...over });

describe('card trail trigger (Stage 46.1)', () => {
  it('fires when the tapped card is the one card that left the viewer hand', () => {
    expect(detectPlayedCard(armed(), ['S-A', 'D-7', 'C-2'], NOW + 300)).toBe(true);
  });

  it('does not fire while the tapped card is still in the hand (invalid / not yet played)', () => {
    expect(detectPlayedCard(armed(), ['S-A', 'H-10', 'D-7', 'C-2'], NOW + 300)).toBe(false);
  });

  it('does not fire without a tap on the viewer\'s own hand card', () => {
    expect(detectPlayedCard(null, ['S-A'], NOW)).toBe(false);
    // An id that was never in the viewer's hand (e.g. an opponent's / table card).
    expect(detectPlayedCard(armed({ id: 'X-9' }), ['S-A', 'D-7'], NOW)).toBe(false);
  });

  it('does not fire when a different card left (a bot / other change, not this play)', () => {
    expect(detectPlayedCard(armed(), ['S-A', 'H-10', 'C-2'], NOW + 100)).toBe(false);
  });

  it('does not fire for multi-card moves (a 51 meld, a 2-card discard)', () => {
    expect(detectPlayedCard(armed(), ['S-A', 'C-2'], NOW + 100)).toBe(false);
  });

  it('a new card arriving at the same time (Deberc exchange, 51 draw) still counts', () => {
    expect(detectPlayedCard(armed(), ['S-A', 'D-7', 'C-2', 'H-9'], NOW + 100)).toBe(true);
  });

  it('counts the play when the whole hand left the screen right after it', () => {
    expect(detectPlayedCard(armed(), [], NOW + 100)).toBe(true);
  });

  it('expires after the play window', () => {
    expect(detectPlayedCard(armed(), ['S-A', 'D-7', 'C-2'], NOW + PLAY_WINDOW_MS + 1)).toBe(false);
  });

  it('draws only when a known trail is worn and motion is not off', () => {
    expect(trailMode(null, 'full')).toBeNull();
    expect(trailMode('confetti', 'full')).toBeNull();
    expect(trailMode('flame', 'off')).toBeNull();
    expect(trailMode('flame', 'reduced')).toBe('reduced');
    expect(trailMode('flame', 'full')).toBe('full');
  });
});

describe('card trail implementations', () => {
  const css = readFileSync(new URL('./cardTrail.css', import.meta.url), 'utf8');

  it('every trail reward has an implementation and vice versa', () => {
    const rewarded = LEVEL_REWARDS.filter((r) => r.slot === 'trail').map((r) => r.id).sort();
    expect([...TRAIL_IDS].sort()).toEqual(rewarded);
  });

  it('each trail renders its own distinct particles', () => {
    const shapes = TRAIL_IDS.map((id) => {
      const html = renderToStaticMarkup(createElement(TrailBurst, { id, mode: 'full', x: 0, y: 0, seed: 1 }));
      const classes = new Set([...html.matchAll(/class="(ct-[\w-]+)/g)].map((m) => m[1]));
      classes.delete('ct-burst');
      for (const c of classes) expect(css, `${id}: .${c} styled`).toContain(`.${c}`);
      expect(classes.size, id).toBeGreaterThan(1);
      return [...classes].sort().join(' ');
    });
    expect(new Set(shapes).size).toBe(TRAIL_IDS.length);
  });

  it('reduced motion draws one soft glow; CSS hides bursts when motion is off', () => {
    for (const id of TRAIL_IDS) {
      const html = renderToStaticMarkup(createElement(TrailBurst, { id, mode: 'reduced', x: 0, y: 0, seed: 1 }));
      expect(html.match(/<i /g)?.length).toBe(1);
      expect(html).toContain('ct-soft');
      expect(css).toContain(`.ct-burst--${id}`);
    }
    expect(css).toContain("[data-motion-effective='off'] .ct-burst");
  });

  it('animates transform/opacity only (GPU-friendly) and never takes pointer input', () => {
    let frames = '';
    for (let i = css.indexOf('@keyframes'); i >= 0; i = css.indexOf('@keyframes', i + 1)) {
      let j = css.indexOf('{', i);
      const start = j;
      let depth = 0;
      do { if (css[j] === '{') depth += 1; else if (css[j] === '}') depth -= 1; j += 1; } while (depth > 0);
      frames += `${css.slice(start, j)}\n`;
    }
    expect(frames.length).toBeGreaterThan(200);
    const props = new Set([...frames.matchAll(/([a-z-]+):/g)].map((m) => m[1]));
    expect([...props].filter((p) => p !== 'transform' && p !== 'opacity')).toEqual([]);
    expect(css).toMatch(/\.card-trail-layer \{[^}]*pointer-events: none/);
  });
});
