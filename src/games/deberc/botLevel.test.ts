import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import { determinize } from '../botSearch';
import type { Card } from '../../models/types';
import { debercReducer } from './engine';
import { debercBotAction } from './ai';
import { debercBotActionAt, debercSearchSpec, searchState } from './botLevel';
import type { DebercState } from './types';

/** A fresh match driven by the normal bot until `stop` holds. */
function stateWhere(seed: number, n: number, stop: (s: DebercState) => boolean): DebercState {
  const rng = makeRng(seed);
  const names = Array.from({ length: n }, (_, i) => `p${i}`);
  let s = debercReducer(null, { type: 'START_DEBERC', playerNames: names, playerTypes: names.map(() => 'ai'), matchSize: 'small' }, { rng })!;
  for (let i = 0; i < 300 && !stop(s); i++) s = debercReducer(s, debercBotAction(s)!, { rng })!;
  if (!stop(s)) throw new Error('state not reached');
  return s;
}

const midPlay = (seed: number, n: number) =>
  stateWhere(seed, n, (s) => s.phase === 'playing' && s.tricksPlayed >= 2 && (s.currentTrick?.plays.length ?? 0) >= 1);
const bidding = (seed: number, n: number) => stateWhere(seed, n, (s) => s.phase === 'bidding');

const key = (c: Card) => `${c.suit}:${c.rank}`;
const keys = (cs: Card[]) => cs.map(key).sort().join();

describe('Deberc bot levels (Stage 46.0)', () => {
  it('normal is exactly the old bot (bidding and play)', () => {
    for (const s of [bidding(3, 4), midPlay(3, 4), midPlay(4, 3)]) {
      expect(debercBotActionAt(s, 'normal')).toEqual(debercBotAction(s));
    }
  });

  it('easy and hard always return a legal move, deterministically', () => {
    for (const s of [midPlay(1, 3), midPlay(2, 4), bidding(5, 3), bidding(6, 4)]) {
      for (const level of ['easy', 'hard'] as const) {
        const a = debercBotActionAt(s, level)!;
        expect(debercReducer(s, a)).not.toBe(s);
        expect(debercBotActionAt(s, level)).toEqual(a);
      }
    }
  });

  it('easy and hard play through a whole hand without an illegal move', () => {
    for (const n of [3, 4]) {
      const rng = makeRng(77 + n);
      const names = Array.from({ length: n }, (_, i) => `p${i}`);
      let s = debercReducer(null, { type: 'START_DEBERC', playerNames: names, playerTypes: names.map(() => 'ai'), matchSize: 'small' }, { rng })!;
      for (let i = 0; i < 200 && s.handHistory.length === 0 && s.phase !== 'finished'; i++) {
        const level = i % 2 === 0 ? 'easy' : 'hard';
        const next = debercReducer(s, debercBotActionAt(s, level)!, { rng })!;
        expect(next).not.toBe(s);
        s = next;
      }
      expect(s.handHistory.length > 0 || s.phase === 'finished').toBe(true);
    }
  });

  for (const n of [3, 4]) {
    it(`${n}p: a sampled world keeps every visible card and only reshuffles hidden ones`, () => {
      const real = midPlay(9, n);
      const seat = real.turnSeat;
      const s = searchState(real, seat);
      // the blanked snapshots carry no hidden information any more
      s.dealtHands.forEach((h, i) => { if (i !== seat) expect(h).toEqual([]); });
      for (let k = 0; k < 5; k++) {
        const w = determinize(s, debercSearchSpec.redact(s, seat), makeRng(100 + k));
        // own hand and everything public stays put
        expect(w.players[seat].hand).toEqual(s.players[seat].hand);
        expect(w.currentTrick).toEqual(s.currentTrick);
        expect(w.wonCards).toEqual(s.wonCards);
        expect(w.tableTrumpCard).toEqual(s.tableTrumpCard);
        expect(w.dealtHands).toEqual(s.dealtHands);
        expect(w.declaredMelds).toEqual(s.declaredMelds);
        // hidden cards are only permuted, counts preserved
        expect(w.players.map((p) => p.hand.length)).toEqual(s.players.map((p) => p.hand.length));
        expect(w.stock.length).toBe(s.stock.length);
        const hidden = (x: DebercState) => [...x.players.flatMap((p) => p.hand), ...x.stock];
        expect(keys(hidden(w))).toBe(keys(hidden(s)));
        // no card exists twice in the world
        const all = [...hidden(w), ...w.wonCards.flat(), ...(w.currentTrick?.plays.map((p) => p.card) ?? [])];
        expect(new Set(all.map(key)).size).toBe(all.length);
        // the face-up trump stays where everyone knows it is (3p stock / 4p dealer's hand)
        const where = (x: DebercState) => x.players.findIndex((p) => p.hand.some((c) => key(c) === key(x.tableTrumpCard)));
        expect(where(w)).toBe(where(s));
        if (n === 3) expect(w.stock.findIndex((c) => key(c) === key(w.tableTrumpCard))).toBe(s.stock.findIndex((c) => key(c) === key(s.tableTrumpCard)));
      }
    });
  }

  it('bidding world: the прикуп packets are reshuffled but the 4p face-up trump stays in the dealer packet', () => {
    const real = bidding(12, 4);
    const seat = real.bidderSeat;
    const s = searchState(real, seat);
    const w = determinize(s, debercSearchSpec.redact(s, seat), makeRng(3));
    expect(w.players[seat].hand).toEqual(s.players[seat].hand);
    expect(w.prykup[s.dealerSeat].some((c) => key(c) === key(s.tableTrumpCard))).toBe(true);
    const pool = (x: DebercState) => [...x.players.flatMap((p) => p.hand), ...x.prykup.flat(), ...x.stock];
    expect(keys(pool(w))).toBe(keys(pool(s)));
  });
});
