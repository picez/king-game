// Tarneeb bot difficulty (Stage 46.0) — plugs Tarneeb into the shared src/games/botSearch.ts.
import { actionForLevel, type BotLevel, type HardBudget, type SearchSpec } from '../botSearch';
import { tarneebBotAction } from './ai';
import { tarneebReducer } from './engine';
import { tarneebRedactStateFor } from './redact';
import { getActingTarneebSeat, getValidPlayableCards, isSoloTarneeb, otherTeam, teamOfSeat } from './rules';
import type { TarneebAction, TarneebState } from './types';

export const tarneebSearchSpec: SearchSpec<TarneebState, TarneebAction> = {
  reducer: (s, a, ctx) => tarneebReducer(s, a, ctx),
  redact: tarneebRedactStateFor,
  normalAction: (s) => {
    const seat = getActingTarneebSeat(s);
    return seat == null ? null : tarneebBotAction(s, seat);
  },
  alternatives: (s, seat, normal) => normal.type === 'PLAY_CARD'
    ? getValidPlayableCards(s, seat).map((card) => ({ type: 'PLAY_CARD', card }) as TarneebAction)
    : [],
  isRolloutEnd: (s) => s.phase !== 'playing',
  evaluate: (s, seat) => {
    if (isSoloTarneeb(s) && s.scoresBySeat) {
      const mine = s.scoresBySeat[seat];
      const others = s.scoresBySeat.filter((_, i) => i !== seat);
      return mine - Math.max(...others);
    }
    const team = teamOfSeat(seat);
    return s.scoresByTeam[team] - s.scoresByTeam[otherTeam(team)];
  },
};

export function tarneebBotActionAt(state: TarneebState, seat: number, level: BotLevel, budget?: HardBudget): TarneebAction {
  return actionForLevel(tarneebSearchSpec, state, seat, tarneebBotAction(state, seat), level, budget);
}
