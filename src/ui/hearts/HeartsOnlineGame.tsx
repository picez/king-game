import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import type { RematchUi } from '../online/RematchControls';
import type { HeartsAction, HeartsState } from '../../games/hearts/types';
import HeartsGameScreen, { useHeartsTrickReview } from './HeartsGameScreen';
import HeartsFinished from './HeartsFinished';

interface Props {
  /** The server's redacted Hearts state (own hand + own picks only). */
  state: HeartsState;
  myPlayerId: string | null;
  /** Sends a HeartsAction over the network (ACTION_REQUEST). */
  dispatch: (a: HeartsAction) => void;
  onExit: () => void;
  rematch?: RematchUi | null;
  /** Seats whose human is offline (offline badges / "AI may play" hints). */
  disconnectedSeats?: number[];
  /** The room-social node (control row + turn timer), rendered in flow by the screen. */
  socialSlot?: ReactNode;
}

/**
 * Online Hearts adapter. Same contract as TarneebOnlineGame: every action goes over the
 * network; the server drives bots, the sequential pass and the between-hands advance, so
 * this component holds no reducer/state of its own. The 2 s trick review is client-side
 * and display-only, so every client stays in sync.
 */
export default function HeartsOnlineGame({ state, myPlayerId, dispatch, onExit, rematch, disconnectedSeats, socialSlot }: Props) {
  const { t } = useI18n();
  const me = myPlayerId ? state.players.find((p) => p.id === myPlayerId) : null;
  const reviewTrick = useHeartsTrickReview(state);

  if (!me) {
    return (
      <div className="screen center-screen">
        <div className="modal-card">
          <h2>{t('gameType.hearts')}</h2>
          <p className="modal-card__sub">{t('tarneeb.spectating')}</p>
        </div>
      </div>
    );
  }
  if (state.phase === 'game_finished' && !reviewTrick) {
    return <HeartsFinished state={state} humanSeat={me.seatIndex} onPlayAgain={onExit} onExit={onExit} rematch={rematch} />;
  }
  return (
    <HeartsGameScreen
      state={state} humanSeat={me.seatIndex} apply={dispatch} onExit={onExit}
      reviewTrick={reviewTrick} online disconnectedSeats={disconnectedSeats} socialSlot={socialSlot}
    />
  );
}
