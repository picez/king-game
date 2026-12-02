import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import { gameReducer } from '../../core/gameEngine';
import { botAction } from '../../net/botAction';
import { determinize } from '../botSearch';
import { kingBeforeLookahead, kingBotActionAt, kingSearchSpec } from './botLevel';
import type { GameModeId, GameState } from '../../models/types';

/** A round in progress: dealer's choice of `modeId`, setup + `plays` cards by normal bots. */
function playingState(seed: number, n: 3 | 4, modeId: GameModeId, plays = 0): GameState {
  const rng = makeRng(seed);
  const names = Array.from({ length: n }, (_, i) => `P${i}`);
  let s = gameReducer(null, { type: 'START_GAME', playerNames: names, playerTypes: names.map(() => 'ai'), modeSelectionType: 'dealer_choice' }, { rng })!;
  s = gameReducer(s, { type: 'CHOOSE_MODE', modeId })!;
  let played = 0;
  while (s.status !== 'playing' || played < plays) {
    if (s.status === 'trick_complete') { s = gameReducer(s, { type: 'NEXT_TRICK' })!; continue; }
    if (s.status !== 'playing' && s.status !== 'select_trump' && s.status !== 'kitty_exchange') throw new Error(`round ended at ${s.status}`);
    if (s.status === 'playing') played++;
    s = gameReducer(s, botAction(s)!, { rng })!;
  }
  return s;
}

const cases: [number, 3 | 4, GameModeId, number][] = [
  [1, 4, 'no_hearts', 0], [2, 3, 'trump', 1], [3, 4, 'king_of_hearts', 5], [4, 3, 'no_tricks', 2],
];

describe('King bot levels (Stage 46.0)', () => {
  it('normal is exactly the old bot, including setup screens', () => {
    for (const [seed, n, mode, plays] of cases) {
      const s = playingState(seed, n, mode, plays);
      expect(kingBotActionAt(s, 'normal')).toEqual(botAction(s));
    }
    const rng = makeRng(9);
    const setup = gameReducer(null, { type: 'START_GAME', playerNames: ['a', 'b', 'c'], playerTypes: ['ai', 'ai', 'ai'], modeSelectionType: 'dealer_choice' }, { rng })!;
    for (const level of ['easy', 'normal', 'hard'] as const) expect(kingBotActionAt(setup, level)).toEqual(botAction(setup));
  });

  it('easy and hard always return a legal move, deterministically', () => {
    for (const [seed, n, mode, plays] of cases) {
      const s = playingState(seed, n, mode, plays);
      for (const level of ['easy', 'hard'] as const) {
        const a = kingBotActionAt(s, level)!;
        const next = gameReducer(s, a);
        expect(next).not.toBe(s);
        expect(next).not.toBeNull();
        expect(kingBotActionAt(s, level)).toEqual(a);
      }
    }
  });

  it('easy sometimes deviates from normal; hard equals normal once the lookahead takes over', () => {
    let deviations = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = playingState(seed, 4, 'no_queens');
      if (JSON.stringify(kingBotActionAt(s, 'easy')) !== JSON.stringify(botAction(s))) deviations++;
    }
    expect(deviations).toBeGreaterThan(0);
    const late = playingState(5, 4, 'no_tricks', 24);
    expect(kingBeforeLookahead(late)).toBe(false);
    expect(kingBotActionAt(late, 'hard')).toEqual(botAction(late));
  });

  it('a sampled world keeps the own hand and played cards, reshuffles only hidden ones', () => {
    const s = playingState(11, 4, 'no_hearts', 6);
    const seat = s.players.findIndex((p) => p.id === (botAction(s) as { playerId: string }).playerId);
    const w = determinize(s, kingSearchSpec.redact(s, seat), makeRng(5));
    expect(w.players[seat].hand).toEqual(s.players[seat].hand);
    expect(w.currentRound.collectedCards).toEqual(s.currentRound.collectedCards);
    expect(w.currentTrick).toEqual(s.currentTrick);
    const key = (st: GameState) => st.players.flatMap((p) => p.hand).map((c) => c.suit + c.rank).sort().join();
    expect(key(w)).toBe(key(s));
    expect(w.players.map((p) => p.hand.length)).toEqual(s.players.map((p) => p.hand.length));
  });
});
