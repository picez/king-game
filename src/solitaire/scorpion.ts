// Scorpion (Скорпіон). Seven columns of seven cards; in the first four the three
// bottom cards are face down. The last three cards are a one-time reserve dealt
// onto the first three columns. ANY face-up card moves together with everything
// on top of it (like Yukon) onto a card one rank higher of the SAME suit; only a
// King (with its load) fills an empty column. A complete King→Ace run of one suit
// leaves for a foundation (as in Spider). Won when all four suits are home.

import { buildDeck, shuffle } from './cards';
import { countCards, flipTops, ids, makePileEngine, top, type PileState } from './pileKit';
import { isSuitRun } from './spider';
import { lookaheadHint } from './solver';

const T = ids('t', 7);
const F = ids('f', 4);

export function dealScorpion(seed: number): PileState {
  const deck = shuffle(buildDeck(1), seed);
  const piles: PileState['piles'] = {};
  for (const f of F) piles[f] = [];
  T.forEach((t, i) => {
    piles[t] = deck.slice(i * 7, i * 7 + 7).map((c, j) => ({ ...c, up: !(i < 4 && j < 3) }));
  });
  piles.s = deck.slice(49).map((c) => ({ ...c, up: false }));
  return { piles, passes: 0 };
}

/** Moves every complete K→A same-suit run to the next empty foundation. */
function removeRuns(s: PileState): PileState {
  let next = s;
  for (const t of T) {
    const p = next.piles[t];
    if (p.length < 13) continue;
    const run = p.slice(p.length - 13);
    if (run[0].rank !== 13 || !isSuitRun(run)) continue;
    const f = F.find((id) => next.piles[id].length === 0);
    if (!f) continue;
    next = { ...next, piles: { ...next.piles, [t]: p.slice(0, p.length - 13), [f]: run } };
  }
  return next === s ? s : flipTops(next);
}

const base = makePileEngine({
  key: 'scorpion',
  deal: dealScorpion,
  sources: () => T,
  targets: () => T,
  canPick(s, from, n) {
    const p = s.piles[from];
    return n <= p.length && p[p.length - n].up;
  },
  canDrop(s, cards, to) {
    const t = top(s.piles[to]);
    if (!t) return cards[0].rank === 13;
    return t.up && t.suit === cards[0].suit && t.rank === cards[0].rank + 1;
  },
  stock(s) {
    const st = s.piles.s;
    if (st.length === 0) return null;
    const piles: PileState['piles'] = { ...s.piles, s: [] };
    st.forEach((c, i) => { piles[T[i]] = [...piles[T[i]], { ...c, up: true }]; });
    return { ...s, piles, passes: s.passes + 1 };
  },
  after: removeRuns,
  won: (s) => countCards(s, 'f') === 52,
  // Runs leave on their own; there is no card-by-card finish.
  canAutoFinish: () => false,
});

/** Scorpion: the look-ahead hint (reveals / runs home) before the kit's greedy one. */
export const scorpion: typeof base = { ...base, hint: (s) => lookaheadHint(base, s) ?? base.hint(s) };
