import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import { determinize, DEFAULT_HARD_BUDGET, type BotLevel } from '../botSearch';
import { heartsReducer } from './engine';
import { heartsBotAction } from './ai';
import { heartsBotActionAt, heartsSearchSpec } from './botLevel';
import { getActingHeartsSeat } from './rules';
import { heartsGameDefinition } from './definition';
import type { Card } from '../../models/types';
import type { HeartsState } from './types';

// No wall-clock cut-off in tests: a loaded CI box must not change how many samples run.
const NO_CLOCK = { ...DEFAULT_HARD_BUDGET, samples: 4, maxMs: 1e9 };
const SOAK_HARD = { ...DEFAULT_HARD_BUDGET, samples: 2, maxMs: 1e9 };
const key = (c: Card) => `${c.rank}${c.suit}`;

function start(seed: number, target = 50): HeartsState {
  return heartsReducer(null, {
    type: 'START_GAME', playerNames: ['a', 'b', 'c', 'd'], playerTypes: ['ai', 'ai', 'ai', 'ai'], options: { targetScore: target },
  }, { rng: makeRng(seed) })!;
}
function playingState(seed: number): HeartsState {
  const rng = makeRng(seed);
  let s = start(seed);
  while (s.phase !== 'playing' || s.tricksPlayed < 2) s = heartsReducer(s, heartsBotAction(s, getActingHeartsSeat(s)!)!, { rng })!;
  return s;
}

describe('Hearts bot levels', () => {
  it('normal is exactly the heuristic bot', () => {
    const s = playingState(7);
    expect(heartsBotActionAt(s, 'normal')).toEqual(heartsBotAction(s, getActingHeartsSeat(s)!));
    expect(heartsGameDefinition.botAction(s)).toEqual(heartsBotAction(s, getActingHeartsSeat(s)!));
  });

  it('easy and hard always return a legal move, deterministically', () => {
    for (const seed of [1, 2, 3]) {
      const s = playingState(seed);
      for (const level of ['easy', 'hard'] as const) {
        const a = heartsBotActionAt(s, level, NO_CLOCK)!;
        expect(heartsReducer(s, a)).not.toBe(s);
        expect(heartsBotActionAt(s, level, NO_CLOCK)).toEqual(a);
      }
    }
  });

  it('hard does not peek: a sampled world keeps the own hand and only reshuffles hidden cards', () => {
    const s = playingState(11);
    const seat = getActingHeartsSeat(s)!;
    const view = { ...s, received: [null, null, null, null] };
    const w = determinize(view, heartsSearchSpec.redact(view, seat), makeRng(5));
    expect(w.handsBySeat[seat]).toEqual(s.handsBySeat[seat]);
    const all = (hs: Card[][]) => hs.flat().map(key).sort().join();
    expect(all(w.handsBySeat)).toBe(all(s.handsBySeat));
    expect(w.handsBySeat.map((h) => h.length)).toEqual(s.handsBySeat.map((h) => h.length));
  });

  it('no bot acts on the public between-hands screen', () => {
    let s = start(5);
    const rng = makeRng(5);
    while (s.phase !== 'hand_complete') s = heartsReducer(s, heartsBotAction(s, getActingHeartsSeat(s)!)!, { rng })!;
    for (const level of ['easy', 'normal', 'hard'] as const) expect(heartsBotActionAt(s, level)).toBeNull();
  });

  for (const level of ['easy', 'normal', 'hard'] as BotLevel[]) {
    it(`full-match soak (${level}): terminates and conserves the 52 cards`, () => {
      for (const seed of level === 'hard' ? [41] : [41, 42]) {
        let s = start(seed);
        const rng = makeRng(seed + 100);
        let steps = 0;
        for (; steps < 6000 && s.phase !== 'game_finished'; steps++) {
          if (s.phase === 'hand_complete') { s = heartsReducer(s, { type: 'START_NEXT_HAND' }, { rng })!; continue; }
          const a = heartsBotActionAt(s, level, level === 'hard' ? SOAK_HARD : undefined)!;
          const next = heartsReducer(s, a, { rng })!;
          expect(next, `${level} illegal ${JSON.stringify(a)}`).not.toBe(s);
          s = next;
          const inPlay = s.handsBySeat.flat().length + s.passPicks.flatMap((p) => p ?? []).length
            + (s.currentTrick?.plays.length ?? 0) + s.tricksPlayed * 4;
          if (s.phase === 'passing' || s.phase === 'playing') expect(inPlay).toBe(52);
        }
        expect(s.phase).toBe('game_finished');
        expect(s.winnerSeats.length).toBeGreaterThan(0);
      }
    }, 60_000);
  }
});
