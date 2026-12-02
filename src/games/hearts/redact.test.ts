import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import { heartsReducer } from './engine';
import { heartsBotAction } from './ai';
import { heartsRedactStateFor } from './redact';
import { getActingHeartsSeat } from './rules';
import type { Card } from '../../models/types';
import type { HeartsState } from './types';

const isHidden = (c: Card) => (c.rank as string) === '?';
const key = (c: Card) => `${c.rank}${c.suit}`;

function start(seed: number): HeartsState {
  return heartsReducer(null, { type: 'START_GAME', playerNames: ['A', 'B', 'C', 'D'], dealerSeat: 3 }, { rng: makeRng(seed) })!;
}
function step(s: HeartsState): HeartsState {
  if (s.phase === 'hand_complete') return heartsReducer(s, { type: 'START_NEXT_HAND' }, { rng: makeRng(s.handNumber) })!;
  return heartsReducer(s, heartsBotAction(s, getActingHeartsSeat(s)!)!)!;
}

/** Every real card a view exposes in private places (hands, picks, received). */
function privateCards(v: HeartsState): string[] {
  return [...v.handsBySeat.flat(), ...v.passPicks.flatMap((p) => p ?? []), ...v.received.flatMap((r) => r ?? [])]
    .filter((c) => !isHidden(c)).map(key);
}

describe('Hearts redaction', () => {
  it('never leaks another seat\'s hand, pick or received cards — at any point of a match', () => {
    let s = start(31);
    for (let i = 0; i < 1200 && s.phase !== 'game_finished'; i++) {
      for (const viewer of [0, 1, 2, 3, null] as const) {
        const v = heartsRedactStateFor(s, viewer);
        const own = viewer == null ? [] : [
          ...s.handsBySeat[viewer], ...(s.passPicks[viewer] ?? []), ...(s.received[viewer] ?? []),
        ].map(key);
        expect(privateCards(v).sort()).toEqual(own.sort());
        // counts are kept (a back per hidden card)
        expect(v.handsBySeat.map((h) => h.length)).toEqual(s.handsBySeat.map((h) => h.length));
        // who has picked is public, what was picked is not
        expect(v.passPicks.map((p) => p == null)).toEqual(s.passPicks.map((p) => p == null));
        for (let seat = 0; seat < 4; seat++) if (seat !== viewer) expect(v.received[seat]).toBeNull();
      }
      s = step(s);
    }
  });

  it('a pick is hidden from the others the moment it is made; the picker still sees it', () => {
    const s0 = start(7);
    const seat = s0.currentSeat;
    const s1 = heartsReducer(s0, heartsBotAction(s0, seat)!)!;
    expect(heartsRedactStateFor(s1, seat).passPicks[seat]!.every((c) => !isHidden(c))).toBe(true);
    for (const viewer of [0, 1, 2, 3, null]) {
      if (viewer === seat) continue;
      const p = heartsRedactStateFor(s1, viewer).passPicks[seat]!;
      expect(p).toHaveLength(3);
      expect(p.every(isHidden)).toBe(true);
    }
  });

  it('a spectator sees no card in any hand; public table state is untouched', () => {
    let s = start(9);
    while (s.phase !== 'playing' || (s.currentTrick?.plays.length ?? 0) < 2) s = step(s);
    const v = heartsRedactStateFor(s, null);
    expect(v.handsBySeat.flat().every(isHidden)).toBe(true);
    expect(v.currentTrick).toEqual(s.currentTrick);
    expect(v.scoresBySeat).toEqual(s.scoresBySeat);
    expect(v.received).toEqual([null, null, null, null]);
  });
});
