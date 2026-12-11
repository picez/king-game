// Profile → Leaderboard → «🏆 Сезон» (Stage 55): this month's table by XP earned,
// last season's podium and the caller's own trophies. Public data only.

import { useI18n } from '../../i18n';
import { fmt } from '../../progress/fmt';
import type { Loadable } from '../../net/statsApi';
import type { SeasonBoard, Trophy } from '../../progress/seasons';

const MEDALS = ['🥇', '🥈', '🥉'];
const DAY_MS = 86_400_000;

/** `2026-12` → «грудень 2026» in the reader's language. */
export function seasonName(season: string, lang: string): string {
  const [y, m] = season.split('-').map(Number);
  try {
    return new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15)));
  } catch { return season; }
}

function TrophyChip({ t: tr, lang }: { t: Trophy; lang: string }) {
  return <span className="season-trophy">{MEDALS[tr.place - 1]} {seasonName(tr.season, lang)}</span>;
}

interface Props { result: Loadable<SeasonBoard> | null; loading: boolean }

export default function SeasonPanel({ result, loading }: Props) {
  const { t, lang } = useI18n();
  if (loading && !result) return <p className="stats-msg">{t('net.connecting')}…</p>;
  if (!result) return null;
  if (result.state !== 'ok') return <p className="stats-msg">{t(result.state === 'error' ? 'stats.error' : 'stats.unavailable')}</p>;
  const s = result.data;
  const days = Math.max(1, Math.ceil(s.endsInMs / DAY_MS));
  const meShown = s.board.some((r) => r.self);
  return (
    <div className="season-panel">
      <div className="season-panel__head">
        <span className="season-panel__title">🏆 {fmt(t('season.title'), { name: seasonName(s.season, lang) })}</span>
        <span className="season-panel__left">{fmt(t('season.daysLeft'), { n: days })}</span>
      </div>
      <p className="season-panel__rules">{t('season.rules')}</p>

      {s.myTrophies.length > 0 && (
        <div className="season-panel__mine" aria-label={t('season.myTrophies')}>
          <span className="season-panel__label">{t('season.myTrophies')}</span>
          {s.myTrophies.map((tr) => <TrophyChip key={tr.season} t={tr} lang={lang} />)}
        </div>
      )}

      {s.board.length === 0
        ? <p className="stats-msg stats-msg--soft">{t('season.empty')}</p>
        : (
          <ol className="leaderboard" aria-label={t('stats.leaderboard')}>
            {s.board.map((r, i) => (
              <li key={i} className={`lb-row ${r.self ? 'lb-row--me' : ''}`}>
                <span className="lb-rank">{i < 3 ? MEDALS[i] : i + 1}</span>
                <span className="lb-av" aria-hidden="true">{r.avatar ?? '👤'}</span>
                <span className="lb-main">
                  <span className="lb-line">
                    <span className="lb-name" title={r.displayName ?? t('stats.anonymous')}>
                      {r.displayName ?? t('stats.anonymous')}
                      {r.self && <span className="lb-you"> {t('lobby.you')}</span>}
                    </span>
                    <span className="lb-wr">{r.points} XP</span>
                  </span>
                  {r.trophies > 0 && <span className="lb-meta">🏆 × {r.trophies}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}

      {s.me && !meShown && (
        <p className="season-panel__me">{fmt(t('season.myPlace'), { rank: s.me.rank, n: s.me.points })}</p>
      )}

      {s.last && s.last.podium.length > 0 && (
        <div className="season-panel__last">
          <span className="season-panel__label">{fmt(t('season.lastWinners'), { name: seasonName(s.last.season, lang) })}</span>
          <ul>
            {s.last.podium.map((r, i) => (
              <li key={i}>{MEDALS[i]} <span aria-hidden="true">{r.avatar ?? '👤'}</span> {r.displayName ?? t('stats.anonymous')} · {r.points} XP</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
