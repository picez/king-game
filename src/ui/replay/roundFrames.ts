// ---------------------------------------------------------------------------
// Round replay (Stage 57) — the pure recorder. The client keeps every state the
// server sent it, grouped by deal. Those states are ALREADY redacted for this
// viewer, so a replay can never show a card the player did not see at the time
// (an opponent's hand, a folded poker hand, a 51 draw pile).
// ---------------------------------------------------------------------------

/** One frame per state the viewer received; a deal ends when its key changes. */
export interface Deal { key: string; frames: unknown[] }
export interface RoundFrames { gameType: string | null; current: Deal | null; previous: Deal | null }

export const EMPTY_FRAMES: RoundFrames = { gameType: null, current: null, previous: null };
/** A safety cap: a very long Durak game is still far below it. */
export const MAX_FRAMES = 600;

/** What tells one deal from the next, per game. */
export function roundKeyOf(gameType: string, state: unknown): string {
  const s = (state ?? {}) as Record<string, unknown>;
  switch (gameType) {
    case 'king': return String(s.currentRoundIdx ?? '');
    case 'fifty-one': return String(s.roundNumber ?? '');
    // The dealer moves on when the next hand is dealt (the hand's score screen stays with it).
    case 'deberc': return `${s.dealerSeat ?? ''}`;
    case 'durak': return 'game'; // one Durak game is one deal
    default: return String(s.handNumber ?? ''); // tarneeb, preferans, hearts, poker
  }
}

export function pushFrame(f: RoundFrames, gameType: string, state: unknown): RoundFrames {
  if (state == null) return f;
  if (f.gameType !== gameType) f = { gameType, current: null, previous: null };
  const key = roundKeyOf(gameType, state);
  if (!f.current || f.current.key !== key) {
    return { gameType, previous: f.current && f.current.frames.length > 1 ? f.current : f.previous, current: { key, frames: [state] } };
  }
  const last = f.current.frames[f.current.frames.length - 1];
  if (last === state) return f;
  const frames = [...f.current.frames, state];
  if (frames.length > MAX_FRAMES) frames.splice(0, frames.length - MAX_FRAMES);
  return { ...f, current: { key, frames } };
}

/** Deals that can be watched, newest first (a deal of one frame has nothing to show). */
export function watchableDeals(f: RoundFrames): Deal[] {
  return [f.current, f.previous].filter((d): d is Deal => !!d && d.frames.length > 1);
}
