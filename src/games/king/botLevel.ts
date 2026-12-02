// ---------------------------------------------------------------------------
// King bot difficulty (Stage 46.0) — plugs King into the shared src/games/botSearch.ts.
//
//   easy   → the normal bot, but 40% of card plays are a random LEGAL card;
//            setup choices (mode / trump / kitty) stay the normal ones.
//   normal → exactly `botAction(state)` (net/botAction.ts), unchanged.
//   hard   → see KING_HARD below.
//
// King's normal bot is unusual: it already reads EVERY hand (the server legally sees
// them) and solves the endgame exactly with a max-n search (core/lookahead.ts), and
// it plays the trump / kitty setup out with perfect-information rollouts
// (core/setupSearch.ts). A non-peeking determinized Monte-Carlo bot (the shared
// `hardAction` with the King redaction) is measured WEAKER than that — see
// scripts/arena/king.mjs. So King's hard bot is the normal bot plus an extra
// search wherever the normal one is still a one-ply greedy heuristic: the opening /
// early middle game (largest hand above the lookahead's midgame gate) and any
// position where the lookahead's node budget aborts. There every legal card is
// tried on the real position and the round is played out to its end with the
// greedy policy for every seat (the same perfect-information footing as the normal
// bot; it peeks no more than normal already does). Wherever the lookahead answers,
// hard plays exactly the normal move.
// ---------------------------------------------------------------------------

import {
  actionForLevel, hardAction, type BotLevel, type HardBudget, type SearchSpec,
} from '../botSearch';
import { gameReducer, getCurrentPlayer, type GameAction } from '../../core/gameEngine';
import { aiChooseCard } from '../../core/ai';
import { analyzeLookahead } from '../../core/lookahead';
import { getValidCards } from '../../core/rules';
import { botAction } from '../../net/botAction';
import { redactStateFor } from '../../net/messages';
import { seatToPlayerId } from '../../net/online';
import type { GameState } from '../../models/types';

/** Largest hand above which core/lookahead.ts falls back to greedy (MIDGAME_GATE_*). */
const LOOKAHEAD_GATE_4P = 8;
const LOOKAHEAD_GATE_3P = 10;

/** One greedy step for whoever acts; also drives the public trick screen. */
function greedyAction(s: GameState): GameAction | null {
  if (s.status === 'trick_complete') return { type: 'NEXT_TRICK' };
  if (s.status === 'playing') {
    const p = getCurrentPlayer(s);
    return { type: 'PLAY_CARD', playerId: p.id, card: aiChooseCard(s) };
  }
  return null;
}

/** Totals are cumulative; the root's totals are the same for every candidate, so
 *  the comparison is this round's result for `seat` vs the others' average. */
function evaluate(s: GameState, seat: number): number {
  const totals = s.players.map((p) => s.scores[p.id]?.total ?? 0);
  const mine = totals[seat];
  const others = totals.filter((_, i) => i !== seat);
  return mine - others.reduce((a, b) => a + b, 0) / Math.max(1, others.length);
}

const isRoundEnd = (s: GameState): boolean =>
  s.status !== 'playing' && s.status !== 'trick_complete';

function cardAlternatives(s: GameState, seat: number, normal: GameAction): GameAction[] {
  if (normal.type !== 'PLAY_CARD' || s.status !== 'playing') return [];
  const p = s.players[seat];
  const ledSuit = s.currentTrick?.ledSuit ?? null;
  return getValidCards(p.hand, ledSuit, s.currentRound.mode.id, s.trumpSuit)
    .map((card) => ({ type: 'PLAY_CARD', playerId: p.id, card }) as GameAction);
}

/**
 * The online-client view of `seat` (the same redaction the server sends), except that
 * everyone's collected cards are kept: they are public anyway (every completed trick
 * stays in `currentRound.tricks`), and keeping them stops the sampler from dealing
 * already-played cards back into hands.
 */
export function kingRedactForSeat(s: GameState, seat: number): GameState {
  const r = redactStateFor(s, seatToPlayerId(seat))!;
  return { ...r, currentRound: { ...r.currentRound, collectedCards: s.currentRound.collectedCards } };
}

/** Non-peeking determinized spec (kept for the arena comparison and the tests). */
export const kingSearchSpec: SearchSpec<GameState, GameAction> = {
  reducer: (s, a, ctx) => gameReducer(s, a, ctx),
  redact: kingRedactForSeat,
  normalAction: greedyAction,
  alternatives: cardAlternatives,
  isRolloutEnd: isRoundEnd,
  evaluate,
};

/** Hard's spec: the same, on the real position (the normal bot's information). */
export const kingPerfectInfoSpec: SearchSpec<GameState, GameAction> = {
  ...kingSearchSpec,
  redact: (s) => s, // nothing hidden → the single "sample" is the real deal
};

/** One sample is enough: the rollout is deterministic on the real deal. */
export const KING_HARD_BUDGET: HardBudget = { samples: 1, maxMs: 150, maxRolloutSteps: 200 };

/** True while core/lookahead.ts would still play greedy (hand sizes are public). */
export function kingBeforeLookahead(s: GameState): boolean {
  const gate = s.players.length >= 4 ? LOOKAHEAD_GATE_4P : LOOKAHEAD_GATE_3P;
  return s.players.reduce((m, p) => Math.max(m, p.hand.length), 0) > gate;
}

export function kingBotActionAt(state: GameState, level: BotLevel): GameAction | null {
  if (level === 'hard' && state.status === 'playing') return kingHardCard(state, getCurrentPlayer(state).seatIndex);
  const normal = botAction(state);
  if (normal == null || level === 'normal') return normal;
  if (normal.type !== 'PLAY_CARD') return normal; // setup steps: same for every level
  const seat = getCurrentPlayer(state).seatIndex;
  return actionForLevel(kingSearchSpec, state, seat, normal, 'easy');
}

/**
 * Hard card play. Where the endgame/midgame lookahead produces an answer, that IS
 * normal's move (botAction plays `analyzeLookahead(...).best`); where it does not
 * (hands above its gate, or its node budget aborted) normal plays the one-ply greedy
 * card — hard instead tries every legal card and plays the round out.
 */
function kingHardCard(state: GameState, seat: number): GameAction {
  const p = state.players[seat];
  const analysis = kingBeforeLookahead(state) ? null : analyzeLookahead(state);
  if (analysis) return { type: 'PLAY_CARD', playerId: p.id, card: analysis.best };
  const greedy: GameAction = { type: 'PLAY_CARD', playerId: p.id, card: aiChooseCard(state) };
  return hardAction(kingPerfectInfoSpec, state, seat, greedy, KING_HARD_BUDGET);
}
