import { useI18n } from '../../i18n';
import { type HeartsLeaderboardEntry, type Loadable } from '../../net/statsApi';

interface Props {
  result: Loadable<HeartsLeaderboardEntry[]> | null;
  loading: boolean;
}

const MEDALS = ['🥇', '🥈', '🥉'];

/**
 * Compact, mobile-first Hearts leaderboard. Public data only: rank, avatar, name,
 * games, wins, win rate, average total (lower is better) and moons shot. Two-line rows
 * so it never overflows on 360/390 and reads in RTL; the caller's own row comes from
 * the server `self` flag. Mirrors PreferansLeaderboardPanel.
 */
export default function HeartsLeaderboardPanel({ result, loading }: Props) {
  const { t } = useI18n();

  if (loading && !result) return <p className="stats-msg">{t('net.connecting')}…</p>;
  if (!result) return null;
  if (result.state === 'unavailable' || result.state === 'unauthenticated') return <p className="stats-msg">{t('stats.unavailable')}</p>;
  if (result.state === 'error') return <p className="stats-msg">{t('stats.error')}</p>;

  const rows = result.data;
  if (rows.length === 0) return <p className="stats-msg stats-msg--soft">{t('stats.noGames')}</p>;

  return (
    <ol className="leaderboard" aria-label={t('stats.leaderboard')}>
      {rows.map((r, i) => (
        <li key={i} className={`lb-row ${r.self ? 'lb-row--me' : ''}`}>
          <span className="lb-rank">{i < 3 ? MEDALS[i] : i + 1}</span>
          <span className="lb-av" aria-hidden="true">{r.avatar ?? '👤'}</span>
          <span className="lb-main">
            <span className="lb-line">
              <span className="lb-name" title={r.displayName ?? t('stats.anonymous')}>
                {r.displayName ?? t('stats.anonymous')}
                {r.self && <span className="lb-you"> {t('lobby.you')}</span>}
              </span>
              <span className="lb-wr">{r.winRate == null ? '—' : `${r.winRate}%`}</span>
            </span>
            <span className="lb-meta">
              {r.gamesPlayed} {t('stats.gpShort')} · {r.gamesWon} {t('stats.wShort')}
              {' · '}{t('stats.avgShort')} {r.averageScore ?? '—'}
              {r.moonsShot > 0 ? <> · 🌙 {r.moonsShot}</> : null}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
