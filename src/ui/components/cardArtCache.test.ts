// A card that mounts again (drawn from the stock, moved between piles) must paint its
// artwork on its FIRST frame — the text fallback flashing first looked like another card.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import CardView from './CardView';
import { cardFaceUrl } from './cardArt';
import { isArtLoaded, markArtLoaded, preloadCardFaces } from './cardArtCache';

const html = (rank: '9' | 'Q') => renderToStaticMarkup(createElement(CardView, { card: { suit: 'clubs', rank, value: 9 } as never }));

describe('card art cache', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a card whose art is already loaded renders as art on the first frame', () => {
    expect(html('9')).not.toContain('card--art');
    markArtLoaded(cardFaceUrl('clubs', '9')!);
    expect(html('9')).toContain('card--art');
    expect(html('9')).toContain('decoding="sync"');
    expect(html('9')).toContain('srcSet="/cards/faces/clubs-9.webp"');
    expect(html('Q')).not.toContain('card--art');
  });

  it('the preloader fetches each face not loaded yet once and marks each one when it is ready', async () => {
    const made: string[] = [];
    vi.stubGlobal('Image', class { decoding = ''; set src(u: string) { made.push(u); } decode() { return Promise.resolve(); } });
    preloadCardFaces();
    preloadCardFaces();
    await Promise.resolve(); await Promise.resolve();
    expect(new Set(made).size).toBe(51); // 9♣ is loaded already
    expect(made.length).toBe(51);
    expect(made.every((u) => u.endsWith('.webp'))).toBe(true); // the small twin, not the PNG
    expect(isArtLoaded(cardFaceUrl('hearts', 'Q')!)).toBe(true);
  });

  it('artwork that has not loaded yet never paints over the text fallback', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/game.css'), 'utf8');
    expect(css).toMatch(/\.card:not\(\.card--art\) \.card__art \{ opacity: 0; \}/);
  });
});
