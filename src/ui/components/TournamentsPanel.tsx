// Main menu → «🏆 Турніри» (Stage 59): the list, creating one, and a tournament's page
// (players while open; the bracket, my table and the champion once it runs).

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { fmt } from '../../progress/fmt';
import { getGameCatalogEntry } from '../../games/catalog';
import { sizesFor, TABLE_SIZE, TOURNAMENT_GAMES, type TournamentGame } from '../../tournament/bracket';
import {
  createTournament, fetchTournament, fetchTournaments, joinTournament, leaveTournament, normalizeTournamentCode, startTournament,
  type TCall, type TournamentError, type TournamentListItem, type TournamentView, type TPerson, type Visibility,
} from '../../tournament/api';

const POLL_MS = 8000;

function useGameName() {
  const { t } = useI18n();
  return (g: TournamentGame) => t(getGameCatalogEntry(g)?.titleKey ?? g);
}

function PersonChip({ p, win }: { p: TPerson; win?: boolean }) {
  const { t } = useI18n();
  const name = p.bot && !p.absent ? t('tour.bot') : p.name ?? t('stats.anonymous');
  return (
    <span className={`tour-person${p.self ? ' tour-person--me' : ''}${win ? ' tour-person--win' : ''}${p.absent ? ' tour-person--absent' : ''}`}>
      <span aria-hidden="true">{p.absent ? '🤖' : p.avatar ?? '👤'}</span>
      <span className="tour-person__name">{name}{p.absent && <> ({t('tour.absent')})</>}</span>
      {win && <span aria-label={t('tour.advances')}>✓</span>}
    </span>
  );
}

export function TournamentPage({ view, busy, onJoin, onLeave, onStart, onPlay }: {
  view: TournamentView; busy: boolean; onJoin: () => void; onLeave: () => void; onStart: () => void; onPlay: () => void;
}) {
  const { t } = useI18n();
  const gameName = useGameName();
  const [copied, setCopied] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(view.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {}); };
  const mins = view.myTable ? Math.ceil(view.myTable.deadlineInMs / 60000) : 0;
  return (
    <div className="tour">
      <div className="tour__head">
        <span className="tour__title">🏆 {gameName(view.game)} · {fmt(t('tour.players'), { n: view.size })}</span>
        <span className="tour__sub">
          {t(`tour.status.${view.status}`)}{view.visibility === 'club' && <> · 🏛️ {t('tour.clubOnly')}</>}
        </span>
      </div>

      {view.status === 'open' && (
        <>
          <div className="club__code">
            <span className="field__hint">{t('tour.code')}</span>
            <code className="club__code-value">{view.code}</code>
            <button type="button" className="btn btn--outline btn--small" onClick={copy}>{copied ? `✓ ${t('club.copied')}` : t('club.copy')}</button>
          </div>
          <p className="field__hint">{fmt(t('tour.openHint'), { n: view.size })}</p>
          <div className="tour__players">
            {view.players.map((p, i) => <PersonChip key={i} p={p} />)}
            {Array.from({ length: Math.max(0, view.size - view.players.length) }, (_, i) => (
              <span key={`e${i}`} className="tour-person tour-person--empty">🤖 {t('tour.botSeat')}</span>
            ))}
          </div>
          <div className="tour__actions">
            {!view.joined && <button type="button" className="btn btn--primary" disabled={busy || view.players.length >= view.size} onClick={onJoin}>{t('tour.join')}</button>}
            {view.owner && <button type="button" className="btn btn--primary" disabled={busy} onClick={onStart}>{t('tour.start')}</button>}
            {view.joined && <button type="button" className="btn btn--ghost btn--small" disabled={busy} onClick={onLeave}>{view.owner ? t('tour.cancel') : t('tour.leave')}</button>}
          </div>
        </>
      )}

      {view.myTable && (
        <div className="tour__mytable" role="status">
          <span>
            {view.myTable.status === 'playing' ? t('tour.yourTablePlaying') : fmt(t('tour.yourTable'), { n: view.myTable.round + 1, m: mins })}
          </span>
          <button type="button" className="btn btn--primary" onClick={onPlay}>{t('tour.sit')}</button>
        </div>
      )}

      {view.champion && (
        <div className="tour__champion">
          <span className="tour__crown" aria-hidden="true">👑</span>
          <span>{t('tour.champion')}</span>
          <PersonChip p={view.champion} />
          {view.champion.self && view.championXp > 0 && <span className="tour__xp">+{view.championXp} XP</span>}
        </div>
      )}

      {view.rounds.map((r, ri) => (
        <div key={ri} className="tour__round">
          <span className="season-panel__label">
            {ri === view.totalRounds - 1 ? t('tour.final') : fmt(t('tour.round'), { n: ri + 1 })}
          </span>
          {r.tables.map((tb, ti) => (
            <div key={ti} className={`tour__table tour__table--${tb.status}${tb.mine ? ' tour__table--mine' : ''}`}>
              {tb.seats.map((p, si) => <PersonChip key={si} p={p} win={tb.winner === si} />)}
              <span className="tour__table-state">
                {tb.status === 'done' ? (tb.byLot ? `🎲 ${t('tour.byLot')}` : '') : t(`tour.table.${tb.status}`)}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function TournamentCreate({ busy, onCreate }: { busy: boolean; onCreate: (g: TournamentGame, size: number, v: Visibility) => void }) {
  const { t } = useI18n();
  const gameName = useGameName();
  const [game, setGame] = useState<TournamentGame>('durak');
  const [size, setSize] = useState(sizesFor('durak')[0]);
  const [vis, setVis] = useState<Visibility>('public');
  const pickGame = (g: TournamentGame) => { setGame(g); setSize(sizesFor(g)[0]); };
  return (
    <form className="club__form" onSubmit={(e) => { e.preventDefault(); onCreate(game, size, vis); }}>
      <span className="season-panel__label">{t('tour.createTitle')}</span>
      <div className="segmented segmented--inline tour__chips" role="group" aria-label={t('tour.game')}>
        {TOURNAMENT_GAMES.map((g) => (
          <button key={g} type="button" aria-pressed={g === game} className={`segmented__tab${g === game ? ' segmented__tab--active' : ''}`} onClick={() => pickGame(g)}>{gameName(g)}</button>
        ))}
      </div>
      <div className="segmented segmented--inline tour__chips" role="group" aria-label={t('tour.size')}>
        {sizesFor(game).map((n) => (
          <button key={n} type="button" aria-pressed={n === size} className={`segmented__tab${n === size ? ' segmented__tab--active' : ''}`} onClick={() => setSize(n)}>{fmt(t('tour.players'), { n })}</button>
        ))}
      </div>
      <p className="field__hint">{fmt(t('tour.format'), { s: TABLE_SIZE[game] })}</p>
      <div className="segmented segmented--inline tour__chips" role="group" aria-label={t('tour.who')}>
        {(['public', 'club'] as const).map((v) => (
          <button key={v} type="button" aria-pressed={v === vis} className={`segmented__tab${v === vis ? ' segmented__tab--active' : ''}`} onClick={() => setVis(v)}>{t(`tour.vis.${v}`)}</button>
        ))}
      </div>
      <button type="submit" className="btn btn--primary" disabled={busy}>🏆 {t('tour.create')}</button>
    </form>
  );
}

export function TournamentList({ list, onOpen }: { list: TournamentListItem[]; onOpen: (code: string) => void }) {
  const { t } = useI18n();
  const gameName = useGameName();
  if (list.length === 0) return <p className="field__hint">{t('tour.none')}</p>;
  return (
    <ul className="tour__list">
      {list.map((x) => (
        <li key={x.code}>
          <button type="button" className="tour__item" onClick={() => onOpen(x.code)}>
            <span className="tour__item-main">
              <span className="tour__item-title">{gameName(x.game)} · {x.players}/{x.size}{x.visibility === 'club' && ' · 🏛️'}</span>
              <span className="tour__item-sub">{t(`tour.status.${x.status}`)}{x.joined && <> · {t('tour.youAreIn')}</>}</span>
            </span>
            <code>{x.code}</code>
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function TournamentsPanel({ base, signedIn, onPlay }: { base: string; signedIn: boolean; onPlay: (code: string) => void }) {
  const { t } = useI18n();
  const [list, setList] = useState<TournamentListItem[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<TournamentView | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<TournamentError | null>(null);
  const [busy, setBusy] = useState(false);

  const loadList = useCallback(async () => {
    const r = await fetchTournaments(base);
    if (r.ok) setList(r.data); else { setList([]); setError(r.error); }
  }, [base]);
  useEffect(() => { if (signedIn && !open) void loadList(); }, [signedIn, open, loadList]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const tick = async () => { const r = await fetchTournament(base, open); if (alive && r.ok && r.data) setView(r.data); else if (alive && !r.ok) setError(r.error); };
    void tick();
    const id = setInterval(() => { void tick(); }, POLL_MS);
    return () => { alive = false; clearInterval(id); };
  }, [base, open]);

  async function run(p: Promise<TCall<TournamentView | null>>) {
    setBusy(true); setError(null);
    try {
      const r = await p;
      if (r.ok && r.data) { setView(r.data); setOpen(r.data.code); } else if (!r.ok) setError(r.error);
    } finally { setBusy(false); }
  }

  if (!signedIn) return <p className="field__hint">{t('tour.signIn')}</p>;
  if (open) {
    return (
      <div className="tour-panel">
        <button type="button" className="btn btn--ghost btn--small" onClick={() => { setOpen(null); setView(null); }}>← {t('tour.all')}</button>
        {error && <p className="club__error" role="alert">{t(`tour.err.${error}`)}</p>}
        {view
          ? <TournamentPage view={view} busy={busy} onPlay={() => onPlay(view.code)}
              onJoin={() => void run(joinTournament(base, view.code))}
              onLeave={() => void run(leaveTournament(base, view.code))}
              onStart={() => void run(startTournament(base, view.code))} />
          : <p className="stats-msg">{t('net.connecting')}…</p>}
      </div>
    );
  }
  return (
    <div className="tour-panel">
      <p className="field__hint">{t('tour.intro')}</p>
      {error && <p className="club__error" role="alert">{t(`tour.err.${error}`)}</p>}
      <form className="club__form" onSubmit={(e) => { e.preventDefault(); const c = normalizeTournamentCode(code); if (c) void run(joinTournament(base, c)); }}>
        <span className="season-panel__label">{t('tour.joinTitle')}</span>
        <div className="club__row">
          <input className="input club__code-input" value={code} maxLength={6} placeholder="ABC234" aria-label={t('tour.code')}
            onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button type="submit" className="btn btn--primary btn--small" disabled={busy || !normalizeTournamentCode(code)}>{t('tour.join')}</button>
        </div>
      </form>
      {list ? <TournamentList list={list} onOpen={setOpen} /> : <p className="stats-msg">{t('net.connecting')}…</p>}
      <TournamentCreate busy={busy} onCreate={(g, n, v) => void run(createTournament(base, g, n, v))} />
    </div>
  );
}
