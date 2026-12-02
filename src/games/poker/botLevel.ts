// ---------------------------------------------------------------------------
// Poker bot difficulty (Stage 46.0) — plugs Hold'em into src/games/botSearch.ts.
//
//   normal → exactly `pokerBotAction` (unchanged).
//   easy   → a "beginner" built from the normal move, NOT random noise: calls too often
//            instead of folding (calling station) and slow-plays strong hands (checks /
//            calls instead of betting). It never invents an all-in, so the game stays sane.
//   hard   → determinized Monte-Carlo, but poker-aware:
//            • hidden cards (opponents' hole cards, deck, burns) come from the game's own
//              redaction, so it never peeks;
//            • sampled worlds are WEIGHTED by the public action log — an opponent who
//              bet/raised is assumed to hold something (uniform hands would make hard
//              hero-call every raise);
//            • every candidate (fold / check / call / bet-raise sizes) is rolled out to the
//              end of the hand with the normal bot and scored by the seat's final stack;
//            • an aggressive move the normal bot did not choose needs real showdown
//              equity — MC against normal-bot opponents would otherwise discover that they
//              fold to any big bet and turn hard into a bluffing maniac.
// Deterministic: all randomness is seeded from the state.
// ---------------------------------------------------------------------------

import type { Rank, Suit } from '../../models/types';
import {
  actionForLevel, determinize, legalAlternatives, mulberry32, stateSeed,
  type BotLevel, type HardBudget, type SearchSpec,
} from '../botSearch';
import { pokerBotAction } from './ai';
import { pokerReducer } from './engine';
import { bestHand, compareHands, rankValue } from './handEval';
import { pokerRedactStateFor } from './redact';
import { getActingPokerSeat, legalActions } from './rules';
import type { PokerAction, PokerCard, PokerState, PokerStreet } from './types';

const potOf = (s: PokerState): number => s.contributedBySeat.reduce((a, b) => a + b, 0);
const clampTo = (min: number, max: number, v: number): number => Math.max(min, Math.min(max, Math.round(v)));

/** Root candidates: fold / check / call / a few bet-raise sizes / all-in (reducer validates). */
function pokerAlternatives(s: PokerState, seat: number): PokerAction[] {
  const la = legalActions(s, seat);
  const out: PokerAction[] = [];
  if (la.canCheck) out.push({ type: 'CHECK' });
  if (la.canCall) out.push({ type: 'CALL' });
  if (la.canFold && !la.canCheck) out.push({ type: 'FOLD' });
  const pot = potOf(s);
  if (la.canBet) {
    for (const size of [0, 0.5, 1]) {
      out.push({ type: 'BET', amount: clampTo(la.minBet, la.maxTo, size === 0 ? la.minBet : la.minBet - (s.bigBlindCurrent || 0) + pot * size) });
    }
  }
  if (la.canRaise) {
    const toCall = s.currentBet - s.committedBySeat[seat];
    for (const size of [0, 0.5, 1]) {
      const target = size === 0 ? la.minRaiseTo : s.currentBet + (pot + toCall) * size;
      out.push({ type: 'RAISE', amount: clampTo(la.minRaiseTo, la.maxTo, target) });
    }
  }
  if (la.canAllIn) out.push({ type: 'ALL_IN' });
  return out;
}

export const pokerSearchSpec: SearchSpec<PokerState, PokerAction> = {
  reducer: (s, a, ctx) => pokerReducer(s, a, ctx),
  redact: (s, seat) => pokerRedactStateFor(s, seat),
  normalAction: (s) => {
    const seat = getActingPokerSeat(s);
    return seat == null ? null : pokerBotAction(s, seat);
  },
  alternatives: (s, seat) => pokerAlternatives(s, seat),
  // The hand is over once nobody is betting (hand_complete / rebuy_window / game_finished).
  isRolloutEnd: (s) => s.phase !== 'betting',
  // Every candidate starts from the same root, so the final stack ranks them exactly
  // like "chips won this hand" does.
  evaluate: (s, seat) => s.stacksBySeat[seat] ?? 0,
};

// ── easy ─────────────────────────────────────────────────────────────────────

const isAggressive = (a: PokerAction): boolean => a.type === 'BET' || a.type === 'RAISE' || a.type === 'ALL_IN';

/**
 * A beginner: a calling station that also slow-plays — never a random shove.
 * (Arena-tuned: a "random min-bet stab" leak was tried and dropped — against the
 * normal bot it was break-even, so it only added noise.)
 */
export function pokerEasyAction(s: PokerState, seat: number, normal: PokerAction): PokerAction {
  if (s.phase !== 'betting') return normal;
  const la = legalActions(s, seat);
  const r = mulberry32(stateSeed(s, 'poker-easy'))();
  const stack = s.stacksBySeat[seat];
  if (normal.type === 'FOLD' && la.canCall) {
    // "Maybe it's good" — calls instead of folding, unless the call is a big part of the stack.
    return la.callAmount <= stack * 0.35 && r < 0.85 ? { type: 'CALL' } : normal;
  }
  if (isAggressive(normal) && normal.type !== 'ALL_IN' && r < 0.5) {
    // Misses value: just checks / flat-calls a strong hand.
    return la.canCheck ? { type: 'CHECK' } : la.canCall ? { type: 'CALL' } : normal;
  }
  return normal;
}

// ── hard ─────────────────────────────────────────────────────────────────────

export const POKER_HARD_BUDGET: HardBudget = { samples: 48, maxMs: 150, maxRolloutSteps: 120 };

/** Mirrors ai.ts preflopStrength (kept local: ai.ts is not changed). */
function preflopStrength(hole: PokerCard[]): number {
  const [a, b] = hole;
  const ra = rankValue(a.rank as Rank);
  const rb = rankValue(b.rank as Rank);
  const hi = Math.max(ra, rb);
  const lo = Math.min(ra, rb);
  if (ra === rb) return Math.min(1, 0.5 + ra / 28);
  let s = (hi + lo) / 40;
  if (a.suit === b.suit) s += 0.1;
  if (hi - lo === 1) s += 0.08; else if (hi - lo === 2) s += 0.04;
  if (hi === 14) s += 0.06;
  return Math.min(0.72, s);
}

const CATEGORY: Record<string, number> = {
  royal_flush: 0.99, straight_flush: 0.99, four_of_a_kind: 0.99, full_house: 0.95, flush: 0.9,
  straight: 0.85, three_of_a_kind: 0.8, two_pair: 0.68, one_pair: 0.45, high_card: 0.18,
};

function drawBonus(cards: PokerCard[]): number {
  const suits = new Map<Suit, number>();
  for (const c of cards) if (c.suit) suits.set(c.suit, (suits.get(c.suit) ?? 0) + 1);
  let bonus = 0;
  if ([...suits.values()].some((v) => v === 4)) bonus += 0.2;
  const ranks = Array.from(new Set(cards.map((c) => rankValue(c.rank as Rank)))).sort((x, y) => x - y);
  for (let i = 0; i + 3 < ranks.length; i++) if (ranks[i + 3] - ranks[i] === 3) { bonus += 0.15; break; }
  return bonus;
}

/** Heuristic strength of `hole` on the first `boardLen` board cards (as ai.ts sees it). */
function strengthOn(hole: PokerCard[], board: PokerCard[], boardLen: number): number {
  if (boardLen === 0) return preflopStrength(hole);
  const cards = [...hole, ...board.slice(0, boardLen)];
  const made = CATEGORY[bestHand(cards).category] ?? 0.18;
  return Math.min(1, made + (made < 0.6 ? drawBonus(cards) : 0));
}

const BOARD_LEN: Record<PokerStreet, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };

/** What the public log says each live opponent did (strongest action per street). */
function opponentSignals(s: PokerState, seat: number): { seat: number; street: PokerStreet; kind: 'aggr' | 'call' }[] {
  const out: { seat: number; street: PokerStreet; kind: 'aggr' | 'call' }[] = [];
  for (const e of s.actionLog ?? []) {
    if (e.seat === seat || s.foldedBySeat[e.seat]) continue;
    if (e.kind === 'bet' || e.kind === 'raise' || e.kind === 'allin') out.push({ seat: e.seat, street: e.street, kind: 'aggr' });
    else if (e.kind === 'call' && e.street !== 'preflop') out.push({ seat: e.seat, street: e.street, kind: 'call' });
  }
  return out;
}

/** How plausible this world's opponent hands are, given their public actions. */
function worldWeight(world: PokerState, signals: ReturnType<typeof opponentSignals>): number {
  let w = 1;
  for (const sig of signals) {
    const hole = world.holeCardsBySeat[sig.seat];
    if (!hole || hole.length < 2) continue;
    const st = strengthOn(hole, world.board, BOARD_LEN[sig.street]);
    if (sig.kind === 'aggr') w *= st >= (sig.street === 'preflop' ? 0.55 : 0.6) ? 1 : st >= 0.4 ? 0.35 : 0.1;
    else w *= st >= 0.38 ? 1 : 0.4;
  }
  return w;
}

/** Showdown share of `seat` in this world (board completed from the hidden deck). */
function worldEquity(world: PokerState, seat: number): number {
  const need = 5 - world.board.length;
  const board = [...world.board, ...world.deck.slice(0, need)];
  if (board.length < 5) return 0.5;
  const mine = bestHand([...world.holeCardsBySeat[seat], ...board]);
  let ties = 1;
  for (let o = 0; o < world.playerCount; o++) {
    if (o === seat || world.foldedBySeat[o] || world.eliminatedBySeat[o]) continue;
    const hole = world.holeCardsBySeat[o];
    if (!hole || hole.length < 2) continue;
    const c = compareHands(mine, bestHand([...hole, ...board]));
    if (c < 0) return 0;
    if (c === 0) ties++;
  }
  return 1 / ties;
}

function rollout(start: PokerState, maxSteps: number): PokerState {
  let s = start;
  for (let i = 0; i < maxSteps && s.phase === 'betting'; i++) {
    const a = pokerSearchSpec.normalAction(s);
    if (!a) break;
    const next = pokerReducer(s, a);
    if (!next || next === s) break;
    s = next;
  }
  return s;
}

const liveOpponents = (s: PokerState, seat: number): number =>
  s.players.filter((_, o) => o !== seat && !s.foldedBySeat[o] && !s.eliminatedBySeat[o]).length;

/** Chips this action puts in beyond what the normal move would. */
function committedTarget(s: PokerState, seat: number, a: PokerAction): number {
  const la = legalActions(s, seat);
  switch (a.type) {
    case 'BET': case 'RAISE': return Math.min(a.amount, la.maxTo);
    case 'ALL_IN': return la.maxTo;
    case 'CALL': return s.currentBet;
    default: return s.committedBySeat[seat];
  }
}

export function pokerHardAction(
  s: PokerState, seat: number, normal: PokerAction,
  budget: HardBudget = POKER_HARD_BUDGET, now: () => number = Date.now,
): PokerAction {
  if (s.phase !== 'betting') return normal;
  const options = legalAlternatives(pokerSearchSpec, s, seat, normal);
  if (options.length < 2) return normal;
  const rng = mulberry32(stateSeed(s, 'poker-hard'));
  const redacted = pokerSearchSpec.redact(s, seat);
  const signals = opponentSignals(s, seat);
  const totals = options.map(() => 0);
  let weightSum = 0;
  let equitySum = 0;
  const deadline = now() + budget.maxMs;
  for (let n = 0; n < budget.samples; n++) {
    if (n > 0 && now() > deadline) break;
    const world = determinize(s, redacted, rng);
    const w = worldWeight(world, signals);
    weightSum += w;
    equitySum += w * worldEquity(world, seat);
    options.forEach((a, i) => {
      const next = pokerReducer(world, a);
      if (!next || next === world) { totals[i] -= 1e12; return; }
      totals[i] += w * pokerSearchSpec.evaluate(rollout(next, budget.maxRolloutSteps), seat);
    });
  }
  if (weightSum <= 0) return normal;
  const equity = equitySum / weightSum;
  const k = Math.max(1, liveOpponents(s, seat));
  const valueBar = Math.min(0.75, 1.1 / (k + 1));   // HU 0.55, 3-way 0.37, 4-way 0.28
  const shoveBar = Math.min(0.8, 1.5 / (k + 1));    // HU 0.75, 3-way 0.5
  const stack = s.stacksBySeat[seat];
  const pot = potOf(s);
  const normalTo = committedTarget(s, seat, normal);
  const bb = s.bigBlindCurrent || s.options.bigBlind;

  const allowed = (a: PokerAction): boolean => {
    if (a === normal) return true;
    // Escalating beyond what the normal bot would put in needs real showdown equity —
    // otherwise MC "learns" that normal-bot opponents fold to any big bet (pure bluffing).
    if (isAggressive(a) && committedTarget(s, seat, a) > normalTo) {
      // No speculative 100-BB shoves: pre-flop only when already pot-committed (short stack),
      // post-flop a deep shove needs strong equity.
      if (a.type === 'ALL_IN' && stack > pot) return s.board.length > 0 && equity >= shoveBar;
      return equity >= valueBar;
    }
    return true;
  };

  const mean = (i: number) => totals[i] / weightSum;
  let best = 0; // the normal move
  // A switch must beat the normal move by a noise margin (a fifth of a big blind).
  for (let i = 1; i < options.length; i++) {
    if (!allowed(options[i])) continue;
    if (mean(i) > mean(best) + (best === 0 ? bb * 0.2 : 1e-9)) best = i;
  }
  return options[best];
}

/** The poker bot at a difficulty level. `normal` is exactly the old bot. */
export function pokerBotActionAt(
  state: PokerState, seat: number, level: BotLevel, budget?: HardBudget,
): PokerAction {
  const normal = pokerBotAction(state, seat);
  if (level === 'easy') return pokerEasyAction(state, seat, normal);
  if (level === 'hard') return pokerHardAction(state, seat, normal, budget);
  return actionForLevel(pokerSearchSpec, state, seat, normal, 'normal');
}
