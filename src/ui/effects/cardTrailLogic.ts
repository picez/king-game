// ---------------------------------------------------------------------------
// Card trails (Stage 46.1) — the pure "did the VIEWER just play a card?" rule.
//
// Every table game draws the viewer's own hand through the shared HandReorderTray,
// whose slots carry `data-card-id`. So the trail needs no per-game hook: the overlay
// (CardTrail.tsx) arms on a tap of an ENABLED hand card, remembers which hand ids
// were on screen, and fires when that tapped card leaves the hand shortly after —
// locally (reducer) or online (server echo). Opponents' cards are never in that tray,
// so only the viewer's own plays on their own screen can trigger it.
// ---------------------------------------------------------------------------
import type { EffectiveMotion } from '../components/motionPref';

export const TRAIL_IDS = ['sparkle', 'flame', 'stardust', 'lightning'] as const;
export type TrailId = (typeof TRAIL_IDS)[number];

export function isTrailId(v: unknown): v is TrailId {
  return typeof v === 'string' && (TRAIL_IDS as readonly string[]).includes(v);
}

/** How long after the last gesture a vanished card still counts as "just played"
 *  (covers the online round trip and 51's select → Discard-button flow). */
export const PLAY_WINDOW_MS = 2500;

/** A tap on one of the viewer's hand cards, waiting to see if the card leaves. */
export interface ArmedPlay {
  id: string;
  /** Centre of the card on screen (viewport px) — where the trail is drawn. */
  x: number;
  y: number;
  /** Time of the latest viewer gesture (the tap, or a later button press). */
  at: number;
  /** The hand ids on screen when the card was tapped. */
  handIds: readonly string[];
}

/**
 * True when the armed card was just played: it is gone from the hand within the
 * window AND it is the ONLY card that left (a 51 meld or a Preferans 2-card discard
 * removes several → no trail). If the whole hand left the screen (the table switched
 * to a trick/round screen right after the play) the tapped card counts as played.
 */
export function detectPlayedCard(armed: ArmedPlay | null, currentIds: readonly string[], now: number): boolean {
  if (!armed || now - armed.at > PLAY_WINDOW_MS) return false;
  const current = new Set(currentIds);
  if (current.has(armed.id)) return false;
  const before = new Set(armed.handIds);
  if (!before.has(armed.id)) return false;
  if (current.size === 0) return true;
  let removed = 0;
  for (const id of before) if (!current.has(id)) removed += 1;
  return removed === 1;
}

/** Which flavour to draw: null = nothing (no trail worn, unknown id, or motion off). */
export function trailMode(trail: string | null | undefined, motion: EffectiveMotion): 'full' | 'reduced' | null {
  if (!isTrailId(trail) || motion === 'off') return null;
  return motion === 'reduced' ? 'reduced' : 'full';
}
