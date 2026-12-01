import { describe, expect, it } from 'vitest';
import { hearts, type HeartsState } from './hearts';
import { heartsFrames, TRICK_MS } from './heartsPlayback';

describe('heartsFrames', () => {
  it('through whole games: one card at a time, every finished trick is held', () => {
    for (const seed of [1, 7, 42]) {
      let s = hearts.deal(seed);
      for (let guard = 0; guard < 600 && s.phase !== 'over'; guard++) {
        const next = hearts.apply(s, hearts.hint(s)!) as HeartsState;
        const frames = heartsFrames(s, next);
        const held = frames.filter((f) => f.ms === TRICK_MS);
        if (next.lastTrick !== s.lastTrick) {
          expect(held).toHaveLength(1);
          expect(held[0].state.trick).toEqual(next.lastTrick!.plays); // all four cards visible
          expect(held[0].state.hand).toBe(s.hand); // not the next deal yet
        } else expect(held).toHaveLength(0);
        // Each step shows exactly one card more, or a fresh trick.
        let n = s.trick.length;
        for (const f of [...frames, { state: next, ms: 0 }]) {
          const len = f.state.trick.length;
          if (n === 4) expect(len).toBeLessThanOrEqual(1);
          else if (s.phase === 'play' || len > 0) expect(len - n).toBeLessThanOrEqual(1);
          n = len;
        }
        // A card is never in a hand and on the table at once.
        for (const f of frames) for (const p of f.state.trick) expect(f.state.hands[p.seat].some((c) => c.id === p.card.id)).toBe(false);
        s = next;
      }
      expect(s.phase).toBe('over');
    }
  });

  it('a new deal or an unrelated state plays nothing', () => {
    const a = hearts.deal(1);
    expect(heartsFrames(a, hearts.deal(2))).toEqual([]);
    expect(heartsFrames(a, a)).toEqual([]);
  });
});
