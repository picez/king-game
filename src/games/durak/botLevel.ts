// Durak bot difficulty (Stage 46.0) — plugs Durak into the shared src/games/botSearch.ts.
//
// Durak has no hand/round boundary before the game end, so a hard-bot rollout plays the
// REST OF THE GAME with the normal heuristic for everyone (it is fast: one game is ~100
// cheap reducer steps) and the evaluation is simply "am I the fool?". A step cap keeps a
// pathological rollout bounded; a cut-off position is scored by a hand-strength estimate.
//
// What the hard bot may know (its `redact` view) = the game's own redaction PLUS facts
// every player at the table has seen publicly:
//   • the beaten pile — every card in it was face-up on the table when it was beaten;
//   • the face-up trump card — at the bottom of the stock, or in the hand of whoever drew
//     it (the last card drawn, in front of everyone; in 6p it is the last card dealt);
//   • a trump-show card (Transfer §3a) that stays in the shower's hand this bout.
// Only opponents' other cards and the face-down stock are re-dealt in a sampled world.
import { actionForLevel, type BotLevel, type HardBudget, type SearchSpec } from '../botSearch';
import type { Card } from '../../models/types';
import { durakBotAction } from './ai';
import { durakReducer } from './engine';
import { durakRedactStateFor } from './redact';
import { sameCard } from './rules';
import type { DurakAction, DurakState } from './types';

/** The seat that acts now (thrower while attacking/taking, else the defender), or null. */
export function actingDurakSeat(s: DurakState): number | null {
  if (s.status === 'finished') return null;
  return s.status === 'attack' || s.status === 'taking' ? s.throwerIndex : s.defenderIndex;
}

/** The seat's view: the game's redaction plus the publicly-seen cards listed above. */
export function durakSearchRedact(state: DurakState, seat: number): DurakState {
  const r = durakRedactStateFor(state, seat);
  const reveal = (real: Card[], shown: Card[], public_: (c: Card) => boolean): Card[] =>
    real.map((c, i) => (public_(c) ? { ...c } : shown[i]));
  const isTrumpCard = (c: Card) => sameCard(c, state.trumpCard);
  const shownTrump = state.lastTrumpShow?.card;
  return {
    ...r,
    discardPile: state.discardPile.map((c) => ({ ...c })),
    drawPile: reveal(state.drawPile, r.drawPile, isTrumpCard),
    players: r.players.map((p, i) => (p.seatIndex === seat ? p : {
      ...p,
      hand: reveal(state.players[i].hand, p.hand, (c) => isTrumpCard(c)
        || (!!shownTrump && state.lastTrumpShow!.seat === i && sameCard(c, shownTrump))),
    })),
  };
}

const MAX_HAND = 6;

/**
 * A rough "how safe is this seat" for a cut-off rollout, in (-1, 1): fewer and stronger
 * cards than the others is good. Finished games score ±1 exactly (draw = 0).
 */
function strength(s: DurakState, seat: number): number {
  const hand = s.players[seat].hand;
  if (hand.length === 0 && s.drawPile.length === 0) return 1; // out — can never be the fool
  const power = (c: Card) => (c.suit === s.trumpSuit ? 9 + c.value - 6 : c.value - 6) / 17; // 0..1
  return -Math.max(0, hand.length - MAX_HAND) * 0.6 - hand.length * 0.25
    + hand.reduce((a, c) => a + power(c), 0) * 0.5;
}

export function evaluateDurak(s: DurakState, seat: number): number {
  if (s.status === 'finished') {
    if (s.isDraw) return 0;
    return s.foolId === s.players[seat].id ? -1 : 1;
  }
  const me = s.players[seat].id;
  if ((s.exitOrder ?? []).some((g) => g.includes(me))) return 1;
  const mine = strength(s, seat);
  const others = s.players.map((_, i) => i)
    .filter((i) => i !== seat && (s.players[i].hand.length > 0 || s.drawPile.length > 0));
  if (others.length === 0) return 0;
  const worstOther = Math.min(...others.map((i) => strength(s, i)));
  return Math.tanh(mine - worstOther) * 0.9; // the fool is the weakest seat
}

export const durakSearchSpec: SearchSpec<DurakState, DurakAction> = {
  reducer: (s, a) => durakReducer(s, a),
  redact: durakSearchRedact,
  normalAction: (s) => durakBotAction(s),
  alternatives: (s, seat) => {
    const hand = s.players[seat].hand;
    const out: DurakAction[] = [];
    if (s.status === 'attack' || s.status === 'taking') {
      for (const card of hand) out.push({ type: 'ATTACK_CARD', card });
      out.push({ type: 'PASS_ATTACK' });
    } else if (s.status === 'defense') {
      for (const pair of s.table) {
        if (pair.defense) continue;
        for (const card of hand) out.push({ type: 'DEFEND_CARD', attack: pair.attack, card });
      }
      for (const card of hand) out.push({ type: 'TRANSFER_ATTACK', card });
      for (const card of hand) if (card.suit === s.trumpSuit) out.push({ type: 'TRUMP_SHOW_TRANSFER', card });
      out.push({ type: 'TAKE_CARDS' });
    }
    return out;
  },
  isRolloutEnd: (s) => s.status === 'finished',
  evaluate: evaluateDurak,
};

/** Hard budget: whole-game rollouts are short, so a modest sample count fits ~150ms. */
export const DURAK_HARD_BUDGET: HardBudget = { samples: 24, maxMs: 120, maxRolloutSteps: 400 };

/** The acting seat's move at a difficulty level (normal = exactly `durakBotAction`). */
export function durakBotActionAt(state: DurakState, level: BotLevel): DurakAction | null {
  const normal = durakBotAction(state);
  const seat = actingDurakSeat(state);
  if (normal == null || seat == null) return normal;
  return actionForLevel(durakSearchSpec, state, seat, normal, level, DURAK_HARD_BUDGET);
}
