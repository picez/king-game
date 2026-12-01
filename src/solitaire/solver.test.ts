import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dealFreeCell, freecell } from './freecell';
import { makeKlondike } from './klondike';
import { canonicalKey, lookaheadHint, solveFreeCell } from './solver';
import type { PileState } from './pileKit';

describe('solveFreeCell', () => {
  // The wall-clock cap protects a slow phone; here a busy machine must not decide the result.
  beforeEach(() => { vi.spyOn(performance, 'now').mockReturnValue(0); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('finds a line that really wins, move by move', () => {
    for (const seed of [1, 2, 3, 11, 617]) {
      const line = solveFreeCell(freecell, dealFreeCell(seed));
      expect(line).not.toBeNull();
      let s: PileState | null = dealFreeCell(seed);
      for (const m of line!) { s = freecell.apply(s!, m); expect(s).not.toBeNull(); }
      expect(freecell.won(s!)).toBe(true);
    }
  });

  it('the hint follows the line (cached) to a win', () => {
    let s = dealFreeCell(5);
    for (let i = 0; i < 400 && !freecell.won(s); i++) s = freecell.apply(s, freecell.hint(s)!)!;
    expect(freecell.won(s)).toBe(true);
  });

  it('canonicalKey ignores the order of columns and cells', () => {
    const s = dealFreeCell(9);
    const swapped: PileState = { ...s, piles: { ...s.piles, t0: s.piles.t3, t3: s.piles.t0 } };
    expect(canonicalKey(swapped)).toBe(canonicalKey(s));
  });
});

describe('Klondike look-ahead is honest', () => {
  const k = makeKlondike(1);
  it('gives the same hint whatever is under the face-down cards and in the stock', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = k.deal(seed);
      // Shuffle the hidden identities: swap face-down cards between columns and reverse the stock.
      const piles = { ...s.piles };
      const hidden = Object.keys(piles).filter((id) => id.startsWith('t')).flatMap((id) => piles[id].filter((c) => !c.up));
      const rotated = [...hidden.slice(1), hidden[0]];
      let j = 0;
      for (const id of Object.keys(piles).filter((x) => x.startsWith('t'))) {
        piles[id] = piles[id].map((c) => (c.up ? c : { ...rotated[j++], up: false }));
      }
      piles.s = [...piles.s].reverse();
      const other: PileState = { ...s, piles };
      expect(lookaheadHint(k, other)).toEqual(lookaheadHint(k, s));
    }
  });
});
