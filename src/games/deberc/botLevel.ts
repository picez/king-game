// Deberc bot difficulty (Stage 46.0) — plugs Deberc into the shared src/games/botSearch.ts.
//
// The card play and the trump bid are searched (declaring / exchange stay the normal bot's).
//
// Determinization notes (why the spec's `redact` is NOT the plain debercRedactStateFor):
//  • `dealtHands` (the 9-card snapshot per seat) duplicates cards that are now in hands,
//    tricks and wonCards. Pooled with the hands it would deal already-played cards back
//    into hands. It is not read by the play/scoring of a hand (only declaring + the bella
//    display), so the search state blanks other seats' snapshots (`searchState`) and the
//    spec's redact treats `dealtHands` as seen → never reshuffled.
//  • Unrevealed declared melds carry copies of hand cards; the plain redaction strips them,
//    which would pool those copies too. Same treatment: blanked for others, treated as seen.
//  • The face-up `tableTrumpCard` is a public COPY of a real card that lives in the 3p stock
//    (its top) or the 4p dealer's hand. Hidden there, it could be dealt to another seat and
//    exist twice in a world. The spec pins it (shown where it lies) — public knowledge.
//  • Cards of a REVEALED meld still in their owner's hand are public too → pinned.
import { actionForLevel, type BotLevel, type SearchSpec } from '../botSearch';
import type { Card } from '../../models/types';
import { debercBotAction } from './ai';
import { debercReducer } from './engine';
import { debercRedactStateFor } from './redact';
import { legalPlays } from './rules';
import { DEBERC_SUITS } from './deck';
import type { DebercAction, DebercState } from './types';

/** Score swing assigned to a деберц jackpot seen in a rollout (it wins the match outright). */
const JACKPOT_VALUE = 1000;

const sameCard = (a: Card, b: Card) => a.suit === b.suit && a.rank === b.rank;

/** Cards everyone knows `seat` still holds (revealed melds, the 4p face-up trump). */
function publicCardsOf(s: DebercState, seat: number): Card[] {
  const out: Card[] = [];
  for (const m of s.declaredMelds) if (m.revealed && m.seatIndex === seat) out.push(...m.cards);
  out.push(s.tableTrumpCard);
  return out;
}

/** Search view for `seat`: other seats' card snapshots that are pure duplicates are blanked. */
export function searchState(s: DebercState, seat: number): DebercState {
  const handOver = s.phase === 'hand_scoring' || s.phase === 'finished';
  if (handOver) return s;
  return {
    ...s,
    dealtHands: s.dealtHands.map((h, i) => (i === seat ? h : [])),
    declaredMelds: s.declaredMelds.map((m) => (m.revealed || m.seatIndex === seat ? m : { ...m, cards: [] })),
  };
}

function searchRedact(s: DebercState, seat: number): DebercState {
  const r = debercRedactStateFor(s, seat);
  return {
    ...r,
    dealtHands: s.dealtHands,
    declaredMelds: s.declaredMelds,
    players: r.players.map((p, i) => {
      if (i === seat) return p;
      const pub = publicCardsOf(s, i);
      return { ...p, hand: s.players[i].hand.map((c, k) => (pub.some((x) => sameCard(x, c)) ? c : p.hand[k])) };
    }),
    stock: s.stock.map((c, k) => (sameCard(c, s.tableTrumpCard) ? c : r.stock[k])),
    prykup: s.prykup.map((pk, i) => pk.map((c, k) => (sameCard(c, s.tableTrumpCard) ? c : r.prykup[i][k]))),
  };
}

function isHonorTrump(s: DebercState, c: Card) {
  return c.suit === s.trumpSuit && (c.rank === 'K' || c.rank === 'Q');
}

export const debercSearchSpec: SearchSpec<DebercState, DebercAction> = {
  reducer: (s, a, ctx) => debercReducer(s, a, ctx),
  redact: searchRedact,
  normalAction: (s) => debercBotAction(s),
  alternatives: (s, seat, normal) => {
    if (normal.type === 'BID' && s.phase === 'bidding' && s.bidderSeat === seat) {
      // Pass, or take trump: round 1 only the face-up suit, round 2 any other suit.
      const suits = s.bidRound === 1 ? [s.tableTrumpCard.suit] : DEBERC_SUITS.filter((x) => x !== s.tableTrumpCard.suit);
      return [{ type: 'BID', suit: null }, ...suits.map((suit) => ({ type: 'BID', suit }) as DebercAction)];
    }
    if (normal.type !== 'PLAY_CARD' || s.phase !== 'playing' || s.turnSeat !== seat) return [];
    const hand = s.players[seat].hand;
    const legal = legalPlays(hand, s.currentTrick ? s.currentTrick.ledSuit : null, s.trumpSuit);
    const canBela = s.bellaEligible.includes(seat) && s.bellaDeclaredBy == null;
    const out: DebercAction[] = [];
    for (const card of legal) {
      // Declaring бела costs nothing but is once per hand — offer both and let the search pick.
      if (canBela && isHonorTrump(s, card)) out.push({ type: 'PLAY_CARD', card, declareBela: true });
      out.push({ type: 'PLAY_CARD', card });
    }
    return out;
  },
  // Stop at the end of the hand. matchScore / ХВ / бейт are applied by NEXT_HAND, so
  // `evaluate` applies it itself (the re-deal it also does is irrelevant to the score).
  isRolloutEnd: (s) => s.phase === 'hand_scoring' || s.phase === 'finished',
  evaluate: (end, seat) => {
    const team = end.teamOf[seat];
    // A деберц jackpot (declared while the rollout passed a declaring phase) ends the match.
    if (end.phase === 'finished' && end.jackpot) return end.winnerTeam === team ? JACKPOT_VALUE : -JACKPOT_VALUE;
    const s = end.phase === 'hand_scoring' ? debercReducer(end, { type: 'NEXT_HAND' }, { rng: () => 0.5 })! : end;
    let best = -Infinity;
    for (let t = 0; t < s.teamCount; t++) if (t !== team) best = Math.max(best, s.matchScore[t]);
    return s.matchScore[team] - best;
  },
};

/** The acting seat's move at `level`; normal is exactly `debercBotAction(state)`. */
export function debercBotActionAt(state: DebercState, level: BotLevel): DebercAction | null {
  const normal = debercBotAction(state);
  if (normal == null || level === 'normal') return normal;
  if (normal.type !== 'PLAY_CARD' && normal.type !== 'BID') return normal;
  const seat = normal.type === 'BID' ? state.bidderSeat : state.turnSeat;
  return actionForLevel(debercSearchSpec, searchState(state, seat), seat, normal, level);
}
