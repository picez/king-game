// Hearts bot difficulty — plugs Hearts into the shared src/games/botSearch.ts.
//
// Hard never peeks: it samples worlds from `heartsRedactStateFor(state, seat)`. The
// display-only `received` lists duplicate cards that already sit in hands, so they are
// dropped (all null) before the search — otherwise a hidden received card would be
// re-dealt as a second copy. Passing is not searched (normal pass at every level).
import { actionForLevel, type BotLevel, type HardBudget, type SearchSpec } from '../botSearch';
import { heartsBotAction } from './ai';
import { heartsReducer } from './engine';
import { heartsRedactStateFor } from './redact';
import { getActingHeartsSeat, getValidPlayableCards } from './rules';
import type { HeartsAction, HeartsState } from './types';

export const heartsSearchSpec: SearchSpec<HeartsState, HeartsAction> = {
  reducer: (s, a, ctx) => heartsReducer(s, a, ctx),
  redact: heartsRedactStateFor,
  normalAction: (s) => {
    const seat = getActingHeartsSeat(s);
    return seat == null ? null : heartsBotAction(s, seat);
  },
  alternatives: (s, seat, normal) => normal.type === 'PLAY_CARD'
    ? getValidPlayableCards(s, seat).map((card) => ({ type: 'PLAY_CARD', card }) as HeartsAction)
    : [],
  isRolloutEnd: (s) => s.phase !== 'playing',
  // Lower is better in Hearts: the others' average minus my own score.
  evaluate: (s, seat) => {
    const others = s.scoresBySeat.filter((_, i) => i !== seat);
    return others.reduce((n, v) => n + v, 0) / others.length - s.scoresBySeat[seat];
  },
};

/** The search view: identical except the display-only `received` copies are dropped. */
function searchView(state: HeartsState): HeartsState {
  return state.received.some((r) => r != null) ? { ...state, received: [null, null, null, null] } : state;
}

export function heartsBotActionAt(state: HeartsState, level: BotLevel = 'normal', budget?: HardBudget): HeartsAction | null {
  const seat = getActingHeartsSeat(state);
  if (seat == null) return null;
  const normal = heartsBotAction(state, seat);
  if (!normal || level === 'normal') return normal;
  return actionForLevel(heartsSearchSpec, searchView(state), seat, normal, level, budget);
}
