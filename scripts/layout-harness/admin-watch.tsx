// ---------------------------------------------------------------------------
// Admin "watch at the table" harness (Stage 53.3). Mounts the REAL admin `Watch`
// screen with `fetch` stubbed to a server-built room, so the table view can be
// checked in a browser without a login or a database.
//   game=king|durak|deberc|tarneeb|preferans|fifty-one|hearts|poker   players=2..6
// ---------------------------------------------------------------------------
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/App.css';
import '../../src/ui/components/appThemeStore';
import '../../src/admin/admin.css';
import { preloadInitialLang } from '../../src/i18n';
import { createRoom, addBot, startGame } from '../../src/net/serverCore';
import { getGameDefinition } from '../../src/games/registry';
import Watch from '../../src/admin/Watch';

const q = new URLSearchParams(location.search);
const gameType = q.get('game') ?? 'fifty-one';
const players = Number(q.get('players') ?? 3);
const room = createRoom({
  code: 'ADMW', gameType: gameType as never, playerCount: players as never, modeSelectionType: 'fixed',
  host: { clientId: 'h', reconnectToken: 'ht', name: 'Оля' }, now: 1,
});
for (let i = 1; i < players; i++) addBot(room, 'h', { clientId: `b${i}`, reconnectToken: `bt${i}` });
startGame(room, { seed: 5, now: 1 });
const def = getGameDefinition(gameType)!;
const acting = def.getActingPlayerId(room.gameState as never);
const view = {
  code: room.code, gameType, started: true, matchStartedAt: Date.now() - 95_000, updatedAt: Date.now(),
  seats: [...room.members.values()].map((m) => ({ seat: m.seatIndex!, name: m.name, type: m.type, connected: true, userId: null })),
  spectators: 0, actingSeat: acting ? Number(String(acting).split('-')[1]) : null,
  state: room.gameState, moves: [], seq: 0,
};
window.fetch = async () => new Response(JSON.stringify(view), { status: 200, headers: { 'content-type': 'application/json' } });

void preloadInitialLang().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode><div className="adm"><Watch code={room.code} /></div></StrictMode>,
  );
  (window as unknown as { __ready: boolean }).__ready = true;
});
