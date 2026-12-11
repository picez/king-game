// A game's REAL table, read-only (Stage 53.3, shared since Stage 57): every callback is a
// no-op, so nothing can be sent to a room. Used by the admin "watch at the table" and by
// the players' round replay. Callers wrap it in an `inert` subtree.
import type { ReactNode } from 'react';
import { GameContext } from '../../hooks/useGame';
import { getActingPlayerId } from '../../core/gameEngine';
import type { GameState } from '../../models/types';
import GameRouter from '../GameRouter';
import OnlineWaitingScreen from './OnlineWaitingScreen';
import DurakOnlineGame from '../durak/DurakOnlineGame';
import DebercOnlineGame from '../deberc/DebercOnlineGame';
import TarneebOnlineGame from '../tarneeb/TarneebOnlineGame';
import PreferansOnlineGame from '../preferans/PreferansOnlineGame';
import FiftyOneOnlineGame from '../fiftyOne/FiftyOneOnlineGame';
import HeartsOnlineGame from '../hearts/HeartsOnlineGame';
import { PokerOnlineGame } from '../poker';
import type { DurakState } from '../../games/durak/types';
import type { DebercState } from '../../games/deberc/types';
import type { TarneebState } from '../../games/tarneeb/types';
import type { PreferansState } from '../../games/preferans/types';
import type { FiftyOneState } from '../../games/fiftyOne/types';
import type { HeartsState } from '../../games/hearts/types';
import type { PokerState } from '../../games/poker/types';

const noop = () => {};
const KING_PUBLIC = new Set(['trick_complete', 'round_scoring', 'game_finished']);

export function tableScreen(gameType: string, state: unknown, myPlayerId: string, disconnectedSeats: number[] = []): ReactNode {
  const common = { myPlayerId, dispatch: noop, onExit: noop, rematch: null, disconnectedSeats };
  switch (gameType) {
    case 'durak': return <DurakOnlineGame state={state as DurakState} {...common} />;
    case 'deberc': return <DebercOnlineGame state={state as DebercState} {...common} />;
    case 'tarneeb': return <TarneebOnlineGame state={state as TarneebState} {...common} />;
    case 'preferans': return <PreferansOnlineGame state={state as PreferansState} {...common} />;
    case 'fifty-one': return <FiftyOneOnlineGame state={state as FiftyOneState} {...common} />;
    case 'hearts': return <HeartsOnlineGame state={state as HeartsState} {...common} />;
    case 'poker': return <PokerOnlineGame state={state as PokerState} myPlayerId={common.myPlayerId} dispatch={noop} onExit={noop} rematch={null} />;
    case 'king': {
      const ks = state as GameState;
      const show = KING_PUBLIC.has(ks.status) || getActingPlayerId(ks) === common.myPlayerId;
      return (
        <GameContext.Provider value={{ state: ks, dispatch: noop, online: true, onExit: noop, myPlayerId: common.myPlayerId, disconnectedSeats }}>
          {show ? <GameRouter /> : <OnlineWaitingScreen myPlayerId={common.myPlayerId} />}
        </GameContext.Provider>
      );
    }
    default: return null;
  }
}


/**
 * Props for the wrapper of a read-only table. Taps, drags and keys are stopped in the
 * capture phase before any card or button sees them, but nothing calls preventDefault,
 * so the panels inside (51 melds, score sheets) still scroll. (`inert` was used at
 * first and froze those scrolls.) Every callback is a no-op anyway, so even an event
 * that slipped through could send nothing.
 */
const stop = (e: { stopPropagation(): void }) => { e.stopPropagation(); };
export const READ_ONLY_TABLE = {
  onClickCapture: (e: { stopPropagation(): void; preventDefault(): void }) => { e.stopPropagation(); e.preventDefault(); },
  onPointerDownCapture: stop,
  onPointerUpCapture: stop,
  onMouseDownCapture: stop,
  onTouchStartCapture: stop,
  onTouchEndCapture: stop,
  onDragStartCapture: (e: { stopPropagation(): void; preventDefault(): void }) => { e.stopPropagation(); e.preventDefault(); },
  onKeyDownCapture: stop,
  'aria-readonly': true,
} as const;
