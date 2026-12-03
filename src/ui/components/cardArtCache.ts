// Which card faces this page has already loaded. Every CardView used to learn it for
// itself, so a card that mounted again (drawn from the stock, moved to another pile)
// showed the text fallback for a frame or two before the same, long-cached artwork.

import { ART_RANKS, ART_SUITS, cardFaceUrl, cardFaceWebpUrl } from './cardArt';

/** Loaded URL → an element that keeps the image in the browser's memory cache. */
const loaded = new Map<string, HTMLImageElement | null>();
let preloading = false;

export const isArtLoaded = (url: string): boolean => loaded.has(url);

export function markArtLoaded(url: string, keep?: HTMLImageElement): void {
  if (loaded.has(url)) return;
  let img = keep ?? null;
  // Keys are the PNG URLs; the bytes the browser holds are the (smaller) WebP.
  if (!img && typeof Image !== 'undefined') { img = new Image(); img.src = cardFaceWebpUrl(url); }
  loaded.set(url, img);
}

/** Loads and decodes all 52 faces ahead of time, so any card can turn up without a flash. */
export function preloadCardFaces(): void {
  if (preloading || typeof Image === 'undefined') return;
  preloading = true;
  for (const suit of ART_SUITS) {
    for (const rank of ART_RANKS) {
      const url = cardFaceUrl(suit, rank);
      if (!url || loaded.has(url)) continue;
      const img = new Image();
      img.decoding = 'async';
      img.src = cardFaceWebpUrl(url);
      // A failed face (e.g. a browser without WebP) stays unmarked: its card loads it again itself, or shows the text.
      img.decode().then(() => markArtLoaded(url, img)).catch(() => {});
    }
  }
}
