// Preferans bot difficulty (Stage 46.0) — plugs Preferans into the shared src/games/botSearch.ts.
//
// Root alternatives = card play, bid-or-pass, and the talon discard (see
// preferansAlternatives); declaring always stays the normal minimum contract.
//
// What the searching seat may know: its own hand + everything public, per the game's
// own `preferansRedactStateFor`. One addition: the DECLARER knows the two cards it
// discarded itself (the redaction hides them from everyone, the declarer included,
// because the UI never shows them again) — so for the declarer they stay fixed, and
// only the opponents' hands (+ the face-down talon in распасы) are re-dealt.
import { actionForLevel, type BotLevel, type HardBudget, type SearchSpec } from '../botSearch';
import { preferansBotAction } from './ai';
import { preferansReducer } from './engine';
import { preferansRedactStateFor } from './redact';
import { PREFERANS_SUITS, rankValue } from './deck';
import { bidRank, getActingPreferansSeat, MIN_LEVEL } from './rules';
import type { Card, PreferansAction, PreferansState } from './types';

/** The view the search may use for `seat` (the declarer also sees its own discards). */
export function preferansSearchView(state: PreferansState, seat: number): PreferansState {
  const view = preferansRedactStateFor(state, seat);
  return state.declarerSeat === seat ? { ...view, discards: state.discards } : view;
}

/** Pairs of `cards` (i < j) as DISCARD actions. */
function discardPairs(cards: Card[]): PreferansAction[] {
  const out: PreferansAction[] = [];
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) out.push({ type: 'DISCARD', cards: [cards[i], cards[j]] });
  }
  return out;
}

/**
 * Root alternatives to the normal move (the reducer drops the illegal ones):
 *  • play  → every card in hand;
 *  • pass  → instead bid the cheapest level (6 or 7) above the high bid in each suit;
 *  • bid   → pass instead;
 *  • discard → pairs of the six lowest cards (`wide`: ANY two of the 12 — easy's
 *    beginner blunder of burying a trump or an ace; too many for hard's budget).
 * Declaring stays the normal minimum contract.
 */
function preferansAlternatives(s: PreferansState, seat: number, normal: PreferansAction, wide: boolean): PreferansAction[] {
  const hand = s.handsBySeat[seat];
  switch (normal.type) {
    case 'PLAY_CARD':
      return hand.map((card) => ({ type: 'PLAY_CARD', card }) as PreferansAction);
    case 'PASS_BID': {
      const out: PreferansAction[] = [];
      for (const suit of PREFERANS_SUITS) {
        const level = [MIN_LEVEL, MIN_LEVEL + 1].find((l) => !s.highBid || bidRank({ level: l, suit }) > bidRank(s.highBid));
        if (level != null) out.push({ type: 'BID', level, suit });
      }
      return out;
    }
    case 'BID':
      return [{ type: 'PASS_BID' }];
    case 'DISCARD':
      return discardPairs(wide ? hand : hand.slice().sort((a, b) => rankValue(a) - rankValue(b)).slice(0, 6));
    default:
      return [];
  }
}

export const preferansSearchSpec: SearchSpec<PreferansState, PreferansAction> = {
  reducer: (s, a, ctx) => preferansReducer(s, a, ctx),
  redact: preferansSearchView,
  // Every phase a rollout meets before hand_complete (bidding, talon, playing) has an
  // acting seat, so the normal bot drives it all; an all-pass redeal just plays on
  // into the fresh deal. Public screens (hand_complete) end the rollout.
  normalAction: (s) => {
    const seat = getActingPreferansSeat(s);
    return seat == null ? null : preferansBotAction(s, seat);
  },
  alternatives: (s, seat, normal) => preferansAlternatives(s, seat, normal, false),
  isRolloutEnd: (s) => s.phase === 'hand_complete' || s.phase === 'game_finished',
  evaluate: (s, seat) => {
    const others = s.scores.filter((_, i) => i !== seat);
    return s.scores[seat] - Math.max(...others);
  },
};

/** At most 10 cards × 30 plays per rollout — cheap; the sample count sets the strength. */
export const PREFERANS_HARD_BUDGET: HardBudget = { samples: 32, maxMs: 120, maxRolloutSteps: 60 };

/** Easy's spec: the same game, but its random "mistakes" may be any discard pair. */
export const preferansEasySpec: SearchSpec<PreferansState, PreferansAction> = {
  ...preferansSearchSpec,
  alternatives: (s, seat, normal) => preferansAlternatives(s, seat, normal, true),
};

export function preferansBotActionAt(state: PreferansState, seat: number, level: BotLevel): PreferansAction {
  const normal = preferansBotAction(state, seat);
  if (level === 'easy') return actionForLevel(preferansEasySpec, state, seat, normal, level);
  return actionForLevel(preferansSearchSpec, state, seat, normal, level, PREFERANS_HARD_BUDGET);
}
