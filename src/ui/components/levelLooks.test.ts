// Stage 46.1 — level looks on the table: a worn level card back overrides the picked
// back (CardView + the CSS `--card-back`), a worn felt is stamped on <html data-felt>,
// clearing either brings the old look back, and every reward id has its art + CSS.
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LEVEL_REWARDS, NO_LOOKS } from '../../progress/levels';
import { setMyLooks } from '../../progress/myLooksStore';
import { setAppTheme } from './appThemeStore';
import { getCardBackChoice, getCardBackStyle, setCardBackStyle } from './cardBackStore';
import { cardBackUrl, cardBackWebpUrl, effectiveCardBack, LEVEL_CARD_BACKS } from './cardArt';
import { LEVEL_FELTS } from './feltStore';

const ids = (slot: string) => LEVEL_REWARDS.filter((r) => r.slot === slot).map((r) => r.id).sort();
const wear = (looks: Partial<typeof NO_LOOKS>, level = 40) => setMyLooks({ ...NO_LOOKS, ...looks }, level);

afterEach(() => { setMyLooks(null, null); setCardBackStyle('auto'); setAppTheme('midnight'); });

describe('level look catalogues match the rewards', () => {
  it('LEVEL_CARD_BACKS = the cardBack rewards', () => {
    expect([...LEVEL_CARD_BACKS].sort()).toEqual(ids('cardBack'));
  });
  it('LEVEL_FELTS = the felt rewards', () => {
    expect([...LEVEL_FELTS].sort()).toEqual(ids('felt'));
  });
});

describe('effectiveCardBack', () => {
  it('a worn level back wins over the picked style', () => {
    expect(effectiveCardBack('red', 'peacock')).toBe('peacock');
  });
  it('none / unknown / a stock id falls back to the picked style', () => {
    expect(effectiveCardBack('red', null)).toBe('red');
    expect(effectiveCardBack('red', undefined)).toBe('red');
    expect(effectiveCardBack('red', 'nope')).toBe('red');
    expect(effectiveCardBack('blue', 'green')).toBe('blue');
  });
});

describe('cardBackStore follows the worn level back', () => {
  it('overrides the drawn back but not the choice; clearing restores it', () => {
    setCardBackStyle('red');
    wear({ cardBack: 'peacock' });
    expect(getCardBackStyle()).toBe('peacock');
    expect(getCardBackChoice()).toBe('red'); // the Profile picker still shows the pick
    setCardBackStyle('dark');                 // picking while wearing keeps the override
    expect(getCardBackStyle()).toBe('peacock');
    wear({ cardBack: null });
    expect(getCardBackStyle()).toBe('dark');
  });

  it('an auto pick comes back theme-resolved after clearing', () => {
    wear({ cardBack: 'neon' });
    setAppTheme('classic');
    expect(getCardBackStyle()).toBe('neon');
    setMyLooks(null, null);
    expect(getCardBackStyle()).toBe('green');
  });

  it('a back above the level is not worn', () => {
    wear({ cardBack: 'royal' }, 10); // royal opens at 39
    expect(getCardBackStyle()).toBe('blue');
  });

  it('builds URLs for level backs like the stock ones', () => {
    expect(cardBackUrl('gilded')).toContain('cards/back/back-gilded.png');
    expect(cardBackWebpUrl('gilded')).toContain('cards/back/back-gilded.webp');
  });
});

describe('<html> attributes (stubbed document)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const G = globalThis as any;
  const realDoc = G.document;
  let el: { dataset: Record<string, string> };
  beforeEach(() => {
    el = { dataset: {} };
    G.document = { documentElement: el, querySelector: () => null };
    vi.resetModules();
  });
  afterEach(() => { G.document = realDoc; vi.resetModules(); });

  it('data-card-back carries the worn level back and returns to the pick', async () => {
    const looks = await import('../../progress/myLooksStore');
    await import('./cardBackStore');
    expect(el.dataset.cardBack).toBe('blue');
    looks.setMyLooks({ ...NO_LOOKS, cardBack: 'starry' }, 40);
    expect(el.dataset.cardBack).toBe('starry');
    looks.setMyLooks({ ...NO_LOOKS }, 40);
    expect(el.dataset.cardBack).toBe('blue');
  });

  it('data-felt is set from the worn felt and removed when cleared', async () => {
    const looks = await import('../../progress/myLooksStore');
    await import('./feltStore');
    expect(el.dataset.felt).toBeUndefined();
    looks.setMyLooks({ ...NO_LOOKS, felt: 'emerald' }, 40);
    expect(el.dataset.felt).toBe('emerald');
    looks.setMyLooks({ ...NO_LOOKS, felt: 'royal' }, 20); // royal felt opens at 34
    expect(el.dataset.felt).toBeUndefined();
    looks.setMyLooks({ ...NO_LOOKS, felt: 'onyx' }, 40);
    looks.setMyLooks(null, null);
    expect(el.dataset.felt).toBeUndefined();
  });
});

describe('level look assets + CSS', () => {
  const back = (f: string) => join(process.cwd(), 'public', 'cards', 'back', f);
  const css = (f: string) => readFileSync(join(process.cwd(), 'src', 'styles', f), 'utf8');

  it('every cardBack reward has a 750×1050 PNG and a real WebP', () => {
    for (const id of ids('cardBack')) {
      const png = readFileSync(back(`back-${id}.png`));
      expect(png.subarray(1, 4).toString('ascii'), id).toBe('PNG');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], id).toEqual([750, 1050]);
      expect(existsSync(back(`back-${id}.webp`)), id).toBe(true);
      const webp = readFileSync(back(`back-${id}.webp`));
      expect(webp.subarray(8, 12).toString('ascii'), id).toBe('WEBP');
    }
  });

  it('base.css maps every level back to --card-back (PNG + WebP)', () => {
    const base = css('base.css');
    for (const id of ids('cardBack')) {
      expect(base).toContain(`:root[data-card-back="${id}"] { --card-back: url('/cards/back/back-${id}.png'); }`);
      expect(base).toContain(`image-set(url('/cards/back/back-${id}.webp') type('image/webp')`);
    }
  });

  it('felt.css redefines the felt tokens for every felt, on the game screens only', () => {
    const felt = css('felt.css');
    for (const id of ids('felt')) {
      expect(felt).toContain(`:root[data-felt="${id}"] :is(.screen.table-shell, .sol-screen),`);
      expect(felt).toContain(`.felt-swatch[data-felt="${id}"] {`);
    }
    expect(felt).not.toMatch(/--(text|accent|table-rim)\s*:/); // only felt tokens change
  });
});
