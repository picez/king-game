import { useI18n } from '../../i18n';
import { type HeartsStats, type Loadable, formatLastPlayed } from '../../net/statsApi';

interface Props {
  /** null while the first request is in flight. */
  result: Loadable<HeartsStats> | null;
  loading: boolean;
}

/**
 * Presentational "My Hearts stats" view. Hearts is a 4-player, each-for-themselves
 * game where the LOWEST total wins, so "best" is the lowest final total. Same soft
 * empty/auth/unavailable/error states as the other games' panels; score-level only.
 */
export default function HeartsStatsPanel({ result, loading }: Props) {
  const { t, lang } = useI18n();

  if (loading && !result) return <p className="stats-msg">{t('net.connecting')}…</p>;
  if (!result) return null;
  if (result.state === 'unauthenticated') {
    return (
      <div className="stats-msg stats-msg--soft">
        <p>{t('stats.signInPrompt')}</p>
        <p className="setup-hint">{t('stats.signInHint')}</p>
      </div>
    );
  }
  if (result.state === 'unavailable') return <p className="stats-msg">{t('stats.unavailable')}</p>;
  if (result.state === 'error') return <p className="stats-msg">{t('stats.error')}</p>;

  const s = result.data;
  if (s.gamesPlayed === 0) return <p className="stats-msg stats-msg--soft">{t('stats.noGames')}</p>;

  const lastPlayed = formatLastPlayed(s.lastGameAt, lang);
  const cards: Array<{ label: string; value: string; sub?: string }> = [
    { label: t('stats.gamesPlayed'), value: String(s.gamesPlayed), sub: `${t('stats.handsPlayed')}: ${s.roundsPlayed}` },
    { label: t('stats.winRate'), value: s.winRate == null ? '—' : `${s.winRate}%`, sub: `${s.gamesWon}–${s.gamesLost}` },
    {
      label: t('heartsGame.stat.avgTotal'),
      value: s.averageScore == null ? '—' : String(s.averageScore),
      sub: `${t('heartsGame.stat.bestTotal')}: ${s.bestScore ?? '—'}`,
    },
    { label: t('heartsGame.stat.moons'), value: String(s.moonsShot) },
    { label: t('heartsGame.stat.queens'), value: String(s.qsTaken), sub: `${t('heartsGame.stat.noQueenGames')}: ${s.gamesWithoutQueen}` },
    { label: t('heartsGame.stat.clean'), value: String(s.cleanHands), sub: `${t('heartsGame.stat.points')}: ${s.pointsTaken}` },
  ];

  return (
    <div className="stats-panel">
      <div className="stats-grid">
        {cards.map((c) => (
          <div className="stat-card" key={c.label}>
            <span className="stat-card__value">{c.value}</span>
            <span className="stat-card__label">{c.label}</span>
            {c.sub && <span className="stat-card__sub">{c.sub}</span>}
          </div>
        ))}
      </div>
      {lastPlayed && <p className="stats-lastgame">{t('stats.lastGame')}: <strong>{lastPlayed}</strong></p>}
    </div>
  );
}
