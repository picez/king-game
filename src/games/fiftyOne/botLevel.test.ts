import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import { determinize } from '../botSearch';
import { fiftyOneReducer } from './engine';
import { fiftyOneBotAction } from './ai';
import { FIFTY_ONE_HARD_BUDGET, fiftyOneBotActionAt, fiftyOneSearchReducer, fiftyOneSearchSpec } from './botLevel';
import { getActingFiftyOneSeat } from './rules';
import type { FiftyOneCard, FiftyOneState } from './types';

/** A live round after `steps` normal-bot moves (a few melds on the table by then). */
function midRound(seed: number, players: number, steps: number): FiftyOneState {
  const rng = makeRng(seed);
  const names = Array.from({ length: players }, (_, i) => `p${i}`);
  let s = fiftyOneReducer(null, { type: 'START_GAME', playerNames: names, playerTypes: names.map(() => 'ai'), dealerSeat: 0 }, { rng })!;
  for (let i = 0; i < steps && s.phase === 'playing'; i++) {
    s = fiftyOneReducer(s, fiftyOneBotAction(s, getActingFiftyOneSeat(s)!), { rng })!;
  }
  return s;
}

/** Advance (normal bots) until the acting seat must discard or draw — the levels' choice points. */
function atStep(s: FiftyOneState, step: 'draw' | 'meld_discard', rng = makeRng(1)): FiftyOneState {
  for (let i = 0; i < 200 && s.phase === 'playing'; i++) {
    const seat = s.currentSeat;
    const a = fiftyOneBotAction(s, seat);
    if (s.turnStep === step && (step === 'draw' || a.type === 'DISCARD')) return s;
    s = fiftyOneReducer(s, a, { rng })!;
  }
  return s;
}

const ids = (cards: FiftyOneCard[]) => cards.map((c) => c.id);
const sortedIds = (cards: FiftyOneCard[]) => ids(cards).sort().join();

describe('51 bot levels (Stage 46.0)', () => {
  it('normal is exactly the old bot', () => {
    for (const seed of [1, 2, 3]) {
      for (const step of ['draw', 'meld_discard'] as const) {
        const s = atStep(midRound(seed, 3, 12), step);
        const seat = s.currentSeat;
        expect(fiftyOneBotActionAt(s, seat, 'normal')).toEqual(fiftyOneBotAction(s, seat));
      }
    }
  });

  it('easy and hard always return a legal move, deterministically', () => {
    for (const seed of [1, 2]) {
      for (const step of ['draw', 'meld_discard'] as const) {
        const s = atStep(midRound(seed, 2, 10), step);
        const seat = s.currentSeat;
        // No wall-clock cut-off here, so a slow CI machine cannot change the sample count.
        const budget = { ...FIFTY_ONE_HARD_BUDGET, maxMs: 1e9 };
        for (const level of ['easy', 'hard'] as const) {
          const a = fiftyOneBotActionAt(s, seat, level, budget);
          expect(fiftyOneReducer(s, a, { rng: makeRng(3) })).not.toBe(s);
          expect(fiftyOneBotActionAt(s, seat, level, budget)).toEqual(a);
        }
      }
    }
  });

  it('easy mistakes stay plausible: same kind of move as the normal bot', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = atStep(midRound(seed, 2, 6), 'meld_discard');
      const seat = s.currentSeat;
      const normal = fiftyOneBotAction(s, seat);
      const easy = fiftyOneBotActionAt(s, seat, 'easy');
      expect(easy.type).toBe(normal.type);
      if (easy.type === 'DISCARD' && normal.type === 'DISCARD' && !normal.card.joker) expect(easy.card.joker).toBe(false);
    }
  });

  it('the search fast path gives exactly the engine result, move by move', () => {
    for (const players of [2, 4]) {
      for (const seed of [21, 22, 23]) {
        let s = midRound(seed, players, 0);
        for (let i = 0; i < 400 && s.phase === 'playing'; i++) {
          const a = fiftyOneBotAction(s, s.currentSeat);
          const fast = fiftyOneSearchReducer(s, a, { rng: makeRng(i) })!;
          const slow = fiftyOneReducer(s, a, { rng: makeRng(i) })!;
          expect(JSON.parse(JSON.stringify(fast))).toEqual(JSON.parse(JSON.stringify(slow)));
          s = slow;
        }
        // Illegal moves stay no-ops on the fast path too.
        expect(fiftyOneSearchReducer(s, { type: 'DISCARD', card: { id: 'nope', joker: false, suit: 'hearts', rank: '2' } })).toBe(s);
      }
    }
  });

  it('a sampled world keeps every visible card and reshuffles only hidden ones', () => {
    for (const seed of [11, 12, 13]) {
      const s = midRound(seed, 4, 40);
      const seat = s.currentSeat;
      const w = determinize(s, fiftyOneSearchSpec.redact(s, seat), makeRng(5));
      // Visible: own hand, every meld on the table (incl. joker representations), the discard pile.
      expect(w.handsBySeat[seat]).toEqual(s.handsBySeat[seat]);
      expect(w.publicMelds).toEqual(s.publicMelds);
      expect(w.discardPile).toEqual(s.discardPile);
      // Hidden: other hands + the draw pile — same counts, same multiset of physical cards.
      expect(w.handsBySeat.map((h) => h.length)).toEqual(s.handsBySeat.map((h) => h.length));
      expect(w.drawPile.length).toBe(s.drawPile.length);
      const hidden = (x: FiftyOneState) => sortedIds([...x.handsBySeat.filter((_, i) => i !== seat).flat(), ...x.drawPile]);
      expect(hidden(w)).toBe(hidden(s));
      // Something actually moved (the bot does not see the real deal).
      expect(ids(w.drawPile).join()).not.toBe(ids(s.drawPile).join());
      // Every physical card (jokers included) still appears exactly once.
      const all = [...w.handsBySeat.flat(), ...w.drawPile, ...w.discardPile, ...w.publicMelds.flatMap((m) => m.cards)];
      expect(new Set(ids(all)).size).toBe(all.length);
      expect(all.filter((c) => c.joker).length).toBe(
        [...s.handsBySeat.flat(), ...s.drawPile, ...s.discardPile, ...s.publicMelds.flatMap((m) => m.cards)].filter((c) => c.joker).length,
      );
      // A hidden card keeps its own identity (id ↔ suit/rank never split).
      for (const c of all) if (!c.joker) expect(c.id.endsWith(`-${c.suit}-${c.rank}`)).toBe(true);
    }
  });
});
