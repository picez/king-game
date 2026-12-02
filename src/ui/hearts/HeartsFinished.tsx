import { useI18n } from '../../i18n';
import type { HeartsState } from '../../games/hearts/types';
import MatchResult from '../components/MatchResult';
import { competitionPlaces, playerAvatar, type ResultSeat } from '../components/matchResultModel';
import RematchControls, { type RematchUi } from '../online/RematchControls';
import { fill } from './HeartsGameScreen';

interface Props {
  state: HeartsState;
  /** The viewer's seat (always 0 in the local game). */
  humanSeat: number;
  onPlayAgain: () => void;
  onExit: () => void;
  /** Online rematch controls. */
  rematch?: RematchUi | null;
}

/**
 * Hearts end screen on the shared MatchResult (winner celebration + level XP). The
 * LOWEST total wins; seats tied for the lowest share first place (`winnerSeats`), so
 * places are competition-ranked by score ascending. The per-hand score sheet sits
 * under the result cards.
 */
export default function HeartsFinished({ state, humanSeat, onPlayAgain, onExit, rematch }: Props) {
  const { t } = useI18n();
  const scores = state.scoresBySeat;
  const winners = state.winnerSeats;
  const humanWon = winners.includes(humanSeat);
  const nameOf = (seat: number) => (seat === humanSeat ? t('tarneeb.you') : state.players[seat]?.name ?? '');
  const places = competitionPlaces(state.players, (a, b) => scores[a.seatIndex] - scores[b.seatIndex]);
  const seats: ResultSeat[] = state.players.map((p, i) => ({
    key: p.id, name: p.name, avatar: playerAvatar(p), isMe: p.seatIndex === humanSeat,
    place: places[i], value: String(scores[p.seatIndex]),
  }));
  const subtitle = winners.length > 1
    ? fill(t('heartsGame.tieLine'), { names: winners.map(nameOf).join(', '), score: scores[winners[0]] })
    : winners.length === 1 ? fill(t('heartsGame.winnerLine'), { name: nameOf(winners[0]), score: scores[winners[0]] }) : undefined;
  const actions = <>
    {rematch
      ? <RematchControls {...rematch} />
      : <button type="button" className="btn btn--primary" onClick={onPlayAgain}>{t('tarneeb.playAgain')}</button>}
    <button type="button" className="btn btn--ghost" onClick={onExit}>{t('btn.backToMenu')}</button>
  </>;
  const sign = (n: number) => (n > 0 ? `+${n}` : String(n));

  return (
    <MatchResult
      game="hearts" outcome={humanWon ? 'win' : 'loss'}
      title={humanWon ? t('tarneeb.youWon') : t('tarneeb.youLost')}
      subtitle={subtitle} seats={seats} actions={actions}
    >
      {state.handHistory.length > 0 && (
        <div className="hearts-sheet">
          <table className="hearts-table" aria-label={t('heartsGame.history')}>
            <thead>
              <tr>
                <th>#</th>
                {state.players.map((p) => <th key={p.id}>{nameOf(p.seatIndex)}</th>)}
              </tr>
            </thead>
            <tbody>
              {state.handHistory.map((h) => (
                <tr key={h.handNumber}>
                  <td>{h.handNumber}{h.moonSeat != null ? ' 🌙' : ''}</td>
                  {state.players.map((p) => <td key={p.id}>{sign(h.deltaBySeat[p.seatIndex])}</td>)}
                </tr>
              ))}
              <tr className="is-me">
                <td>Σ</td>
                {state.players.map((p) => <td key={p.id}><strong>{scores[p.seatIndex]}</strong></td>)}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </MatchResult>
  );
}
