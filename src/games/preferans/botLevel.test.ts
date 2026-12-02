import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import { determinize } from '../botSearch';
import { preferansBotAction } from './ai';
import { preferansBotActionAt, preferansSearchSpec } from './botLevel';
import { preferansReducer } from './engine';
import { getActingPreferansSeat } from './rules';
import type { Card, PreferansState } from './types';

function start(seed: number, variants = false): { s: PreferansState; rng: () => number } {
  const rng = makeRng(seed);
  const s = preferansReducer(null, {
    type: 'START_GAME', playerNames: ['a', 'b', 'c'], playerTypes: ['ai', 'ai', 'ai'], dealerSeat: 0,
    options: { targetScore: 1000, misere: variants, allPass: variants },
  }, { rng })!;
  return { s, rng };
}

/** Advance with the normal bot until `stop` holds. */
function advance(seed: number, stop: (s: PreferansState) => boolean, variants = false): PreferansState {
  let { s, rng } = start(seed, variants);
  for (let i = 0; i < 200 && !stop(s); i++) s = preferansReducer(s, preferansBotAction(s, getActingPreferansSeat(s)!), { rng })!;
  if (!stop(s)) throw new Error('state not reached');
  return s;
}

const midPlay = (seed: number) => advance(seed, (s) => s.phase === 'playing' && s.completedTricks.length === 3 && s.currentTrick!.plays.length === 1);
const beforeDiscard = (seed: number) => advance(seed, (s) => s.phase === 'talon' && s.talon.length === 0 && s.discards.length === 0);
const bidding = (seed: number) => advance(seed, (s) => s.phase === 'bidding');
const key = (cards: Card[]) => cards.map((c) => c.suit + c.rank).sort().join();

describe('Preferans bot levels (Stage 46.0)', () => {
  it('normal is exactly the old bot in every acting phase', () => {
    for (const s of [bidding(3), beforeDiscard(4), midPlay(5)]) {
      const seat = getActingPreferansSeat(s)!;
      expect(preferansBotActionAt(s, seat, 'normal')).toEqual(preferansBotAction(s, seat));
    }
  });

  it('easy and hard always return a legal move, deterministically', () => {
    for (const s of [bidding(1), beforeDiscard(2), midPlay(3), midPlay(6)]) {
      const seat = getActingPreferansSeat(s)!;
      for (const level of ['easy', 'hard'] as const) {
        const a = preferansBotActionAt(s, seat, level);
        expect(preferansReducer(s, a)).not.toBe(s);
        expect(preferansBotActionAt(s, seat, level)).toEqual(a);
      }
    }
  });

  it('a bot-only hand at every level plays through to the score', () => {
    for (const level of ['easy', 'hard'] as const) {
      let { s, rng } = start(21, true);
      for (let i = 0; i < 200 && s.phase !== 'hand_complete' && s.phase !== 'game_finished'; i++) {
        const seat = getActingPreferansSeat(s)!;
        const next = preferansReducer(s, preferansBotActionAt(s, seat, seat === 0 ? level : 'normal'), { rng })!;
        expect(next).not.toBe(s);
        s = next;
      }
      expect(['hand_complete', 'game_finished']).toContain(s.phase);
    }
  });

  it('a sampled world keeps the own hand and played cards, reshuffles only hidden ones', () => {
    const s = midPlay(11);
    for (const seat of [0, 1, 2]) {
      const w = determinize(s, preferansSearchSpec.redact(s, seat), makeRng(5 + seat));
      expect(w.handsBySeat[seat]).toEqual(s.handsBySeat[seat]);
      expect(w.currentTrick).toEqual(s.currentTrick);
      expect(w.completedTricks).toEqual(s.completedTricks);
      expect(w.handsBySeat.map((h) => h.length)).toEqual(s.handsBySeat.map((h) => h.length));
      expect(w.discards.length).toBe(s.discards.length);
      // The pool = the two other hands + the discards (hidden from defenders), same cards.
      const hidden = (x: PreferansState) => [...x.handsBySeat.filter((_, i) => i !== seat).flat(), ...x.discards];
      expect(key(hidden(w))).toBe(key(hidden(s)));
      // The declarer knows its own discards: they never move for it.
      if (seat === s.declarerSeat) expect(w.discards).toEqual(s.discards);
      // Every card exists exactly once.
      const all = [...w.handsBySeat.flat(), ...w.discards, ...w.talon, ...w.completedTricks.flatMap((t) => t.plays.map((p) => p.card)), ...w.currentTrick!.plays.map((p) => p.card)];
      expect(new Set(all.map((c) => c.suit + c.rank)).size).toBe(32);
    }
  });

  it('during the auction the talon is part of the hidden pool', () => {
    const s = bidding(13);
    const seat = getActingPreferansSeat(s)!;
    let moved = false;
    for (let n = 0; n < 10; n++) {
      const w = determinize(s, preferansSearchSpec.redact(s, seat), makeRng(n));
      expect(w.handsBySeat[seat]).toEqual(s.handsBySeat[seat]);
      expect(w.talon.length).toBe(2);
      const pool = (x: PreferansState) => [...x.handsBySeat.filter((_, i) => i !== seat).flat(), ...x.talon];
      expect(key(pool(w))).toBe(key(pool(s)));
      if (key(w.talon) !== key(s.talon)) moved = true;
    }
    expect(moved).toBe(true);
  });
});
