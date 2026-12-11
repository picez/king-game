// Admin "watch at the table" (Stage 53.3): the REAL game table a player sees, fed by the
// admin watch poll instead of a socket. Read-only by construction: the table subtree is
// `inert` (no click, drag or focus reaches it) and every callback is a no-op, so nothing
// can ever be sent to the room. The state is redacted for the chosen seat, so the admin
// sees exactly what that player sees; switching seats (or "follow the turn") shows the rest.
import type { ReactNode } from 'react';
import { LangProvider } from '../i18n';
import { GameContext } from '../hooks/useGame';
import { getGameDefinition } from '../games/registry';
import { getActingPlayerId } from '../core/gameEngine';
import type { GameState } from '../models/types';
import GameRouter from '../ui/GameRouter';
import OnlineWaitingScreen from '../ui/online/OnlineWaitingScreen';
import { roomLayoutClass } from '../ui/online/roomLayout';
import { MatchStartProvider } from '../ui/components/matchClock';
import DurakOnlineGame from '../ui/durak/DurakOnlineGame';
import DebercOnlineGame from '../ui/deberc/DebercOnlineGame';
import TarneebOnlineGame from '../ui/tarneeb/TarneebOnlineGame';
import PreferansOnlineGame from '../ui/preferans/PreferansOnlineGame';
import FiftyOneOnlineGame from '../ui/fiftyOne/FiftyOneOnlineGame';
import HeartsOnlineGame from '../ui/hearts/HeartsOnlineGame';
import { PokerOnlineGame } from '../ui/poker';
import type { DurakState } from '../games/durak/types';
import type { DebercState } from '../games/deberc/types';
import type { TarneebState } from '../games/tarneeb/types';
import type { PreferansState } from '../games/preferans/types';
import type { FiftyOneState } from '../games/fiftyOne/types';
import type { HeartsState } from '../games/hearts/types';
import type { PokerState } from '../games/poker/types';
import type { AdminWatchRoom } from '../net/admin';

const noop = () => {};
const KING_PUBLIC = new Set(['trick_complete', 'round_scoring', 'game_finished']);

/** The state as `seat` sees it (the game's own redaction), or the raw state when unknown. */
export function stateForSeat(gameType: string, state: unknown, seat: number): unknown {
  const def = getGameDefinition(gameType);
  return def ? def.redactStateFor(state as never, seat) : state;
}

function screenFor(gameType: string, state: unknown, seat: number, disconnectedSeats: number[]): ReactNode {
  const common = { myPlayerId: `player-${seat}`, dispatch: noop, onExit: noop, rematch: null, disconnectedSeats };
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

export default function WatchTable({ view, seat }: { view: AdminWatchRoom; seat: number }) {
  const disconnected = view.seats.filter((s) => s.type === 'human' && !s.connected).map((s) => s.seat);
  const screen = screenFor(view.gameType, stateForSeat(view.gameType, view.state, seat), seat, disconnected);
  if (!screen) return <p className="adm-muted">Для цієї гри перегляд за столом недоступний — дивіться «Деталі».</p>;
  return (
    <LangProvider>
      <MatchStartProvider startedAt={view.matchStartedAt ?? undefined}>
        {/* `inert`: the admin can look, never act — no event reaches the table. */}
        <div className={`${roomLayoutClass(view.gameType as Parameters<typeof roomLayoutClass>[0])} adm-tablewatch__stage`} {...{ inert: '' }}>
          <div className="game-stage">{screen}</div>
        </div>
      </MatchStartProvider>
    </LangProvider>
  );
}
