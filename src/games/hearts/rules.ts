// ---------------------------------------------------------------------------
// Hearts — rule helpers. The SINGLE source of play legality (the reducer, the
// bots and the UI all call `getValidPlayableCards`). Pure, never throws.
// See HEARTS_RULES.md.
// ---------------------------------------------------------------------------

import type { Card, Suit } from '../../models/types';
import { HEARTS_RANKS, HEARTS_SUITS, heartsRankValue } from './deck';
import type { HeartsAction, HeartsPassDir, HeartsPlay, HeartsState } from './types';

export const NUM_SEATS = 4;
export const HAND_TRICKS = 13;
export const PASS_COUNT = 3;
/** Total points in a hand: 13 hearts + Q♠ 13. Taking all of them = shooting the moon. */
export const MOON_POINTS = 26;
export const PASS_DIRS: readonly HeartsPassDir[] = ['left', 'right', 'across', 'none'];

/** Host-selectable match targets. */
export const HEARTS_TARGET_PRESETS = [50, 100] as const;
export const DEFAULT_HEARTS_TARGET = 100;

/** Anything but an allowed preset → the default 100. */
export function normalizeHeartsTargetScore(value: unknown): number {
  return (HEARTS_TARGET_PRESETS as readonly unknown[]).includes(value) ? value as number : DEFAULT_HEARTS_TARGET;
}

/** The pass direction of 1-based hand `handNumber`: left, right, across, none, repeat. */
export function passDirOfHand(handNumber: number): HeartsPassDir {
  const i = ((Math.floor(handNumber) - 1) % 4 + 4) % 4;
  return PASS_DIRS[i];
}

/** The seat that receives `seat`'s pass. Forward index = left (see types.ts). */
export function passTarget(seat: number, dir: HeartsPassDir): number {
  switch (dir) {
    case 'left': return (seat + 1) % NUM_SEATS;
    case 'right': return (seat + 3) % NUM_SEATS;
    case 'across': return (seat + 2) % NUM_SEATS;
    default: return seat;
  }
}

/** The next seat in play order (forward / clockwise on screen). */
export function nextSeat(seat: number): number {
  return (seat + 1) % NUM_SEATS;
}

export function isCard(v: unknown): v is Card {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  return (HEARTS_SUITS as unknown[]).includes(c.suit) && (HEARTS_RANKS as unknown[]).includes(c.rank);
}

export function cardEquals(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export const isQueenOfSpades = (c: Card): boolean => c.suit === 'spades' && c.rank === 'Q';
export const isTwoOfClubs = (c: Card): boolean => c.suit === 'clubs' && c.rank === '2';

/** Heart = 1, Q♠ = 13, everything else 0. */
export function cardPoints(c: Card): number {
  return c.suit === 'hearts' ? 1 : isQueenOfSpades(c) ? 13 : 0;
}

/** The points sitting in a set of plays. */
export function playsPoints(plays: HeartsPlay[]): number {
  return plays.reduce((n, p) => n + cardPoints(p.card), 0);
}

/**
 * Legal cards from `hand` given the trick so far.
 *  - first trick, leading: only the 2♣;
 *  - following: must follow the led suit if able;
 *  - first trick, void: no hearts / Q♠ unless nothing else;
 *  - leading later: no hearts until broken, unless only hearts are left.
 */
export function legalPlays(hand: Card[], plays: HeartsPlay[], firstTrick: boolean, heartsBroken: boolean): Card[] {
  if (plays.length === 0) {
    if (firstTrick) {
      const two = hand.filter(isTwoOfClubs);
      return two.length ? two : hand; // the 2♣ holder always leads; defensive fallback
    }
    if (heartsBroken) return hand;
    const nonHearts = hand.filter((c) => c.suit !== 'hearts');
    return nonHearts.length ? nonHearts : hand;
  }
  const led: Suit = plays[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  if (follow.length) return follow;
  if (firstTrick) {
    const clean = hand.filter((c) => cardPoints(c) === 0);
    if (clean.length) return clean;
  }
  return hand;
}

/** The legal cards `seat` may play right now (empty unless it is their turn to play). */
export function getValidPlayableCards(state: HeartsState, seat: number): Card[] {
  if (state.phase !== 'playing' || seat !== state.currentSeat || !state.currentTrick) return [];
  return legalPlays(state.handsBySeat[seat] ?? [], state.currentTrick.plays, state.tricksPlayed === 0, state.heartsBroken);
}

export function canPlayCard(state: HeartsState, seat: number, card: Card): boolean {
  return isCard(card) && getValidPlayableCards(state, seat).some((c) => cardEquals(c, card));
}

/** Whether `seat` may pass exactly these 3 distinct cards from its hand now. */
export function canPassCards(state: HeartsState, seat: number, cards: unknown): cards is Card[] {
  if (state.phase !== 'passing' || seat !== state.currentSeat) return false;
  if (state.passPicks[seat] != null) return false;
  if (!Array.isArray(cards) || cards.length !== PASS_COUNT || !cards.every(isCard)) return false;
  const hand = state.handsBySeat[seat] ?? [];
  for (let i = 0; i < cards.length; i++) {
    if (!hand.some((h) => cardEquals(h, cards[i]))) return false;
    for (let j = 0; j < i; j++) if (cardEquals(cards[i], cards[j])) return false;
  }
  return true;
}

/** Highest card of the led suit wins (no trump in Hearts). */
export function trickWinner(plays: HeartsPlay[]): number {
  const led = plays[0].card.suit;
  let best = plays[0];
  for (const p of plays) {
    if (p.card.suit === led && heartsRankValue(p.card) > heartsRankValue(best.card)) best = p;
  }
  return best.seat;
}

/** Seats sharing the lowest score (the winners once the match is over). */
export function lowestSeats(scores: number[]): number[] {
  const min = Math.min(...scores);
  return scores.map((s, i) => (s === min ? i : -1)).filter((i) => i >= 0);
}

/** The seat that must act now, or null on a public screen. */
export function getActingHeartsSeat(state: HeartsState): number | null {
  return state.phase === 'passing' || state.phase === 'playing' ? state.currentSeat : null;
}

export function getActingHeartsPlayerId(state: HeartsState): string | null {
  const seat = getActingHeartsSeat(state);
  return seat == null ? null : (state.players[seat]?.id ?? `player-${seat}`);
}

export function isHeartsFinished(state: HeartsState): boolean {
  return state.phase === 'game_finished';
}

/** Boundary check for UNTRUSTED client JSON: a well-formed PLAYER action (never a lifecycle one). */
export function isHeartsAction(v: unknown): v is HeartsAction {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const a = v as Record<string, unknown>;
  if (a.type === 'PLAY_CARD') return isCard(a.card);
  if (a.type === 'PASS_CARDS') return Array.isArray(a.cards) && a.cards.length === PASS_COUNT && a.cards.every(isCard);
  return false;
}
