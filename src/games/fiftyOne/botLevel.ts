// Syrian 51 bot difficulty (Stage 46.0) — plugs 51 into the shared src/games/botSearch.ts.
//
// Root alternatives are only the cheap, meaningful choices of the SAME kind as the
// normal move, so an easy "mistake" stays plausible (never a skipped opening):
//   • draw step → draw from the stock vs take the discard top (opened seats only);
//   • discard   → which card to throw (one per distinct rank+suit, jokers only if the
//                 normal bot is already throwing one).
// Opening / laying / lay-off decisions stay the normal bot's.
//
// Hard: the normal bot's discard throws its highest-value card that is not already in a
// complete meld — so before opening it happily breaks pairs and near-runs (K♥ K♠, 8♣ 9♣)
// that would have opened it. Hard starts from a discard that keeps those "partial melds"
// (and, before opening, weighs card value less), then lets a Monte-Carlo search over the
// few best-looking discards + the normal one (and draw vs take-discard) pick. Searching all
// ~14 discards is too noisy in the time budget; a short, well-chosen list is not.
import { easyAction, hardAction, type BotLevel, type HardBudget, type SearchSpec } from '../botSearch';
import { fiftyOneBotAction } from './ai';
import { fiftyOneReducer } from './engine';
import { rankValue } from './melds';
import { fiftyOneRedactStateFor } from './redact';
import { getActingFiftyOneSeat, handPenalty, nextActiveSeat } from './rules';
import type { Rank } from '../../models/types';
import type { FiftyOneAction, FiftyOneCard, FiftyOneState } from './types';

const runPos = (c: FiftyOneCard): number => {
  switch (c.rank) {
    case 'A': return 14;
    case 'K': return 13;
    case 'Q': return 12;
    case 'J': return 11;
    default: return Number(c.rank);
  }
};

/** How much a card helps the rest of the hand toward a meld: same-rank partners of other
 *  suits, same-suit neighbours (gap 1 counts full, gap 2 half; Ace also low), jokers. */
function partialMeldWeight(card: FiftyOneCard, hand: FiftyOneCard[]): number {
  let w = 0;
  for (const o of hand) {
    if (o.id === card.id) continue;
    if (o.joker) { w += 0.5; continue; }
    if (o.rank === card.rank && o.suit !== card.suit) w += 1;
    if (o.suit === card.suit) {
      const d = Math.abs(runPos(o) - runPos(card));
      const dLow = Math.abs((runPos(o) % 13) - (runPos(card) % 13)); // A next to 2
      const gap = Math.min(d, dLow);
      if (gap === 1) w += 1;
      else if (gap === 2) w += 0.5;
    }
  }
  return w;
}

/** Discard preference (higher = throw first): card value (discounted before opening, when
 *  high cards still help reach 51) minus how much it holds partial melds together. */
function discardScore(card: FiftyOneCard, hand: FiftyOneCard[], opened: boolean): number {
  return rankValue(card.rank as Rank) * (opened ? 1 : 0.4) - 8 * partialMeldWeight(card, hand);
}

/** Non-joker hand cards, best discard first (distinct rank+suit only). */
function rankedDiscards(hand: FiftyOneCard[], opened: boolean): FiftyOneCard[] {
  const seen = new Set<string>();
  const cards = hand.filter((c) => {
    if (c.joker) return false;
    const key = `${c.suit}-${c.rank}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return cards
    .map((c) => ({ c, score: discardScore(c, hand, opened) }))
    .sort((x, y) => y.score - x.score)
    .map((x) => x.c);
}

/** Penalty a seat would carry if the round were scored now (round over → already in the score). */
function projectedPenalty(s: FiftyOneState, seat: number): number {
  if (s.phase !== 'playing') return s.scoresBySeat[seat];
  return s.scoresBySeat[seat] + handPenalty(s.handsBySeat[seat], s.openedBySeat[seat]);
}

function discardAlternatives(hand: FiftyOneCard[], normal: FiftyOneCard): FiftyOneAction[] {
  const seen = new Set<string>();
  const out: FiftyOneAction[] = [];
  for (const card of hand) {
    if (card.joker && !normal.joker) continue;
    const key = card.joker ? 'joker' : `${card.suit}-${card.rank}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type: 'DISCARD', card });
  }
  return out;
}

/**
 * The search's reducer. The three moves that make up most of a rollout (draw, take the
 * discard, a non-final discard) are applied with structural sharing instead of the engine's
 * full JSON clone — several times faster, and the only reason hard fits its time budget.
 * Same results as `fiftyOneReducer` (a test checks it move by move); everything else, and
 * every edge (empty stock → reshuffle, the round-winning discard), goes to the engine.
 */
export function fiftyOneSearchReducer(s: FiftyOneState, a: FiftyOneAction, ctx?: { rng?: () => number }): FiftyOneState | null {
  if (s.phase === 'playing') {
    const seat = s.currentSeat;
    const withHand = (hand: FiftyOneCard[]) => s.handsBySeat.map((h, i) => (i === seat ? hand : h));
    if (a.type === 'DRAW_FROM_DECK' && s.turnStep === 'draw' && s.drawPile.length > 0) {
      const card = s.drawPile[s.drawPile.length - 1];
      return { ...s, drawPile: s.drawPile.slice(0, -1), handsBySeat: withHand([...s.handsBySeat[seat], card]), turnStep: 'meld_discard' };
    }
    if (a.type === 'TAKE_DISCARD' && s.turnStep === 'draw' && s.openedBySeat[seat] && s.discardPile.length > 0) {
      const card = s.discardPile[s.discardPile.length - 1];
      return { ...s, discardPile: s.discardPile.slice(0, -1), handsBySeat: withHand([...s.handsBySeat[seat], card]), turnStep: 'meld_discard' };
    }
    if (a.type === 'DISCARD' && s.turnStep === 'meld_discard' && s.handsBySeat[seat].length > 1) {
      const hand = s.handsBySeat[seat];
      const found = hand.find((c) => c.id === a.card.id);
      if (!found) return s;
      return {
        ...s,
        handsBySeat: withHand(hand.filter((c) => c.id !== found.id)),
        discardPile: [...s.discardPile, found],
        currentSeat: nextActiveSeat(s, seat),
        turnHasPassed: true,
        turnStep: 'draw',
      };
    }
  }
  return fiftyOneReducer(s, a, ctx);
}

export const fiftyOneSearchSpec: SearchSpec<FiftyOneState, FiftyOneAction> = {
  reducer: fiftyOneSearchReducer,
  redact: (s, seat) => fiftyOneRedactStateFor(s, seat),
  normalAction: (s) => {
    const seat = getActingFiftyOneSeat(s);
    return seat == null ? null : fiftyOneBotAction(s, seat);
  },
  alternatives: (s, seat, normal) => {
    if (normal.type === 'DISCARD') return discardAlternatives(s.handsBySeat[seat], normal.card);
    if (normal.type === 'DRAW_FROM_DECK' && s.openedBySeat[seat] && s.discardPile.length > 0) return [{ type: 'TAKE_DISCARD' }];
    if (normal.type === 'TAKE_DISCARD') return [{ type: 'DRAW_FROM_DECK' }];
    return [];
  },
  isRolloutEnd: (s) => s.phase !== 'playing',
  // Lower penalty is better: own projected penalty against the average of the other
  // active seats (the round winner scores 0, unopened losers 100, else the hand count).
  evaluate: (s, seat) => {
    const others: number[] = [];
    for (let i = 0; i < s.playerCount; i++) {
      if (i !== seat && !s.eliminatedSeats[i]) others.push(projectedPenalty(s, i));
    }
    const avg = others.length ? others.reduce((a, b) => a + b, 0) / others.length : 0;
    return avg - projectedPenalty(s, seat);
  },
};

/** How many top-ranked discards hard searches besides the normal bot's own. */
const HARD_DISCARD_CANDIDATES = 3;

/** Hard searches a short list: the best partial-meld-keeping discards + the normal one. */
export const fiftyOneHardSearchSpec: SearchSpec<FiftyOneState, FiftyOneAction> = {
  ...fiftyOneSearchSpec,
  alternatives: (s, seat, first) => {
    if (first.type !== 'DISCARD') return fiftyOneSearchSpec.alternatives(s, seat, first);
    const out: FiftyOneAction[] = rankedDiscards(s.handsBySeat[seat], s.openedBySeat[seat])
      .slice(0, HARD_DISCARD_CANDIDATES)
      .map((card) => ({ type: 'DISCARD', card }));
    out.push(fiftyOneBotAction(s, seat));
    return out;
  },
};

/** The hard bot's starting move (kept on ties): the normal move, except a discard that
 *  keeps partial melds together. */
function hardBaseline(state: FiftyOneState, seat: number, normal: FiftyOneAction): FiftyOneAction {
  if (normal.type !== 'DISCARD' || normal.card.joker) return normal;
  const best = rankedDiscards(state.handsBySeat[seat], state.openedBySeat[seat])[0];
  return best ? { type: 'DISCARD', card: best } : normal;
}

/** A 51 rollout runs to the end of the round (≈40–170 moves); a few rounds can stall in a
 *  draw/discard loop, so the step cap is what bounds those. */
export const FIFTY_ONE_HARD_BUDGET: HardBudget = { samples: 12, maxMs: 150, maxRolloutSteps: 200 };

export function fiftyOneBotActionAt(
  state: FiftyOneState, seat: number, level: BotLevel, budget: HardBudget = FIFTY_ONE_HARD_BUDGET,
): FiftyOneAction {
  const normal = fiftyOneBotAction(state, seat);
  if (level === 'easy') return easyAction(fiftyOneSearchSpec, state, seat, normal);
  if (level === 'hard') return hardAction(fiftyOneHardSearchSpec, state, seat, hardBaseline(state, seat, normal), budget);
  return normal;
}
