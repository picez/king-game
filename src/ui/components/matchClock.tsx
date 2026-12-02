// ---------------------------------------------------------------------------
// «Time played» (Stage 47.1, player wish) — a small ⏱ chip in every game's info bar.
// Online the start is the SERVER's deal time (`room.matchStartedAt`), handed down through
// one context, so a reload or reconnect never restarts the clock. Local games (no
// provider) count from when the table screen first mounted.
// ---------------------------------------------------------------------------
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';

const MatchStartContext = createContext<number | null>(null);

export function MatchStartProvider({ startedAt, children }: { startedAt: number | null | undefined; children: ReactNode }) {
  return <MatchStartContext.Provider value={startedAt ?? null}>{children}</MatchStartContext.Provider>;
}

/** 0:07 · 12:34 · 1:02:03 — never negative (a client clock behind the server shows 0:00). */
export function formatPlayed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export function MatchClock() {
  const { t } = useI18n();
  const fromRoom = useContext(MatchStartContext);
  const [mountedAt] = useState(() => Date.now());
  const start = fromRoom ?? mountedAt;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const text = formatPlayed(now - start);
  return (
    <span className="game-info__chip game-info__clock" title={t('game.timePlayed')} aria-label={`${t('game.timePlayed')}: ${text}`}>
      ⏱ <span className="game-info__clock-n">{text}</span>
    </span>
  );
}

/** On the finish screen: «Гра тривала 12:34» — online only (the server's deal time is the
 *  start); frozen at the moment the result appeared. */
export function MatchDuration() {
  const { t } = useI18n();
  const start = useContext(MatchStartContext);
  const [end] = useState(() => Date.now());
  if (start == null) return null;
  return <p className="result__duration">⏱ {t('game.timePlayed')}: <span className="game-info__clock-n">{formatPlayed(end - start)}</span></p>;
}
