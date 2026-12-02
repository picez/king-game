import { describe, expect, it } from 'vitest';
import { makeRng } from '../../core/rng';
import { determinize } from '../botSearch';
import { pokerBotAction } from './ai';
import { pokerBotActionAt, pokerSearchSpec } from './botLevel';
import { pokerReducer } from './engine';
import { getActingPokerSeat } from './rules';
import type { PokerCard, PokerState } from './types';

// Generous wall clock so the sample count (not the machine speed) bounds the search →
// the move is deterministic even on a slow CI runner.
const BUDGET = { samples: 12, maxMs: 60_000, maxRolloutSteps: 120 };

function start(players: number, seed: number): PokerState {
  const names = Array.from({ length: players }, (_, i) => `p${i}`);
  return pokerReducer(null, {
    type: 'START_GAME', playerNames: names, playerTypes: names.map(() => 'ai' as const), playerCount: players, buttonSeat: 0,
  }, { rng: makeRng(seed) })!;
}

/** Advance with the normal bot until the flop (or later) is out, still betting. */
function postflop(players: number, seed: number): PokerState | null {
  let s = start(players, seed);
  const rng = makeRng(seed + 1);
  for (let i = 0; i < 60 && s.phase === 'betting' && s.board.length === 0; i++) {
    // Everyone just calls/checks pre-flop so the hand reaches the flop.
    const a = pokerReducer(s, { type: 'CALL' }, { rng }) !== s ? { type: 'CALL' as const } : { type: 'CHECK' as const };
    s = pokerReducer(s, a, { rng })!;
  }
  return s.phase === 'betting' && s.board.length >= 3 ? s : null;
}

const ids = (cards: PokerCard[]) => cards.map((c) => c.id);

describe('Poker bot levels (Stage 46.0)', () => {
  it('normal is exactly the old bot', () => {
    for (const seed of [1, 2, 3, 4]) {
      const s = start(4, seed);
      const seat = getActingPokerSeat(s)!;
      expect(pokerBotActionAt(s, seat, 'normal')).toEqual(pokerBotAction(s, seat));
    }
  });

  it('easy and hard always return a legal move, deterministically', () => {
    const states = [start(2, 5), start(4, 6), postflop(2, 7), postflop(3, 8)].filter((s): s is PokerState => !!s);
    expect(states.length).toBeGreaterThanOrEqual(3);
    for (const s of states) {
      const seat = getActingPokerSeat(s)!;
      for (const level of ['easy', 'hard'] as const) {
        const a = pokerBotActionAt(s, seat, level, BUDGET);
        expect(pokerReducer(s, a), `${level} ${JSON.stringify(a)}`).not.toBe(s);
        expect(pokerBotActionAt(s, seat, level, BUDGET)).toEqual(a);
      }
    }
  });

  it('easy and hard play whole hands legally', () => {
    for (const level of ['easy', 'hard'] as const) {
      let s = start(3, 21);
      const rng = makeRng(22);
      for (let i = 0; i < 40 && s.phase === 'betting'; i++) {
        const seat = getActingPokerSeat(s)!;
        const a = seat === 0 ? pokerBotActionAt(s, seat, level, BUDGET) : pokerBotAction(s, seat);
        const next = pokerReducer(s, a, { rng })!;
        expect(next, JSON.stringify(a)).not.toBe(s);
        s = next;
      }
      expect(s.phase).not.toBe('betting');
    }
  });

  it('a sampled world keeps own hole cards and the board, reshuffles only hidden cards', () => {
    const s = postflop(3, 9)!;
    expect(s).not.toBeNull();
    const seat = getActingPokerSeat(s)!;
    const redacted = pokerSearchSpec.redact(s, seat);
    const w = determinize(s, redacted, makeRng(5));
    expect(w.holeCardsBySeat[seat]).toEqual(s.holeCardsBySeat[seat]);
    expect(w.board).toEqual(s.board);
    // Same card multiset overall, same counts per zone.
    const all = (x: PokerState) => [...x.holeCardsBySeat.flat(), ...x.board, ...x.deck, ...x.burned].map((c) => c.id).sort();
    expect(all(w)).toEqual(all(s));
    expect(w.holeCardsBySeat.map((h) => h.length)).toEqual(s.holeCardsBySeat.map((h) => h.length));
    expect(w.deck.length).toBe(s.deck.length);
    expect(w.burned.length).toBe(s.burned.length);
    // Hidden cards really move (opponents' holes / deck differ in some world).
    const hiddenKey = (x: PokerState) => [...x.holeCardsBySeat.filter((_, i) => i !== seat).flat(), ...x.deck].map((c) => c.id).join();
    expect(hiddenKey(w)).not.toBe(hiddenKey(s));
    // Nothing visible to the seat moved into a hidden slot, nor vice versa.
    const visible = new Set([...ids(s.holeCardsBySeat[seat]), ...ids(s.board)]);
    for (const c of [...w.holeCardsBySeat.filter((_, i) => i !== seat).flat(), ...w.deck, ...w.burned]) {
      expect(visible.has(c.id)).toBe(false);
    }
  });
});
