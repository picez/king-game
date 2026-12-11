// Admin watch screen (Stage 48): one live room the admin takes NO part in, with every
// hand face up, the piles, the trick, the per-seat numbers and the move log. Polls
// GET /api/admin/live/:code/watch every 1.5 s, fetching only the moves it has not seen.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AdminApiError, api, errorText, GAME_LABEL } from './adminApi';
import { go } from './AdminApp';
import type { AdminWatchMove, AdminWatchRoom } from '../net/admin';
import WatchTable from './WatchTable';
import { buildWatchModel, cardsInHands, cardText, isRed, moveText, type WCard, type WCardRow } from './watchView';

const POLL_MS = 1500;
const KEEP_MOVES = 400;
const BIG_PILE = 16;

function Cards({ cards }: { cards: WCard[] }) {
  if (cards.length === 0) return <span className="adm-muted">—</span>;
  return (
    <span className="adm-cards">
      {cards.map((c, i) => (
        <span key={c.id ?? i} className={`adm-pc${isRed(c) ? ' adm-pc--red' : ''}${c.joker ? ' adm-pc--joker' : ''}`}>{cardText(c)}</span>
      ))}
    </span>
  );
}

function Pile({ row }: { row: WCardRow }) {
  if (row.cards.length <= BIG_PILE) return <div className="adm-watch__row"><b>{row.label}</b> <Cards cards={row.cards} /></div>;
  return (
    <details className="adm-watch__row">
      <summary><b>{row.label}</b> <span className="adm-muted">({row.cards.length} карт — показати)</span></summary>
      <Cards cards={row.cards} />
    </details>
  );
}

const played = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function Watch({ code }: { code: string }) {
  const [view, setView] = useState<AdminWatchRoom | null>(null);
  const [moves, setMoves] = useState<(AdminWatchMove | { deal: number })[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const [paused, setPaused] = useState(false);
  const seq = useRef(0);
  const handCards = useRef(0);
  const [now, setNow] = useState(Date.now());
  // (Stage 53.3) The real table is the default view; "Деталі" is the all-cards text view.
  const [mode, setMode] = useState<'table' | 'text'>('table');
  const [seat, setSeat] = useState(0);
  const [follow, setFollow] = useState(true);
  const [logOpen, setLogOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    seq.current = 0; handCards.current = 0;
    setView(null); setMoves([]); setError(null); setStopped(false);
    const tick = async () => {
      try {
        const v = await api<AdminWatchRoom>(`/live/${encodeURIComponent(code)}/watch?after=${seq.current}`);
        if (!alive) return;
        const model = buildWatchModel(v.state, v.seats, v.actingSeat);
        const held = cardsInHands(model);
        const newDeal = seq.current > 0 && held > handCards.current + 2;
        handCards.current = held;
        seq.current = v.seq;
        setView(v);
        setError(null);
        if (v.moves.length || newDeal) {
          setMoves((old) => {
            const next = [...old, ...v.moves, ...(newDeal ? [{ deal: Date.now() }] : [])];
            return next.slice(-KEEP_MOVES);
          });
        }
      } catch (e) {
        if (!alive) return;
        setError(errorText(e));
        if (e instanceof AdminApiError && (e.status === 403 || e.status === 404)) { setStopped(true); return; }
      }
      if (alive) timer = setTimeout(() => { void tick(); }, POLL_MS);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    void tick();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; if (timer) clearTimeout(timer); clearInterval(clock); };
  }, [code]);

  const model = useMemo(() => view && buildWatchModel(view.state, view.seats, view.actingSeat), [view]);
  const nameOf = (seat: number) => view?.seats.find((s) => s.seat === seat)?.name ?? `місце ${seat + 1}`;
  const log = paused ? null : [...moves].reverse();
  // Follow the turn: the table shows the eyes of whoever must act (kept on a public screen).
  const shownSeat = follow && view?.actingSeat != null ? view.actingSeat : seat;

  if (mode === 'table' && view?.started) {
    return (
      <div className="adm-tablewatch" role="region" aria-label={`Стіл ${code}`}>
        <div className="adm-tablewatch__bar">
          <button type="button" className="adm-btn" onClick={() => go('live')}>← Кімнати</button>
          <b><code>{code}</code> · {GAME_LABEL[view.gameType] ?? view.gameType}</b>
          {view.matchStartedAt && <span className="adm-muted">⏱ {played(now - view.matchStartedAt)}</span>}
          <span className="adm-tablewatch__seats" role="group" aria-label="Очима гравця">
            {view.seats.map((s) => (
              <button key={s.seat} type="button"
                className={`adm-btn${shownSeat === s.seat ? ' adm-btn--on' : ''}`}
                aria-pressed={shownSeat === s.seat}
                onClick={() => { setSeat(s.seat); setFollow(false); }}>
                {view.actingSeat === s.seat ? '▶ ' : ''}{s.type === 'ai' ? '🤖' : s.connected ? '🟢' : '⚪'} {s.name}
              </button>
            ))}
          </span>
          <label className="adm-tablewatch__follow">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Слідувати за ходом
          </label>
          <button type="button" className={`adm-btn${logOpen ? ' adm-btn--on' : ''}`} onClick={() => setLogOpen((o) => !o)}>
            📜 Ходи ({moves.filter((x) => 'seq' in x).length})
          </button>
          <button type="button" className="adm-btn" onClick={() => setMode('text')}>📋 Деталі</button>
          {error && <span className="adm-err">{error}{stopped && ' Спостереження зупинено.'}</span>}
        </div>
        <div className="adm-tablewatch__body">
          <WatchTable view={view} seat={shownSeat} />
          {logOpen && (
            <ol className="adm-tablewatch__log adm-watch__moves" reversed>
              {[...moves].reverse().slice(0, 60).map((x, i) => 'deal' in x
                ? <li key={`d${x.deal}${i}`} className="adm-watch__deal">— нова роздача —</li>
                : <li key={x.seq}><span className="adm-muted">{new Date(x.at).toLocaleTimeString('uk-UA')}</span> {moveText(x, nameOf)}</li>)}
            </ol>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="adm-card adm-watch">
      <div className="adm-row adm-row--between">
        <h2>👁 Спостереження · <code>{code}</code>{view && ` · ${GAME_LABEL[view.gameType] ?? view.gameType}`}</h2>
        <span className="adm-row">
          {view?.started && <button type="button" className="adm-btn" onClick={() => setMode('table')}>🎴 За столом</button>}
          <button type="button" className="adm-btn" onClick={() => go('live')}>← До кімнат</button>
        </span>
      </div>
      <p className="adm-muted">
        Видно всі карти. Гравці цього не бачать і нічого не отримують; спостерігати можна лише гру,
        у якій ваш акаунт не бере участі. Кожне відкриття записується в журнал дій.
        {view?.matchStartedAt && ` · ⏱ ${played(now - view.matchStartedAt)}`}
        {view && view.spectators > 0 && ` · глядачів: ${view.spectators}`}
      </p>
      {error && <p className="adm-err">{error}{stopped && ' Спостереження зупинено.'}</p>}
      {!view && !error && <p className="adm-muted">Завантаження…</p>}
      {view && !view.started && <p className="adm-muted">Кімната ще в лобі — гра не почалася.</p>}

      {model && (
        <>
          <div className="adm-watch__seats">
            {model.seats.map((s) => (
              <div key={s.seat} className={`adm-watch__seat${s.acting ? ' adm-watch__seat--acting' : ''}`}>
                <div className="adm-watch__name">
                  {s.type === 'ai' ? '🤖' : s.connected ? '🟢' : '⚪'} {s.seat + 1}. {s.userId
                    ? <a href="#" onClick={(e) => { e.preventDefault(); go('users', s.userId!); }}>{s.name}</a>
                    : s.name}
                  {s.acting && <span className="adm-pill adm-pill--on">ходить</span>}
                </div>
                <div className="adm-watch__row"><b>Рука ({s.hand?.length ?? 0})</b> <Cards cards={s.hand ?? []} /></div>
                {s.extras.map((x) => <div key={x.label} className="adm-watch__row"><b>{x.label}</b> <Cards cards={x.cards} /></div>)}
                {s.numbers.length > 0 && (
                  <div className="adm-watch__nums">
                    {s.numbers.map((x) => <span key={x.label}><span className="adm-muted">{x.label}</span> {x.value}</span>)}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="adm-watch__table">
            {model.tricks.map((t) => (
              <div key={t.label} className="adm-watch__row">
                <b>{t.label}</b>{' '}
                {t.plays.length === 0 ? <span className="adm-muted">—</span> : t.plays.map((p, i) => (
                  <span key={i} className="adm-watch__play"><span className="adm-muted">{p.seat === null ? '?' : nameOf(p.seat)}</span> <Cards cards={[p.card]} /></span>
                ))}
              </div>
            ))}
            {model.pairs.length > 0 && (
              <div className="adm-watch__row"><b>Стіл</b>{' '}
                {model.pairs.map((p, i) => <span key={i} className="adm-watch__play"><Cards cards={[p.attack]} /> ⇢ {p.defense ? <Cards cards={[p.defense]} /> : <span className="adm-muted">…</span>}</span>)}
              </div>
            )}
            {model.melds.map((m, i) => (
              <div key={`${m.label}${i}`} className="adm-watch__row"><b>{m.label}{m.owner !== null ? ` · ${nameOf(m.owner)}` : ''}</b> <Cards cards={m.cards} /></div>
            ))}
            {model.piles.map((p) => <Pile key={p.label} row={p} />)}
          </div>

          <details className="adm-watch__facts">
            <summary>Усі параметри стану ({model.facts.length})</summary>
            <div className="adm-watch__nums">
              {model.facts.map((f) => <span key={f.label}><span className="adm-muted">{f.label}</span> {f.value}</span>)}
            </div>
          </details>
        </>
      )}

      {view && (
        <div className="adm-watch__log">
          <div className="adm-row adm-row--between">
            <h3>Ходи ({moves.filter((x) => 'seq' in x).length})</h3>
            <button type="button" className="adm-btn" onClick={() => setPaused((p) => !p)}>{paused ? '▶ Показати' : '⏸ Сховати'}</button>
          </div>
          {log && (
            <ol className="adm-watch__moves" reversed>
              {log.map((x, i) => 'deal' in x
                ? <li key={`d${x.deal}${i}`} className="adm-watch__deal">— нова роздача —</li>
                : <li key={x.seq}><span className="adm-muted">{new Date(x.at).toLocaleTimeString('uk-UA')}</span> {moveText(x, nameOf)}</li>)}
            </ol>
          )}
        </div>
      )}

      {view && (
        <details className="adm-watch__raw">
          <summary>Повний стан (JSON)</summary>
          <pre>{JSON.stringify(view.state, null, 1)}</pre>
        </details>
      )}
    </section>
  );
}
