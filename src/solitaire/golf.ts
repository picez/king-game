// Golf (Гольф). Seven columns of five face-up cards; one card starts the waste,
// the other 16 are the stock (one at a time, no redeal). Play the top card of a
// column onto the waste when it is one rank higher or lower — no corner turn
// between King and Ace (that is what sets it apart from TriPeaks). Won when
// every column is cleared; cards left in the stock do not matter.

import { buildDeck, shuffle } from './cards';
import type { PileMove } from './engine';
import { countCards, ids, makePileEngine, top, type PileState } from './pileKit';

const T = ids('t', 7);

export function dealGolf(seed: number): PileState {
  const deck = shuffle(buildDeck(1), seed).map((c) => ({ ...c, up: true }));
  const piles: PileState['piles'] = {};
  T.forEach((t, i) => { piles[t] = deck.slice(i * 5, i * 5 + 5); });
  piles.w = [deck[35]];
  piles.s = deck.slice(36).map((c) => ({ ...c, up: false }));
  return { piles, passes: 0 };
}

export const golfFits = (a: number, b: number): boolean => Math.abs(a - b) === 1;

const base = makePileEngine({
  key: 'golf',
  deal: dealGolf,
  sources: () => T,
  targets: () => ['w'],
  canPick: (s, from, n) => n === 1 && s.piles[from].length > 0,
  canDrop(s, cards, to) {
    const w = top(s.piles[to]);
    return to === 'w' && cards.length === 1 && !!w && golfFits(cards[0].rank, w.rank);
  },
  stock(s) {
    const st = s.piles.s;
    if (st.length === 0) return null;
    return { ...s, piles: { ...s.piles, s: st.slice(0, -1), w: [...s.piles.w, { ...st[st.length - 1], up: true }] }, passes: s.passes + 1 };
  },
  won: (s) => countCards(s, 't') === 0,
  canAutoFinish: () => false,
});

type Play = Extract<PileMove, { t: 'move' }>;
const plays = (x: PileState): Play[] => base.legal(x).filter((m): m is Play => m.t === 'move');

/**
 * Exact search for a winning line (bounded). A Golf position is fully described
 * by the column heights, the stock size and the waste's top rank (the deal order
 * is fixed), so it runs on plain numbers with a memo. Returns the first move of
 * a win; null when there is none or the budget ran out.
 */
function winningMove(s: PileState, budget = 300_000): PileMove | null {
  const cols = T.map((t) => s.piles[t].map((c) => c.rank));
  const stock = s.piles.s.map((c) => c.rank);
  const h = cols.map((c) => c.length);
  const base6 = Math.max(...h) + 1;
  const memo = new Map<number, boolean>();
  let left = budget;
  const key = (sl: number, w: number) => {
    let k = 0;
    for (const x of h) k = k * base6 + x;
    return (k * (stock.length + 1) + sl) * 14 + w;
  };
  const wins = (sl: number, w: number): boolean => {
    if (h.every((x) => x === 0)) return true;
    if (--left < 0) return false;
    const k = key(sl, w);
    const known = memo.get(k);
    if (known !== undefined) return known;
    let ok = false;
    for (let i = 0; i < h.length && !ok; i++) {
      if (h[i] === 0) continue;
      const r = cols[i][h[i] - 1];
      if (!golfFits(r, w)) continue;
      h[i]--;
      ok = wins(sl, r);
      h[i]++;
    }
    if (!ok && sl > 0) ok = wins(sl - 1, stock[sl - 1]);
    if (left >= 0) memo.set(k, ok);
    return ok;
  };
  const w0 = top(s.piles.w)?.rank ?? 0;
  for (let i = 0; i < h.length; i++) {
    if (h[i] === 0 || !golfFits(cols[i][h[i] - 1], w0)) continue;
    const r = cols[i][h[i] - 1];
    h[i]--;
    const ok = wins(stock.length, r);
    h[i]++;
    if (ok) return { t: 'move', from: T[i], n: 1, to: 'w' };
    if (left < 0) return null;
  }
  if (stock.length > 0 && wins(stock.length - 1, stock[stock.length - 1])) return { t: 'stock' };
  return null;
}

/**
 * Golf hint: a move of a winning line when one is found; otherwise the first
 * play of the longest chain the columns allow before the stock is needed (ties
 * go to the deeper column, which is what blocks a deal); the stock when nothing fits.
 */
function hint(s: PileState): PileMove | null {
  const first = plays(s);
  if (first.length === 0) return s.piles.s.length ? { t: 'stock' } : null;
  const sure = winningMove(s);
  if (sure) return sure;
  let budget = 20_000;
  const longest = (x: PileState): number => {
    let best = 0;
    for (const m of plays(x)) {
      if (--budget < 0) break;
      best = Math.max(best, 1 + longest(base.apply(x, m)!));
    }
    return best;
  };
  let pick = first[0];
  let bestLen = -1;
  let bestDepth = -1;
  for (const m of first) {
    const len = 1 + longest(base.apply(s, m)!);
    const depth = s.piles[m.from].length;
    if (len > bestLen || (len === bestLen && depth > bestDepth)) { pick = m; bestLen = len; bestDepth = depth; }
  }
  return pick;
}

export const golf: typeof base = { ...base, hint, cardsLeft: (s) => countCards(s, 't') };
