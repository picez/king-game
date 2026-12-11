// Admin "watch at the table" (Stage 53.3): the REAL game table a player sees, fed by the
// admin watch poll instead of a socket. Read-only by construction: taps, drags and keys are
// stopped before the table sees them (READ_ONLY_TABLE — its panels still scroll) and every
// callback is a no-op, so nothing can ever be sent to the room. The state is redacted for the chosen seat, so the admin
// sees exactly what that player sees; switching seats (or "follow the turn") shows the rest.
import { LangProvider } from '../i18n';
import { getGameDefinition } from '../games/registry';
import { roomLayoutClass } from '../ui/online/roomLayout';
import { MatchStartProvider } from '../ui/components/matchClock';
import { READ_ONLY_TABLE, tableScreen } from '../ui/online/tableScreen';
import type { AdminWatchRoom } from '../net/admin';

/** The state as `seat` sees it (the game's own redaction), or the raw state when unknown. */
export function stateForSeat(gameType: string, state: unknown, seat: number): unknown {
  const def = getGameDefinition(gameType);
  return def ? def.redactStateFor(state as never, seat) : state;
}

export default function WatchTable({ view, seat }: { view: AdminWatchRoom; seat: number }) {
  const disconnected = view.seats.filter((s) => s.type === 'human' && !s.connected).map((s) => s.seat);
  const screen = tableScreen(view.gameType, stateForSeat(view.gameType, view.state, seat), `player-${seat}`, disconnected);
  if (!screen) return <p className="adm-muted">Для цієї гри перегляд за столом недоступний — дивіться «Деталі».</p>;
  return (
    <LangProvider>
      <MatchStartProvider startedAt={view.matchStartedAt ?? undefined}>
        {/* Read-only: taps and keys never reach the table, but its panels still scroll. */}
        <div className={`${roomLayoutClass(view.gameType as Parameters<typeof roomLayoutClass>[0])} adm-tablewatch__stage`} {...READ_ONLY_TABLE}>
          <div className="game-stage">{screen}</div>
        </div>
      </MatchStartProvider>
    </LangProvider>
  );
}
