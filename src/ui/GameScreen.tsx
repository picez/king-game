import { useState, type ReactNode } from 'react';
import { useGame } from '../hooks/useGame';
import { useI18n } from '../i18n';
import { useEscToClose } from '../hooks/useEscToClose';
import { getCurrentPlayer } from '../core/gameEngine';
import { getValidCards } from '../core/rules';
import type { Card, Suit } from '../models/types';
import { SUIT_SYMBOL } from './components/CardView';
import PlayerHand from './components/PlayerHand';
import TablePlayers from './components/TablePlayers';
import CollectedPanel from './components/CollectedPanel';
import ScoreBoard from './components/ScoreBoard';
import ScoreTrackerButton from './components/ScoreTrackerButton';
import TurnTimer from './components/TurnTimer';
import { GameTitle } from './components/GameInfoBar';
import { MatchClock } from './components/matchClock';

const SUIT_COLOR_CLASS: Record<Suit, string> = {
  hearts:   'trump-suit--red',
  diamonds: 'trump-suit--red',
  spades:   'trump-suit--black',
  clubs:    'trump-suit--black',
};

interface Props {
  /**
   * Generic room-social node (Stage 38.0.14) — the online control row plus, when it is
   * open, the chat panel. Rendered IN NORMAL FLOW between the table and the hand, so it
   * takes layout space instead of covering the cards. Local play passes nothing.
   */
  socialSlot?: ReactNode;
}

export default function GameScreen({ socialSlot }: Props = {}) {
  const { state, dispatch } = useGame();
  const { t } = useI18n();
  const [showScores, setShowScores] = useState(false);
  const [showRules, setShowRules] = useState(false);
  useEscToClose(() => setShowRules(false), showRules);

  if (!state) return null;

  const { currentRound, currentTrick, players, scores } = state;
  const totalRounds = state.modeQueue.length;
  const roundNum = state.currentRoundIdx + 1;
  const dealer = players[state.dealerIndex];
  const currentPlayer = getCurrentPlayer(state);
  const isAI = currentPlayer.type === 'ai';
  const ledSuit = currentTrick?.ledSuit ?? null;
  const validCards = isAI ? [] : getValidCards(currentPlayer.hand, ledSuit, currentRound.mode.id, state.trumpSuit);

  const modeLabel = t(`mode.${currentRound.mode.id}`);
  const modeType  = currentRound.mode.type;

  function handlePlay(card: Card) {
    dispatch({ type: 'PLAY_CARD', playerId: currentPlayer.id, card });
  }

  function handleSurrender() {
    if (typeof window === 'undefined' || window.confirm(t('game.surrenderConfirm'))) {
      dispatch({ type: 'SURRENDER_ROUND', playerId: currentPlayer.id });
    }
  }
  // Surrender is a concede for the current actor; disabled in Trump (MVP rule).
  const canSurrender = !isAI && currentRound.mode.id !== 'trump';

  return (
    <div className="screen table-shell game-screen">

      {/* ── Header ── */}
      <div className="game-header">
        <div className="game-header__info">
          <GameTitle game="king" />
          <span className={`mode-badge mode-badge--${modeType}`}>{modeLabel}</span>
          <span className="round-info">{t('common.round')} {roundNum} / {totalRounds}</span>
          <MatchClock />

          <span className="dealer-info">
            <span className="dealer-crown" title="Dealer">👑</span>{dealer?.name}
            {dealer?.type === 'ai' && <span className="ai-badge">🤖</span>}
          </span>

          {state.trumpSuit ? (
            <span className={`trump-info trump-suit-badge ${SUIT_COLOR_CLASS[state.trumpSuit]}`}>
              {SUIT_SYMBOL[state.trumpSuit]}
            </span>
          ) : currentRound.mode.id === 'trump' ? (
            <span className="trump-info trump-info--none">∅</span>
          ) : null}
        </div>

        <div className="button-row">
          <button
            className="btn btn--ghost btn--small"
            onClick={() => setShowScores((s) => !s)}
          >
            {showScores ? t('game.hideScores') : t('game.scores')}
          </button>
          <ScoreTrackerButton />
        </div>
      </div>

      {/* ── Prominent current-game banner ── */}
      <div className={`game-banner game-banner--${modeType}`}>
        <span className="game-banner__mode">{modeLabel}</span>
        {state.trumpSuit ? (
          <span className={`game-banner__trump ${SUIT_COLOR_CLASS[state.trumpSuit]}`}>
            {t('common.trump')}: {SUIT_SYMBOL[state.trumpSuit]}
          </span>
        ) : currentRound.mode.id === 'trump' ? (
          <span className="game-banner__trump">{t('common.trump')}: {t('common.noTrump')}</span>
        ) : null}
        <span className="game-banner__dealer">👑 {dealer?.name}</span>
        <TurnTimer />
        <button className="game-banner__info" onClick={() => setShowRules(true)} aria-label={t('game.rules')}>ⓘ</button>
        <p className="game-banner__rule">
          {modeType === 'positive' ? t('tip.positive') : t(`tip.${currentRound.mode.id}`)}
        </p>
      </div>

      {showRules && (
        <div className="modal-overlay" onClick={() => setShowRules(false)} role="dialog" data-back-close aria-modal="true" aria-label={`${modeLabel} — ${t('game.rules')}`}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-sheet__head">
              <h3>{modeLabel} — {t('game.rules')}</h3>
              <button className="btn btn--ghost btn--small" onClick={() => setShowRules(false)} aria-label={t('common.close')} autoFocus>✕</button>
            </div>
            <p className="modal-card__desc">{t(`modeDesc.${currentRound.mode.id}`)}</p>
            <p className="modal-card__desc">{t(`ruleFull.${currentRound.mode.id}`)}</p>
          </div>
        </div>
      )}

      {showScores && <ScoreBoard players={players} scores={scores} />}

      {/* ── Table: seats around a central trick zone ── */}
      <div className="game-body table-shell__table">
        <TablePlayers viewerId={currentPlayer.id} />
      </div>

      {/* ── Room social (Stage 38.0.14): in flow, between the table and the hand ── */}
      {socialSlot}

      {/* ── Active player footer ── */}
      <div className="game-footer">
        {isAI ? (
          <div className="turn-banner turn-banner--ai">
            <span className="ai-thinking-icon">🤖</span>
            <span className="turn-banner__name">{currentPlayer.name} {t('game.thinking')}</span>
          </div>
        ) : (
          <div className="turn-banner turn-banner--active">
            <span className="turn-banner__indicator">▶</span>
            <span className="turn-banner__name">{currentPlayer.name} · {t('game.turn')}</span>
            <span className="turn-banner__cards">
              {currentPlayer.hand.length} {t('game.cards')}
            </span>
            {ledSuit && (
              <span className="turn-banner__led">
                {t('game.follow')}: <strong>{SUIT_SYMBOL[ledSuit]} {t(`suit.${ledSuit}`)}</strong>
              </span>
            )}
          </div>
        )}

        {!isAI && (
          <p className="mode-tip">
            {modeType === 'positive' ? t('tip.positive') : t(`tip.${currentRound.mode.id}`)}
          </p>
        )}

        {!isAI && <CollectedPanel playerId={currentPlayer.id} />}

        {canSurrender && (
          <button className="btn btn--ghost btn--small surrender-btn" onClick={handleSurrender}>
            🏳️ {t('game.surrender')}
          </button>
        )}

        {isAI ? (
          <div className="ai-hand-placeholder">
            {currentPlayer.hand.map((_, i) => (
              <span key={i} className="ai-card-back">🂠</span>
            ))}
          </div>
        ) : (
          <PlayerHand
            layout="fan"
            hand={currentPlayer.hand}
            validCards={validCards}
            onPlay={handlePlay}
          />
        )}
      </div>
    </div>
  );
}
