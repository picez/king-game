// ---------------------------------------------------------------------------
// Hearts («Черві») table screen — the 8th game on the shared one-viewport table
// shell. Built on the Tarneeb template (4 seats, a centre trick, a ranked standings
// table, a hand-complete overlay) with the Hearts-only parts: the 3-card pass, the
// hearts-broken / Q♠ chips, per-seat hand points and the moon banner.
//
// No rules live here: legal cards come from the core's single source
// (`getValidPlayableCards`), pass legality from `PASS_COUNT` + the core's check. Seats
// run FORWARD by index = clockwise on screen (the next seat sits on the viewer's LEFT),
// exactly like King, so "pass left" lands on the seat drawn on the left.
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SeatName } from '../components/seatLooks';
import { useI18n } from '../../i18n';
import CardView, { SUIT_SYMBOL } from '../components/CardView';
import HandReorderTray from '../components/HandReorderTray';
import GameInfoBar from '../components/GameInfoBar';
import { useManualHandOrder, singleDeckCardId } from '../../hooks/useManualHandOrder';
import { TRICK_REVIEW_MS } from '../components/useTrickReview';
import type { Card, Suit } from '../../models/types';
import type { HeartsAction, HeartsPassDir, HeartsState, HeartsTrick } from '../../games/hearts/types';
import { heartsRankValue } from '../../games/hearts/deck';
import {
  PASS_COUNT, cardEquals, getActingHeartsSeat, getValidPlayableCards, passTarget,
} from '../../games/hearts/rules';
import HeartsHelp from './HeartsHelp';

interface Props {
  state: HeartsState;
  /** The viewer's seat (0 in the local game; the client's own seat online). */
  humanSeat: number;
  apply: (a: HeartsAction) => void;
  onExit: () => void;
  /** A just-resolved trick held on the felt ~2 s (blocks input while set). */
  reviewTrick: HeartsTrick | null;
  /** Online: the SERVER drives bots + the hand_complete advance (no "Next hand" button). */
  online?: boolean;
  /** The room-social node, rendered in flow between the table and the hand. */
  socialSlot?: ReactNode;
  /** Seats whose human is offline (online only). */
  disconnectedSeats?: number[];
}

/** How long the 3 received cards stay highlighted in the hand after the exchange. */
export const RECEIVED_FLASH_MS = 5000;

const POSITIONS = ['bottom', 'left', 'top', 'right'] as const;
type SeatPos = (typeof POSITIONS)[number];
/** Forward seat order = clockwise on screen: offset 1 (the next seat) sits on the LEFT. */
export function heartsSeatPosition(seat: number, viewerSeat: number): SeatPos {
  return POSITIONS[(seat - viewerSeat + 4) % 4];
}

/** ♣ ♦ ♠ ♥ — alternating colours, hearts last; low → high inside a suit (ace high). */
const SUIT_ORDER: Record<Suit, number> = { clubs: 0, diamonds: 1, spades: 2, hearts: 3 };
export function sortHeartsHand(cards: Card[]): Card[] {
  return cards.slice().sort((a, b) => (a.suit !== b.suit
    ? SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]
    : heartsRankValue(a) - heartsRankValue(b)));
}

export const PASS_ARROW: Record<HeartsPassDir, string> = { left: '←', right: '→', across: '↕', none: '·' };

const isRed = (s: Suit) => s === 'hearts' || s === 'diamonds';
/** `{name}`-style placeholders (the i18n `t` takes a key only). */
export const fill = (s: string, vars: Record<string, string | number>): string =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** "Q♠" as an isolated LTR run, so an RTL line never reorders it to "♠Q". */
const QS = <bdi dir="ltr">Q♠</bdi>;

/** A tiny inline card chip (text only) for the passed / received strips. */
function Mini({ card }: { card: Card }) {
  return <span className={`hearts-mini ${isRed(card.suit) ? 'hearts-mini--red' : ''}`}>{card.rank}{SUIT_SYMBOL[card.suit]}</span>;
}

/**
 * Holds the just-resolved trick for `ms` after `tricksPlayed` grows — the Hearts
 * counterpart of the shared `useTrickReview` (Hearts keeps `lastTrick` + a counter, not
 * a completed-tricks list). Display-only and deterministic, so online clients stay in
 * sync; the 13th trick is held too, so it is readable before the hand summary.
 */
export function useHeartsTrickReview(state: HeartsState | null, ms = TRICK_REVIEW_MS): HeartsTrick | null {
  const [review, setReview] = useState<HeartsTrick | null>(null);
  const prev = useRef<{ hand: number; tricks: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hand = state?.handNumber ?? 0;
  const tricks = state?.tricksPlayed ?? 0;
  const last = state?.lastTrick ?? null;
  useEffect(() => {
    const p = prev.current;
    prev.current = { hand, tricks };
    // First sight (mount / reconnect) never replays an old trick.
    if (!p || !last) return;
    if (hand === p.hand && tricks > p.tricks) {
      setReview(last);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setReview(null), ms);
    }
  }, [hand, tricks, last, ms]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return review;
}

export default function HeartsGameScreen({
  state, humanSeat, apply, onExit, reviewTrick, online = false, socialSlot, disconnectedSeats,
}: Props) {
  const { t } = useI18n();
  const [showHelp, setShowHelp] = useState(false);
  const [picked, setPicked] = useState<Card[]>([]);

  const phase = state.phase;
  const acting = getActingHeartsSeat(state);
  const blocked = reviewTrick != null || (phase !== 'playing' && phase !== 'passing');
  const isMyTurn = acting === humanSeat && !blocked;
  const passingMine = isMyTurn && phase === 'passing';
  const playingMine = isMyTurn && phase === 'playing';
  const hand = state.handsBySeat[humanSeat] ?? [];
  const handOrder = useManualHandOrder(sortHeartsHand(hand), singleDeckCardId);
  const offline = (seat: number) => (disconnectedSeats ?? []).includes(seat);
  const you = t('tarneeb.you');
  const nameOf = (seat: number) => (seat === humanSeat ? you : state.players[seat]?.name ?? '');

  // The pass selection is local until confirmed; a new hand / turn change clears it.
  useEffect(() => { if (!passingMine) setPicked([]); }, [passingMine, state.handNumber]);
  const isPicked = (c: Card) => picked.some((x) => cardEquals(x, c));
  const togglePick = (c: Card) => setPicked((p) => (p.some((x) => cardEquals(x, c))
    ? p.filter((x) => !cardEquals(x, c))
    : p.length < PASS_COUNT ? [...p, c] : p));
  function confirmPass() {
    if (!passingMine || picked.length !== PASS_COUNT) return;
    apply({ type: 'PASS_CARDS', cards: picked });
    setPicked([]);
  }

  const legal = playingMine ? getValidPlayableCards(state, humanSeat) : [];
  const isLegal = (c: Card) => legal.some((x) => cardEquals(x, c));
  function tapCard(c: Card) {
    if (passingMine) { togglePick(c); return; }
    if (playingMine && isLegal(c)) apply({ type: 'PLAY_CARD', card: c });
  }

  // The 3 cards I received: highlighted in the hand for a few seconds after the exchange.
  const received = state.received[humanSeat] ?? null;
  const receivedKey = received && phase === 'playing' ? `${state.handNumber}:${received.map(singleDeckCardId).join(',')}` : '';
  const [flashKey, setFlashKey] = useState('');
  useEffect(() => {
    if (!receivedKey) return;
    setFlashKey(receivedKey);
    const id = setTimeout(() => setFlashKey((k) => (k === receivedKey ? '' : k)), RECEIVED_FLASH_MS);
    return () => clearTimeout(id);
  }, [receivedKey]);
  const flashing = receivedKey !== '' && flashKey === receivedKey;
  const isReceived = (c: Card) => flashing && !!received?.some((x) => cardEquals(x, c));

  const dir = state.passDir;
  const passTo = passTarget(humanSeat, dir);
  let passFrom = humanSeat;
  for (let s = 0; s < 4; s++) if (dir !== 'none' && passTarget(s, dir) === humanSeat) passFrom = s;
  const myPicks = state.passPicks[humanSeat];

  // --- one clear instruction for the moment ---
  const actor = acting != null ? state.players[acting] : null;
  const waitFor = (botKey: string) =>
    acting != null && offline(acting) ? `${actor?.name} ${t('tarneeb.offlineAI')}`
      : actor?.type === 'ai' ? t(botKey)
        : actor ? `${t('tarneeb.waiting')} ${actor.name}…` : '';
  let prompt = '';
  const notes: ReactNode[] = [];
  if (!blocked && phase === 'passing') {
    prompt = passingMine
      ? fill(t(`heartsGame.passPrompt.${dir}`), { name: nameOf(passTo) })
      : waitFor('heartsGame.botPassing');
  } else if (!blocked && phase === 'playing') {
    prompt = playingMine ? t('heartsGame.yourPlay') : waitFor('tarneeb.botThinking');
    const trick = state.currentTrick;
    if (playingMine && trick) {
      const led = trick.plays[0]?.card.suit;
      if (state.tricksPlayed === 0 && !led) notes.push(t('heartsGame.lead2c'));
      else if (led && hand.some((c) => c.suit === led)) notes.push(t('heartsGame.mustFollow'));
      else if (state.tricksPlayed === 0) notes.push(t('heartsGame.firstTrickClean'));
      else if (!led && !state.heartsBroken && hand.some((c) => c.suit !== 'hearts')) notes.push(t('heartsGame.noLeadHearts'));
    }
  }
  if (phase === 'passing' && myPicks && myPicks.length) {
    notes.push(
      <span key="out" className="hearts-swap">
        {fill(t('heartsGame.youPassed'), { name: nameOf(passTo) })}
        <span className="hearts-swap__cards">{myPicks.map((c) => <Mini key={singleDeckCardId(c)} card={c} />)}</span>
      </span>,
    );
  }
  if (phase === 'playing' && received && state.tricksPlayed === 0) {
    notes.push(
      <span key="in" className="hearts-swap hearts-swap--in">
        {fill(t('heartsGame.receivedFrom'), { name: nameOf(passFrom) })}
        <span className="hearts-swap__cards">{received.map((c) => <Mini key={singleDeckCardId(c)} card={c} />)}</span>
      </span>,
    );
  }

  // Standings: lowest total first (lowest wins); ties keep seat order.
  const order = state.players.map((p) => p.seatIndex)
    .sort((a, b) => state.scoresBySeat[a] - state.scoresBySeat[b] || a - b);
  const best = Math.min(...state.scoresBySeat);
  const anyScored = state.handHistory.length > 0;

  const trick = reviewTrick ?? state.currentTrick;
  const queenSeat = state.queenSeat;

  return (
    <div className={`screen table-shell hearts-screen ${online ? 'hearts-screen--online' : ''}`} data-phase={phase}>
      {showHelp && <HeartsHelp onClose={() => setShowHelp(false)} />}

      <div className="hearts-topbar">
        <button type="button" className="btn btn--ghost hearts-exit" onClick={onExit} aria-label={t('btn.backToMenu')}>✕</button>
        <GameInfoBar game="hearts">
          <span className="hearts-phase">{t(`heartsGame.phase.${phase}`)}</span>
          <span className="game-info__chip">{fill(t('heartsGame.handN'), { n: state.handNumber })}</span>
        </GameInfoBar>
        <button type="button" className="btn btn--ghost hearts-help-btn" onClick={() => setShowHelp(true)} aria-label={t('tarneeb.howToPlay')}>❓</button>
      </div>

      <div className="hearts-scoreboard">
        <div className="hearts-status">
          <span className="hearts-chip" title={t('heartsGame.targetHint')}>🎯 {state.targetScore}</span>
          {/* Only what matters NOW: the pass direction while passing; hearts broken + Q♠ in play. */}
          {phase === 'passing' ? (
            <span className="hearts-chip" title={t('heartsGame.passDir')}>
              {PASS_ARROW[dir]} {t(`heartsGame.dir.${dir}`)}
            </span>
          ) : (
            <>
              {state.heartsBroken
                ? <span className="hearts-chip hearts-chip--broken">💔 {t('heartsGame.heartsBroken')}</span>
                : <span className="hearts-chip">
                    <span className="hearts-chip__suit--red">♥</span> {t('heartsGame.heartsIntact')}
                  </span>}
              {queenSeat != null
                ? <span className="hearts-chip hearts-chip--queen-taken" dir="ltr">{QS} → <span className="hearts-chip__name">{nameOf(queenSeat)}</span></span>
                : <span className="hearts-chip hearts-chip--queen-out" title={t('heartsGame.queenOut')}>{QS} —</span>}
            </>
          )}
        </div>

        <table className="hearts-rank">
          <thead>
            <tr>
              <th className="hearts-rank__place" scope="col">#</th>
              <th className="hearts-rank__name" scope="col">{t('tarneeb.player')}</th>
              <th className="hearts-rank__tricks" scope="col" title={t('tarneeb.tricks')} aria-label={t('tarneeb.tricks')}>🃏</th>
              <th className="hearts-rank__hand" scope="col" title={t('heartsGame.handPoints')} aria-label={t('heartsGame.handPoints')}>♥</th>
              <th className="hearts-rank__score" scope="col" title={t('heartsGame.total')} aria-label={t('heartsGame.total')}>Σ</th>
            </tr>
          </thead>
          <tbody>
            {order.map((seat, i) => {
              const me = seat === humanSeat;
              const turn = acting === seat && !blocked;
              const leader = anyScored && state.scoresBySeat[seat] === best;
              return (
                <tr key={seat} className={`hearts-rank__row${me ? ' is-me' : ''}${turn ? ' is-turn' : ''}${leader ? ' is-leader' : ''}`}>
                  <td className="hearts-rank__place">{leader ? '👑' : i + 1}</td>
                  <td className="hearts-rank__name">
                    {turn && <span className="hearts-rank__turn" aria-label={t('game.turn')}>●</span>}
                    <span className="hearts-rank__nametext">{nameOf(seat)}</span>
                    {queenSeat === seat && <span className="hearts-rank__q" title="Q♠">{QS}</span>}
                  </td>
                  <td className="hearts-rank__tricks">{state.tricksBySeat[seat]}</td>
                  <td className="hearts-rank__hand">{state.takenBySeat[seat]}</td>
                  <td className="hearts-rank__score">{state.scoresBySeat[seat]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* The table: seats around the felt (clockwise), the trick in the centre. */}
      <div className="hearts-board table-shell__table">
        <div className="hearts-board__felt" aria-hidden="true" />
        {state.players.map((p) => {
          const seat = p.seatIndex;
          const pos = heartsSeatPosition(seat, humanSeat);
          const me = seat === humanSeat;
          const isActing = seat === acting && !blocked;
          const isOffline = !me && offline(seat);
          const picks = state.passPicks[seat];
          const passLabel = phase === 'passing' && dir !== 'none' && !me
            ? (picks ? `✓ ${t('heartsGame.picked')}` : seat === acting ? t('heartsGame.choosing') : '')
            : '';
          return (
            <div key={p.id}
              className={`hearts-seat hearts-seat--${pos}${me ? ' hearts-seat--me' : ''}${isActing ? ' hearts-seat--acting' : ''}${isOffline ? ' hearts-seat--offline' : ''}`}>
              <span className="hearts-seat__badges">
                {seat === state.dealerSeat && <span className="hearts-badge hearts-badge--dealer" title={t('tarneeb.dealer')}>D</span>}
                {queenSeat === seat && <span className="hearts-badge hearts-badge--queen" title="Q♠">{QS}</span>}
              </span>
              <span className="hearts-seat__name">
                {isOffline && <span className="hearts-seat__off" aria-label={t('common.offline')}>📴 </span>}
                {me ? you : <SeatName seat={seat}>{p.name}</SeatName>}
              </span>
              <span className="hearts-seat__meta">
                {!me && <>🂠 {state.handsBySeat[seat]?.length ?? 0} · </>}
                <span className="hearts-seat__pts">♥ {state.takenBySeat[seat]}</span>
              </span>
              {passLabel && <span className={`hearts-seat__pass ${picks ? 'hearts-seat__pass--done' : ''}`}>{passLabel}</span>}
            </div>
          );
        })}

        <div className="hearts-centre">
          {trick && trick.plays.length > 0 ? (
            trick.plays.map((play) => (
              <div key={play.seat} className={`hearts-play hearts-play--${heartsSeatPosition(play.seat, humanSeat)}`}>
                <CardView card={play.card} size="table" disabled
                  highlight={reviewTrick != null && reviewTrick.winnerSeat === play.seat}
                  lead={play.seat === trick.leadSeat} />
              </div>
            ))
          ) : passingMine ? (
            // The pass button sits on the felt's empty centre: no extra band above the hand.
            <div className="hearts-centre__empty hearts-passbar">
              <span className="hearts-centre__arrow" aria-hidden="true">{PASS_ARROW[dir]}</span>
              <button type="button" className="btn btn--primary hearts-passbtn"
                disabled={picked.length !== PASS_COUNT} onClick={confirmPass}>
                {fill(t('heartsGame.passConfirm'), { n: picked.length })}
              </button>
            </div>
          ) : phase === 'passing' ? (
            <div className="hearts-centre__empty" aria-hidden="true">
              <span className="hearts-centre__arrow">{PASS_ARROW[dir]}</span>
            </div>
          ) : (
            <p className="hearts-centre__empty">{playingMine ? '·' : ''}</p>
          )}
        </div>
      </div>

      <div className={`hearts-prompt ${isMyTurn ? 'hearts-prompt--me' : ''}`} aria-live="polite">
        <span className="hearts-prompt__text">{prompt}</span>
        {notes.map((n, i) => <span key={i} className="hearts-prompt__note">{n}</span>)}
      </div>

      {socialSlot}

      <HandReorderTray
        layout="fan"
        items={handOrder.ordered}
        cardId={singleDeckCardId}
        order={handOrder}
        onTap={tapCard}
        canTap={(c) => passingMine || (playingMine && isLegal(c))}
        renderCard={(c) => (
          <CardView card={c} size="hand"
            disabled={!(passingMine || (playingMine && isLegal(c)))}
            selected={passingMine && isPicked(c)}
            highlight={isReceived(c)}
            dimmed={playingMine && !isLegal(c)} />
        )}
      />

      {phase === 'hand_complete' && !reviewTrick && state.lastHand && (
        <HandComplete state={state} humanSeat={humanSeat} online={online} onNext={() => apply({ type: 'START_NEXT_HAND' })} />
      )}
    </div>
  );
}

/** Between-hands summary: points this hand, the change applied, totals; moon banner. */
function HandComplete({ state, humanSeat, online, onNext }: {
  state: HeartsState; humanSeat: number; online: boolean; onNext: () => void;
}) {
  const { t } = useI18n();
  const h = state.lastHand!;
  const nameOf = (seat: number) => (seat === humanSeat ? t('tarneeb.you') : state.players[seat]?.name ?? '');
  const sign = (n: number) => (n > 0 ? `+${n}` : String(n));
  return (
    <div className="hearts-handdone-overlay" role="dialog" data-back-block aria-modal="true" aria-labelledby="hearts-handdone-title">
      <div className="hearts-handdone">
        <h2 id="hearts-handdone-title" className="hearts-handdone__title">
          {fill(t('heartsGame.handDone'), { n: h.handNumber })}
        </h2>
        {h.moonSeat != null && (
          <p className="hearts-moon">
            🌙 {h.moonSeat === humanSeat ? t('heartsGame.moonYou') : fill(t('heartsGame.moon'), { name: nameOf(h.moonSeat) })}
          </p>
        )}
        {h.queenSeat != null && h.moonSeat == null && (
          <p className="hearts-handdone__line">{QS} → <strong>{nameOf(h.queenSeat)}</strong> (+13)</p>
        )}
        <table className="hearts-table">
          <thead>
            <tr>
              <th></th>
              <th title={t('tarneeb.tricks')}>🃏</th>
              <th>{t('heartsGame.handPoints')}</th>
              <th>{t('heartsGame.total')}</th>
            </tr>
          </thead>
          <tbody>
            {state.players.map((p) => (
              <tr key={p.id} className={`${p.seatIndex === humanSeat ? 'is-me' : ''}${h.moonSeat === p.seatIndex ? ' is-moon' : ''}`}>
                <td>{nameOf(p.seatIndex)}{h.queenSeat === p.seatIndex ? <> · {QS}</> : null}</td>
                <td>{h.tricksBySeat[p.seatIndex]}</td>
                <td>{sign(h.deltaBySeat[p.seatIndex])}</td>
                <td><strong>{state.scoresBySeat[p.seatIndex]}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hearts-handdone__line hearts-handdone__foot">
          🎯 {state.targetScore} · {t('heartsGame.lowestWins')}
        </p>
        {online ? (
          <p className="hearts-handdone__note">{t('tarneeb.nextHandSoon')}</p>
        ) : (
          <button type="button" className="btn btn--primary hearts-handdone__next" onClick={onNext} autoFocus>
            {t('tarneeb.nextHand')}
          </button>
        )}
      </div>
    </div>
  );
}
