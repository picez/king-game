// Round replay (Stage 57): «📜» in the table's control row opens the deal so far (or
// the previous one) and plays it back frame by frame on the game's REAL table, read-only.
// The frames are the states this client received, so nothing hidden is ever revealed.

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './roundReplay.css';
import { useI18n } from '../../i18n';
import { fmt } from '../../progress/fmt';
import { roomLayoutClass } from '../online/roomLayout';
import { READ_ONLY_TABLE, tableScreen } from '../online/tableScreen';
import { EMPTY_FRAMES, pushFrame, watchableDeals, type Deal, type RoundFrames } from './roundFrames';

/** Records every state of the room; the returned getter reads the latest deals without re-rendering. */
export function useRoundFrames(gameType: string | null | undefined, state: unknown): () => RoundFrames {
  const ref = useRef<RoundFrames>(EMPTY_FRAMES);
  useEffect(() => {
    if (gameType && state) ref.current = pushFrame(ref.current, gameType, state);
  }, [gameType, state]);
  return useCallback(() => ref.current, []);
}

const STEP_MS = 900;

function Player({ gameType, deals, myPlayerId, onClose }: { gameType: string; deals: Deal[]; myPlayerId: string; onClose: () => void }) {
  const { t } = useI18n();
  const [which, setWhich] = useState(0);
  const deal = deals[which];
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const last = deal.frames.length - 1;
  useEffect(() => { setI(0); setPlaying(true); }, [which]);
  useEffect(() => {
    if (!playing) return;
    if (i >= last) { setPlaying(false); return; }
    const id = setTimeout(() => setI((x) => Math.min(last, x + 1)), STEP_MS);
    return () => clearTimeout(id);
  }, [playing, i, last]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const go = (n: number) => { setPlaying(false); setI(Math.max(0, Math.min(last, n))); };

  return (
    <div className="round-replay" role="dialog" aria-modal="true" aria-label={t('replay.title')}>
      <div className="round-replay__bar">
        <button type="button" className="btn btn--ghost btn--small" onClick={onClose}>✕ {t('replay.close')}</button>
        <span className="round-replay__title">📜 {t('replay.title')}</span>
        {deals.length > 1 && (
          <span className="round-replay__deals">
            {deals.map((_, k) => (
              <button key={k} type="button" className={`btn btn--small ${k === which ? 'btn--primary' : 'btn--ghost'}`} onClick={() => setWhich(k)}>
                {t(k === 0 ? 'replay.thisDeal' : 'replay.prevDeal')}
              </button>
            ))}
          </span>
        )}
      </div>
      <div className={`${roomLayoutClass(gameType as Parameters<typeof roomLayoutClass>[0])} round-replay__stage`} {...READ_ONLY_TABLE}>
        <div className="game-stage">{tableScreen(gameType, deal.frames[i], myPlayerId)}</div>
      </div>
      <div className="round-replay__controls">
        <button type="button" className="btn btn--ghost btn--small" onClick={() => go(0)} aria-label={t('replay.first')}>⏮</button>
        <button type="button" className="btn btn--ghost btn--small" onClick={() => go(i - 1)} disabled={i === 0} aria-label={t('replay.prev')}>◀</button>
        <button type="button" className="btn btn--primary btn--small round-replay__play"
          onClick={() => { if (i >= last) setI(0); setPlaying((p) => !p || i >= last); }}
          aria-label={t(playing ? 'replay.pause' : 'replay.play')}>{playing ? '⏸' : '▶'}</button>
        <button type="button" className="btn btn--ghost btn--small" onClick={() => go(i + 1)} disabled={i >= last} aria-label={t('replay.next')}>▶▏</button>
        <input className="round-replay__seek" type="range" min={0} max={last} value={i} onChange={(e) => go(Number(e.target.value))} aria-label={t('replay.seek')} />
        <span className="round-replay__count">{fmt(t('replay.step'), { i: i + 1, n: last + 1 })}</span>
      </div>
    </div>
  );
}

/** The control-row button; renders nothing until a deal has something to show. */
export default function RoundReplayButton({ gameType, frames, myPlayerId }: { gameType: string; frames: () => RoundFrames; myPlayerId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<Deal[] | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return (
    <>
      <button type="button" className="social-fab round-replay-btn" title={t('replay.title')} aria-label={t('replay.title')}
        onClick={() => { const d = watchableDeals(frames()); setOpen(d.length ? d.map((x) => ({ ...x, frames: [...x.frames] })) : []); }}>
        📜
      </button>
      {open && typeof document !== 'undefined' && createPortal(open.length
        ? <Player gameType={gameType} deals={open} myPlayerId={myPlayerId} onClose={close} />
        : (
          <div className="round-replay round-replay--empty" role="dialog" aria-modal="true">
            <p>{t('replay.empty')}</p>
            <button type="button" className="btn btn--primary" onClick={close}>{t('replay.close')}</button>
          </div>
        ), document.body)}
    </>
  );
}
