import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import { tarneebReducer } from './engine';
import { tarneebBotAction } from './ai';
import { tarneebBotActionAt, tarneebSearchSpec } from './botLevel';
import { determinize, DEFAULT_HARD_BUDGET } from '../botSearch';

// No wall-clock cut-off in tests: a loaded CI box must not change how many samples run.
const NO_CLOCK = { ...DEFAULT_HARD_BUDGET, samples: 4, maxMs: 1e9 };
import { getActingTarneebSeat } from './rules';
import type { TarneebState } from './types';

function playingState(seed: number): TarneebState {
  const rng = makeRng(seed);
  let s = tarneebReducer(null, { type: 'START_GAME', playerNames: ['a', 'b', 'c', 'd'], playerTypes: ['ai', 'ai', 'ai', 'ai'], options: { targetScore: 41 } }, { rng })!;
  while (s.phase !== 'playing') s = tarneebReducer(s, tarneebBotAction(s, getActingTarneebSeat(s)!), { rng })!;
  return s;
}

describe('Tarneeb bot levels (Stage 46.0)', () => {
  it('normal is exactly the old bot', () => {
    const s = playingState(7);
    const seat = getActingTarneebSeat(s)!;
    expect(tarneebBotActionAt(s, seat, 'normal')).toEqual(tarneebBotAction(s, seat));
  });

  it('easy and hard always return a legal move, deterministically', () => {
    for (const seed of [1, 2, 3]) {
      const s = playingState(seed);
      const seat = getActingTarneebSeat(s)!;
      for (const level of ['easy', 'hard'] as const) {
        const a = tarneebBotActionAt(s, seat, level, NO_CLOCK);
        expect(tarneebReducer(s, a)).not.toBe(s);
        expect(tarneebBotActionAt(s, seat, level, NO_CLOCK)).toEqual(a);
      }
    }
  });

  it('a sampled world keeps the own hand and played cards, reshuffles only hidden ones', () => {
    const s = playingState(11);
    const seat = getActingTarneebSeat(s)!;
    const w = determinize(s, tarneebSearchSpec.redact(s, seat), makeRng(5));
    expect(w.handsBySeat[seat]).toEqual(s.handsBySeat[seat]);
    const key = (hs: TarneebState['handsBySeat']) => hs.flat().map((c) => c.suit + c.rank).sort().join();
    expect(key(w.handsBySeat)).toBe(key(s.handsBySeat));
    expect(w.handsBySeat.map((h) => h.length)).toEqual(s.handsBySeat.map((h) => h.length));
  });
});
