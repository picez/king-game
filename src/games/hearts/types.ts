// ---------------------------------------------------------------------------
// Hearts («Черві») — pure core types for the 8th MULTIPLAYER table game.
// Completely separate from the single-player solitaire Hearts
// (src/solitaire/hearts.ts), which stays untouched. See HEARTS_RULES.md.
//
// Seats run FORWARD by index (0→1→2→3), exactly like King: the next seat to act
// is `(seat + 1) % 4`, which the shared forward screen mapping draws as the
// player on your LEFT — so play reads clockwise and "pass left" = `seat + 1`.
// ---------------------------------------------------------------------------

import type { Card, PlayerType } from '../../models/types';
import type { Rng } from '../../core/rng';

export type { Card } from '../../models/types';

/**
 * Phases of a Hearts match:
 *  - 'passing'       → each seat in turn privately picks 3 cards to pass;
 *  - 'playing'       → the 13 tricks are being played;
 *  - 'hand_complete' → the hand is scored; the server advances (START_NEXT_HAND);
 *  - 'game_finished' → someone reached the target; lowest total wins.
 */
export type HeartsPhase = 'passing' | 'playing' | 'hand_complete' | 'game_finished';

/** Pass direction cycle per hand: left, right, across, then no pass. */
export type HeartsPassDir = 'left' | 'right' | 'across' | 'none';

export interface HeartsPlayer {
  id: string;            // 'player-<seat>' (matches the other games' seat ids)
  name: string;
  seatIndex: number;
  type: PlayerType;
}

export interface HeartsPlay {
  seat: number;
  card: Card;
}

export interface HeartsTrick {
  leadSeat: number;
  plays: HeartsPlay[];
  /** Set once the 4th card resolves the trick. */
  winnerSeat: number | null;
}

export interface HeartsOptions {
  /** Match ends at the end of a hand once a seat has at least this many points (50 / 100). */
  targetScore: number;
}

/** Public, card-free summary of one scored hand. */
export interface HeartsHandResult {
  handNumber: number;
  passDir: HeartsPassDir;
  /** Raw points each seat took this hand (hearts + Q♠), length 4. */
  takenBySeat: number[];
  /** Tricks each seat won this hand, length 4. */
  tricksBySeat: number[];
  /** Score change actually applied (moon applied), length 4. */
  deltaBySeat: number[];
  /** The seat that shot the moon this hand, or null. */
  moonSeat: number | null;
  /** The seat that took the Q♠ this hand. */
  queenSeat: number | null;
}

/**
 * Match-cumulative per-seat telemetry (public counters only, no cards) — the
 * stats layer reads it at the finish. Every array is length 4, indexed by seat.
 */
export interface HeartsTelemetry {
  handsPlayedBySeat: number[];
  moonsShotBySeat: number[];
  /** Hands in which the seat took the Q♠. */
  qsTakenBySeat: number[];
  /** Clean hands: took no points while nobody shot the moon. */
  zeroHandsBySeat: number[];
  tricksTakenBySeat: number[];
  /** Raw points taken (before the moon is applied). */
  pointsTakenBySeat: number[];
}

export interface HeartsState {
  gameType: 'hearts';
  phase: HeartsPhase;
  players: HeartsPlayer[];         // exactly 4
  /** Rotates forward (to the left) each hand. */
  dealerSeat: number;
  /** Whose turn it is (pass or play). Meaningless on public screens. */
  currentSeat: number;
  /** Each seat's private hand (redacted online). */
  handsBySeat: Card[][];
  /** 1-based hand counter. */
  handNumber: number;
  /** This hand's pass direction. */
  passDir: HeartsPassDir;
  /**
   * The 3 cards each seat has CHOSEN to pass this hand (already out of its hand),
   * or null while it has not chosen. Private: redaction hides every other seat's
   * picks. Cleared once all four have chosen and the cards change hands.
   */
  passPicks: (Card[] | null)[];
  /** The 3 cards each seat RECEIVED in this hand's pass (display only), or null. Private per seat. */
  received: (Card[] | null)[];
  /** Whether a heart has been played this hand. */
  heartsBroken: boolean;
  /** The trick being played (null outside 'playing'). */
  currentTrick: HeartsTrick | null;
  /** Tricks resolved this hand (0..13). */
  tricksPlayed: number;
  /** Display-only snapshot of the last resolved trick (kept visible by the UI ~2s). */
  lastTrick: HeartsTrick | null;
  /** Raw points taken this hand per seat. */
  takenBySeat: number[];
  /** Tricks won this hand per seat. */
  tricksBySeat: number[];
  /** Who took the Q♠ this hand (public — tricks are face up), or null. */
  queenSeat: number | null;
  /** Cumulative match score per seat (lower is better). */
  scoresBySeat: number[];
  targetScore: number;
  options: HeartsOptions;
  lastHand: HeartsHandResult | null;
  /** Score-only history of every scored hand, oldest first. */
  handHistory: HeartsHandResult[];
  /** Seats sharing the lowest total once finished (ties share 1st), else []. */
  winnerSeats: number[];
  telemetry: HeartsTelemetry;
}

export type HeartsAction =
  | {
      type: 'START_GAME';
      playerNames: string[];               // exactly 4
      playerTypes?: PlayerType[];
      options?: Partial<HeartsOptions>;
      /** Optional explicit first dealer (tests); random via rng otherwise. */
      dealerSeat?: number;
    }
  /** The acting seat privately picks the 3 cards it passes. */
  | { type: 'PASS_CARDS'; cards: Card[] }
  /** Play one legal card into the current trick. */
  | { type: 'PLAY_CARD'; card: Card }
  /** Server lifecycle: advance from hand_complete to the next deal. */
  | { type: 'START_NEXT_HAND' };

export interface HeartsContext {
  rng?: Rng;
}
