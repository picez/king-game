// Hearts: the bots play inside one `apply`, so the state jumps from your card straight
// to your next turn. This turns that jump into the steps in between (pure, display only):
// one frame per card, and the finished trick held long enough to see who played what.

import type { SCard } from './cards';
import type { HeartsState, TrickPlay } from './hearts';

export interface HeartsFrame { state: HeartsState; ms: number }

/** A card landing on the table, and a finished trick before it is taken. */
export const PLAY_MS = 550;
export const TRICK_MS = 2000;

const without = (hands: SCard[][], plays: readonly TrickPlay[]): SCard[][] =>
  hands.map((h, seat) => h.filter((c) => !plays.some((p) => p.seat === seat && p.card.id === c.id)));

/** The frames to show between two consecutive states; [] when there is nothing to play out. */
export function heartsFrames(prev: HeartsState, next: HeartsState): HeartsFrame[] {
  if (prev.seed !== next.seed || next.hand < prev.hand || next.hand > prev.hand + 1) return [];
  const frames: HeartsFrame[] = [];
  const took = next.lastTrick !== null && next.lastTrick !== prev.lastTrick ? next.lastTrick : null;

  if (took) {
    const plays = took.plays;
    if (!prev.trick.every((p, i) => plays[i]?.card.id === p.card.id)) return []; // not the next position
    for (let k = prev.trick.length + 1; k <= plays.length; k++) {
      const full = k === plays.length;
      frames.push({
        state: {
          ...prev, phase: 'play', trick: plays.slice(0, k), hands: without(prev.hands, plays.slice(0, k)),
          turn: full ? took.winner : plays[k].seat,
        },
        ms: full ? TRICK_MS : PLAY_MS,
      });
    }
  } else if (next.trickNo !== prev.trickNo || next.hand !== prev.hand) return [];

  // Cards of the trick now on the table (after a pass: the opening cards).
  const shown = took ? 0 : prev.trick.length;
  for (let k = shown + 1; k <= next.trick.length - 1; k++) {
    const left = next.trick.slice(k);
    frames.push({
      state: {
        ...next, trick: next.trick.slice(0, k), turn: next.trick[k].seat,
        hands: next.hands.map((h, seat) => [...h, ...left.filter((p) => p.seat === seat).map((p) => p.card)]),
      },
      ms: PLAY_MS,
    });
  }
  return frames;
}
