import { useCallback, useEffect, useState } from 'react';
import { heartsReducer } from '../../games/hearts/engine';
import { heartsBotActionAt } from '../../games/hearts/botLevel';
import { getActingHeartsSeat } from '../../games/hearts/rules';
import { loadBotLevel } from '../../games/botLevelPref';
import { localBotNames } from '../../games/botIdentities';
import type { PlayerType } from '../../models/types';
import type { HeartsAction, HeartsState } from '../../games/hearts/types';
import HeartsSetup from './HeartsSetup';
import HeartsGameScreen, { useHeartsTrickReview } from './HeartsGameScreen';
import HeartsFinished from './HeartsFinished';

const BOT_DELAY_MS = 800;
/** The local human always occupies seat 0; seats 1–3 are bots. */
const HUMAN_SEAT = 0;

/**
 * Local-only Hearts: one human (seat 0) + three bots at the device's bot level. Owns
 * the pure state via `heartsReducer`, drives the bots (passing and play) after a short
 * pause, and freezes each resolved trick ~2 s so it is readable (the shared
 * TRICK_REVIEW_MS). The human taps "Next hand" on the between-hands summary.
 */
export default function HeartsLocalGame({ onExit }: { onExit: () => void }) {
  const [state, setState] = useState<HeartsState | null>(null);
  // Bot difficulty (Stage 46.0), read once from the device preference chosen in the menu.
  const [botLevel] = useState(loadBotLevel);
  const apply = useCallback((action: HeartsAction) => setState((s) => heartsReducer(s, action)), []);
  const reviewTrick = useHeartsTrickReview(state);

  // Bot auto-play: while the acting seat is a bot (and no trick is on review), act after
  // a short pause. Stops when the human must act, at hand_complete, or at the finish.
  useEffect(() => {
    if (!state || reviewTrick) return;
    const seat = getActingHeartsSeat(state);
    if (seat == null || state.players[seat]?.type !== 'ai') return;
    const action = heartsBotActionAt(state, botLevel);
    if (!action) return;
    const timer = setTimeout(() => apply(action), BOT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state, reviewTrick, apply, botLevel]);

  function start(targetScore: number) {
    const playerNames = ['You', ...localBotNames('hearts', 3, ['You'])];
    const playerTypes: PlayerType[] = ['human', 'ai', 'ai', 'ai'];
    apply({ type: 'START_GAME', playerNames, playerTypes, options: { targetScore } });
  }

  if (!state) return <HeartsSetup onStart={start} onExit={onExit} />;
  // The last trick stays readable for its review beat before the result screen.
  if (state.phase === 'game_finished' && !reviewTrick) {
    return <HeartsFinished state={state} humanSeat={HUMAN_SEAT} onPlayAgain={() => setState(null)} onExit={onExit} />;
  }
  return <HeartsGameScreen state={state} humanSeat={HUMAN_SEAT} apply={apply} onExit={onExit} reviewTrick={reviewTrick} />;
}
