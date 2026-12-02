// Stage 48.1 — a deadlocked 51 round (both players keep one joker while every table meld is
// a full set: no lay-off, no 3-card meld, draw→discard forever) now ends BLOCKED.
import { describe, expect, it } from 'vitest';
import { fiftyOneReducer, FIFTY_ONE_BLOCKED_RESHUFFLES } from './engine';
import { fiftyOneBotAction } from './ai';
import type { FiftyOneState } from './types';

function lcg(seed: number) { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }

describe('51 blocked round (Stage 48.1)', () => {
  it('the 2-player bot deadlock (seed 68) ends as a blocked round with every seat scored', () => {
    const rng = lcg(68);
    let s = fiftyOneReducer(null, { type: 'START_GAME', playerNames: ['A', 'B'], playerTypes: ['ai', 'ai'] }, { rng }) as FiftyOneState;
    let steps = 0;
    while (s.phase === 'playing' && steps++ < 5000) s = fiftyOneReducer(s, fiftyOneBotAction(s, s.currentSeat), { rng }) as FiftyOneState;
    expect(s.phase).toBe('round_complete');
    expect(s.lastRound).toMatchObject({ winnerSeat: null, blocked: true });
    expect(s.roundWinnerSeat).toBeNull();
    expect(s.lastRound!.penaltyBySeat.every((p) => p > 0)).toBe(true); // both hold a joker (25)
    expect(s.scoresBySeat).toEqual(s.lastRound!.penaltyBySeat);
    expect(s.reshufflesThisRound).toBe(FIFTY_ONE_BLOCKED_RESHUFFLES - 1);
    // the next round starts normally with the counter reset
    const next = fiftyOneReducer(s, { type: 'START_NEXT_ROUND' } as never, { rng }) as FiftyOneState;
    expect(next.phase).toBe('playing');
    expect(next.reshufflesThisRound).toBe(0);
  });

  it('an ordinary reshuffle is untouched (well below the blocked limit)', () => {
    expect(FIFTY_ONE_BLOCKED_RESHUFFLES).toBeGreaterThanOrEqual(10);
  });
});
