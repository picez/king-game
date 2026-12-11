// ---------------------------------------------------------------------------
// Round replay harness (Stage 57): bots play a deal through serverCore; every state
// seat 0 would have received becomes a frame; the REAL «📜» button opens the player.
//   game=king|durak|deberc|tarneeb|preferans|fifty-one|hearts   players=2..6   steps=n
// ---------------------------------------------------------------------------
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/App.css';
import '../../src/ui/components/appThemeStore';
import { LangProvider, preloadInitialLang } from '../../src/i18n';
import { createRoom, addBot, startGame, takeoverSeatWithAi, applyBotTurn, autoAdvance } from '../../src/net/serverCore';
import { getGameDefinition } from '../../src/games/registry';
import { EMPTY_FRAMES, pushFrame, type RoundFrames } from '../../src/ui/replay/roundFrames';
import RoundReplayButton from '../../src/ui/replay/RoundReplay';

const q = new URLSearchParams(location.search);
const gameType = q.get('game') ?? 'fifty-one';
const players = Number(q.get('players') ?? 3);
const steps = Number(q.get('steps') ?? 60);
const room = createRoom({
  code: 'RPLY', gameType: gameType as never, playerCount: players as never, modeSelectionType: 'fixed',
  host: { clientId: 'h', reconnectToken: 'ht', name: 'Оля' }, now: 1,
});
for (let i = 1; i < players; i++) addBot(room, 'h', { clientId: `b${i}`, reconnectToken: `bt${i}` });
startGame(room, { seed: 9, now: 1 });
takeoverSeatWithAi(room, 'h', { clientId: 'hb', reconnectToken: 'hbt' });
const def = getGameDefinition(gameType)!;
let frames: RoundFrames = pushFrame(EMPTY_FRAMES, gameType, def.redactStateFor(room.gameState as never, 0));
for (let i = 0; i < steps; i++) {
  if (!applyBotTurn(room).acted && !autoAdvance(room)) break;
  frames = pushFrame(frames, gameType, def.redactStateFor(room.gameState as never, 0));
}

void preloadInitialLang().then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      <div className="screen" style={{ padding: 16 }}>
        <p>frames: {frames.current?.frames.length ?? 0} (+ previous {frames.previous?.frames.length ?? 0})</p>
        <RoundReplayButton gameType={gameType} frames={() => frames} myPlayerId="player-0" />
      </div>
    </LangProvider>
  </StrictMode>,
));
