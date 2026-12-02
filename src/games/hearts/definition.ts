// ---------------------------------------------------------------------------
// Hearts GameDefinition — registers the pure core as the 8th table game. Plays
// online through the shared serverCore seam (reducer / redaction / bot / start
// action) like Tarneeb. Mirrors tarneeb/definition.ts.
// ---------------------------------------------------------------------------

import type { RoomSnapshot } from '../../net/messages';
import { GAME_CATALOG } from '../catalog';
import { playerCountRange, type GameDefinition } from '../definition';
import type { BotLevel } from '../botSearch';
import { heartsReducer } from './engine';
import { heartsBotActionAt } from './botLevel';
import { heartsRedactStateFor } from './redact';
import { getActingHeartsPlayerId, isHeartsFinished, normalizeHeartsTargetScore } from './rules';
import type { HeartsAction, HeartsState } from './types';

const entry = GAME_CATALOG.hearts;

/** START_GAME from a room snapshot: 4 seats in seat order + the host's match target. */
function buildHeartsStartAction(room: RoomSnapshot): HeartsAction {
  const players = room.members
    .filter((m) => m.role === 'player')
    .slice()
    .sort((a, b) => (a.seatIndex ?? 0) - (b.seatIndex ?? 0));
  return {
    type: 'START_GAME',
    playerNames: players.map((m) => m.name),
    playerTypes: players.map((m) => (m.type === 'ai' ? 'ai' : 'human')),
    options: { targetScore: normalizeHeartsTargetScore(room.heartsTargetScore) },
  };
}

function heartsDefinitionBotAction(state: HeartsState, level: BotLevel = 'normal'): HeartsAction | null {
  return heartsBotActionAt(state, level);
}

export const heartsGameDefinition: GameDefinition<HeartsState, HeartsAction> = {
  id: 'hearts',
  catalog: entry,
  rulesDoc: entry.rulesDoc,
  supportedPlayerCounts: playerCountRange(entry.minPlayers, entry.maxPlayers), // [4]
  reducer: heartsReducer,
  getActingPlayerId: getActingHeartsPlayerId,
  buildStartAction: buildHeartsStartAction,
  botAction: heartsDefinitionBotAction,
  redactStateFor: heartsRedactStateFor,
  isFinished: isHeartsFinished,
  recordsStats: true, // online Hearts records score-only stats under game_type='hearts'
};
