// Profile → «🏛 Меджліс» (Stage 58): create or join a club, its members (online, season XP),
// the invite code, leaving, and the clubs of the season. Signed-in accounts only.

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { fmt } from '../../progress/fmt';
import {
  CLUB_EMBLEMS, CLUB_MAX_MEMBERS, createClub, fetchClubBoard, fetchMyClub, joinClub, leaveClub, removeClubMember, sanitizeClubName,
  type ClubBoardRow, type ClubCall, type ClubError, type MyClub,
} from '../../net/clubs';

const MEDALS = ['🥇', '🥈', '🥉'];

export function ClubView({ club, board, busy, onLeave, onRemove }: {
  club: MyClub; board: ClubBoardRow[]; busy: boolean; onLeave: () => void; onRemove: (userId: string) => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(club.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {}); };
  return (
    <div className="club">
      <div className="club__head">
        <span className="club__emblem" aria-hidden="true">{club.emblem}</span>
        <span className="club__title">
          <span className="club__name">{club.name}</span>
          <span className="club__sub">
            {fmt(t('club.members'), { n: club.members.length, max: CLUB_MAX_MEMBERS })} · {club.points} XP
            {club.rank && <> · {fmt(t('club.place'), { n: club.rank })}</>}
          </span>
        </span>
      </div>

      <div className="club__code">
        <span className="field__hint">{t('club.inviteCode')}</span>
        <code className="club__code-value">{club.code}</code>
        <button type="button" className="btn btn--outline btn--small" onClick={copy}>{copied ? `✓ ${t('club.copied')}` : t('club.copy')}</button>
      </div>
      <p className="field__hint">{t('club.inviteHint')}</p>

      <ol className="leaderboard club__members" aria-label={t('club.membersTitle')}>
        {club.members.map((m) => (
          <li key={m.userId} className={`lb-row ${m.self ? 'lb-row--me' : ''}`}>
            <span className="lb-av" aria-hidden="true">{m.avatar ?? '👤'}</span>
            <span className="lb-main">
              <span className="lb-line">
                <span className="lb-name">
                  {m.owner && <span title={t('club.owner')}>👑 </span>}
                  {m.displayName ?? t('stats.anonymous')}
                  {m.self && <span className="lb-you"> {t('lobby.you')}</span>}
                </span>
                <span className="lb-wr">{m.points} XP</span>
              </span>
              <span className="lb-meta">
                <span className={`friend-status ${m.online ? 'friend-status--online' : 'friend-status--offline'}`}>
                  <span className="friend-status__dot" aria-hidden="true" /> {m.online ? t('friends.online') : t('friends.offline')}
                </span>
                {club.owner && !m.self && (
                  <button type="button" className="btn btn--ghost btn--small club__remove" disabled={busy} onClick={() => onRemove(m.userId)}>{t('club.remove')}</button>
                )}
              </span>
            </span>
          </li>
        ))}
      </ol>

      <ClubBoard board={board} />

      {confirmLeave
        ? (
          <div className="club__confirm">
            <span>{club.owner ? t('club.leaveOwnerConfirm') : t('club.leaveConfirm')}</span>
            <button type="button" className="btn btn--danger btn--small" disabled={busy} onClick={onLeave}>{t('club.leave')}</button>
            <button type="button" className="btn btn--ghost btn--small" onClick={() => setConfirmLeave(false)}>{t('club.cancel')}</button>
          </div>
        )
        : <button type="button" className="btn btn--ghost btn--small club__leave" onClick={() => setConfirmLeave(true)}>{t('club.leave')}</button>}
    </div>
  );
}

function ClubBoard({ board }: { board: ClubBoardRow[] }) {
  const { t } = useI18n();
  if (board.length === 0) return null;
  return (
    <div className="club__board">
      <span className="season-panel__label">🏆 {t('club.board')}</span>
      <ol className="leaderboard">
        {board.map((r, i) => (
          <li key={i} className={`lb-row ${r.mine ? 'lb-row--me' : ''}`}>
            <span className="lb-rank">{i < 3 ? MEDALS[i] : i + 1}</span>
            <span className="lb-av" aria-hidden="true">{r.emblem}</span>
            <span className="lb-main">
              <span className="lb-line"><span className="lb-name">{r.name}</span><span className="lb-wr">{r.points} XP</span></span>
              <span className="lb-meta">{fmt(t('club.membersShort'), { n: r.members })}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ClubStart({ busy, error, board, onCreate, onJoin }: {
  busy: boolean; error: ClubError | null; board: ClubBoardRow[];
  onCreate: (name: string, emblem: string) => void; onJoin: (code: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [emblem, setEmblem] = useState<string>(CLUB_EMBLEMS[0]);
  const [code, setCode] = useState('');
  const nameOk = sanitizeClubName(name) !== null;
  return (
    <div className="club club--start">
      <p className="field__hint">{t('club.intro')}</p>
      {error && <p className="club__error" role="alert">{t(`club.err.${error}`)}</p>}

      <form className="club__form" onSubmit={(e) => { e.preventDefault(); if (code.trim()) onJoin(code.trim()); }}>
        <span className="season-panel__label">{t('club.joinTitle')}</span>
        <div className="club__row">
          <input className="input club__code-input" value={code} maxLength={6} autoCapitalize="characters"
            placeholder="ABC234" aria-label={t('club.inviteCode')} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button type="submit" className="btn btn--primary btn--small" disabled={busy || code.trim().length !== 6}>{t('club.join')}</button>
        </div>
      </form>

      <form className="club__form" onSubmit={(e) => { e.preventDefault(); if (nameOk) onCreate(name, emblem); }}>
        <span className="season-panel__label">{t('club.createTitle')}</span>
        <input className="input" value={name} maxLength={24} placeholder={t('club.namePlaceholder')} aria-label={t('club.name')}
          onChange={(e) => setName(e.target.value)} />
        <div className="club__emblems" role="radiogroup" aria-label={t('club.emblem')}>
          {CLUB_EMBLEMS.map((em) => (
            <button key={em} type="button" role="radio" aria-checked={em === emblem}
              className={`club__emblem-pick${em === emblem ? ' club__emblem-pick--on' : ''}`} onClick={() => setEmblem(em)}>{em}</button>
          ))}
        </div>
        <button type="submit" className="btn btn--primary" disabled={busy || !nameOk}>{emblem} {t('club.create')}</button>
      </form>

      <ClubBoard board={board} />
    </div>
  );
}

export default function ClubPanel({ base, signedIn }: { base: string; signedIn: boolean }) {
  const { t } = useI18n();
  const [club, setClub] = useState<MyClub | null | undefined>(undefined);
  const [board, setBoard] = useState<ClubBoardRow[]>([]);
  const [error, setError] = useState<ClubError | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [c, b] = await Promise.all([fetchMyClub(base), fetchClubBoard(base)]);
    if (c.ok) { setClub(c.data); setError(null); } else { setClub(null); setError(c.error); }
    if (b.ok) setBoard(b.data);
  }, [base]);
  useEffect(() => { if (signedIn) void load(); }, [signedIn, load]);

  async function run(p: Promise<ClubCall<MyClub | null>>) {
    setBusy(true); setError(null);
    try {
      const r = await p;
      if (r.ok) { setClub(r.data); const b = await fetchClubBoard(base); if (b.ok) setBoard(b.data); } else setError(r.error);
    } finally { setBusy(false); }
  }

  if (!signedIn) return <p className="field__hint">{t('club.signIn')}</p>;
  if (club === undefined) return <p className="stats-msg">{t('net.connecting')}…</p>;
  if (error === 'unavailable' && !club) return <p className="stats-msg">{t('stats.unavailable')}</p>;
  return club
    ? <ClubView club={club} board={board} busy={busy} onLeave={() => void run(leaveClub(base))} onRemove={(id) => void run(removeClubMember(base, id))} />
    : <ClubStart busy={busy} error={error} board={board} onCreate={(n, e) => void run(createClub(base, n, e))} onJoin={(c) => void run(joinClub(base, c))} />;
}
