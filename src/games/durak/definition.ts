// ---------------------------------------------------------------------------
// Durak GameDefinition (Stage 9.2).
//
// Registers Durak's pure core (Stage 9.1) as a GameDefinition. Durak is released
// (`available`): playable local + server-authoritative online, recording its own
// per-`game_type` stats. No King code or runtime behaviour changes.
// ---------------------------------------------------------------------------

import type { RoomSnapshot } from '../../net/messages';
import { GAME_CATALOG } from '../catalog';
import { playerCountRange, type GameDefinition } from '../definition';
import { durakReducer, getActingDurakPlayerId, isDurakFinished } from './engine';
import { durakBotActionAt } from './botLevel';
import { durakRedactStateFor } from './redact';
import type { DurakAction, DurakState } from './types';

const entry = GAME_CATALOG.durak;

/** START_DURAK from a room snapshot. Uses the room's chosen variant (Stage 9.6). */
function buildDurakStartAction(room: RoomSnapshot): DurakAction {
  const players = room.members
    .filter((m) => m.role === 'player')
    .slice()
    .sort((a, b) => (a.seatIndex ?? 0) - (b.seatIndex ?? 0));
  return {
    type: 'START_DURAK',
    playerNames: players.map((m) => m.name),
    playerTypes: players.map((m) => (m.type === 'ai' ? 'ai' : 'human')),
    variant: room.variant === 'transfer' ? 'transfer' : 'simple',
  };
}

export const durakGameDefinition: GameDefinition<DurakState, DurakAction> = {
  id: 'durak',
  catalog: entry,
  rulesDoc: entry.rulesDoc,
  supportedPlayerCounts: playerCountRange(entry.minPlayers, entry.maxPlayers), // [2..6]
  reducer: durakReducer,
  getActingPlayerId: getActingDurakPlayerId,
  buildStartAction: buildDurakStartAction,
  botAction: (state, level = 'normal') => durakBotActionAt(state, level),
  redactStateFor: durakRedactStateFor,
  isFinished: isDurakFinished,
  recordsStats: true, // DURAK-1: outcome-only stats (fool/draw) per game_type='durak'
};
