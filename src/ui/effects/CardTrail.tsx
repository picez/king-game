// ---------------------------------------------------------------------------
// Card trails (Stage 46.1) — a short flourish where the VIEWER's own card leaves
// their hand. Cosmetic level reward (`looks.trail`), only on the viewer's screen.
//
// <CardTrailLayer/> is mounted ONCE in App. It needs no per-game wiring: a
// capture-phase pointer listener arms on a tap of an enabled card in the shared
// HandReorderTray (the only place the viewer's hand is drawn), and a short-lived
// MutationObserver fires when that card leaves the hand (see cardTrailLogic.ts).
// The effects are DOM particles animated with transform/opacity only, removed
// after ~0.9s. `<html data-motion-effective>`: reduced → a soft glow, off → none.
// ---------------------------------------------------------------------------
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { useI18n } from '../../i18n';
import { useMyLooks } from '../../progress/myLooksStore';
import type { EffectiveMotion } from '../components/motionPref';
import {
  detectPlayedCard, isTrailId, PLAY_WINDOW_MS, trailMode,
  type ArmedPlay, type TrailId,
} from './cardTrailLogic';
import './cardTrail.css';

const SLOT_SELECTOR = '.hand-reorder__slot[data-card-id]';
const TAP_SLOP = 10; // px — a press that moved further was a hand reorder, not a tap
const BURST_MS = 900;
const MAX_BURSTS = 3;

function effectiveMotion(): EffectiveMotion {
  const v = typeof document !== 'undefined' ? document.documentElement.dataset.motionEffective : undefined;
  return v === 'off' || v === 'reduced' ? v : 'full';
}

function handIds(): string[] {
  return [...document.querySelectorAll<HTMLElement>(SLOT_SELECTOR)].map((el) => el.dataset.cardId ?? '');
}

function centreOf(el: Element): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// ---- particles ----------------------------------------------------------------

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** A tiny deterministic PRNG so each burst varies but tests/screens are stable. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function Particles({ id, seed }: { id: TrailId; seed: number }) {
  const r = rng(seed);
  const parts: ReactElement[] = [];
  if (id === 'sparkle') {
    parts.push(<i key="f" className="ct-flash" />, <i key="r" className="ct-ring" />);
    const n = 11;
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * Math.PI * 2 + r() * 0.5;
      const d = 34 + r() * 30;
      parts.push(<i key={k} className="ct-glint" style={{
        '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d - 8}px`,
        '--s': (0.55 + r() * 0.75).toFixed(2), '--rot': `${Math.round(90 + r() * 180)}deg`,
        '--delay': `${Math.round(r() * 90)}ms`,
      } as Vars} />);
    }
  } else if (id === 'flame') {
    parts.push(<i key="g" className="ct-heat" />);
    for (let k = 0; k < 9; k += 1) {
      const x = (r() - 0.5) * 34;
      parts.push(<i key={k} className="ct-wisp" style={{
        '--x0': `${x}px`, '--dx': `${x * 0.4 + (r() - 0.5) * 22}px`, '--dy': `${-(52 + r() * 46)}px`,
        '--s': (0.7 + r() * 0.6).toFixed(2), '--delay': `${Math.round(k * 35 + r() * 40)}ms`,
        '--dur': `${Math.round(560 + r() * 200)}ms`,
      } as Vars} />);
    }
    for (let k = 0; k < 7; k += 1) {
      parts.push(<i key={`e${k}`} className="ct-ember" style={{
        '--x0': `${(r() - 0.5) * 30}px`, '--dx': `${(r() - 0.5) * 50}px`, '--dy': `${-(70 + r() * 60)}px`,
        '--delay': `${Math.round(80 + r() * 260)}ms`,
      } as Vars} />);
    }
  } else if (id === 'stardust') {
    parts.push(<i key="h" className="ct-comet" />);
    const n = 22;
    for (let k = 0; k < n; k += 1) {
      const t = k / (n - 1); // position along the comet's path (0 = card, 1 = top)
      parts.push(<i key={k} className={`ct-mote ct-mote--h${k % 3}`} style={{
        // Same curve as .ct-comet's keyframes: up 130px, bowing right then back.
        '--x0': `${Math.sin(t * Math.PI) * 22 + (r() - 0.5) * 12}px`, '--y0': `${-t * 130 + (r() - 0.5) * 8}px`,
        '--dx': `${(r() - 0.5) * 14}px`, '--dy': `${8 + r() * 14}px`,
        '--s': (0.45 + r() * 0.85).toFixed(2),
        '--delay': `${Math.round(t * 460)}ms`,
      } as Vars} />);
    }
  } else {
    parts.push(<i key="f" className="ct-zap-flash" />);
    const bolts = 4;
    for (let k = 0; k < bolts; k += 1) {
      const deg = -90 + (k - (bolts - 1) / 2) * 34 + (r() - 0.5) * 14;
      let pts = '0,0';
      let x = 0;
      for (let j = 1; j <= 7; j += 1) { x = x * 0.3 + (j % 2 ? 1 : -1) * (2 + r() * 5); pts += ` ${x.toFixed(1)},${(-j * 7.8 - r() * 2).toFixed(1)}`; }
      parts.push(
        <svg key={k} className="ct-bolt" viewBox="-14 -58 28 60" width="28" height="60"
          style={{ '--rot': `${deg + 90}deg`, '--delay': `${Math.round(k * 45)}ms` } as Vars} aria-hidden="true">
          <polyline className="ct-bolt__glow" points={pts} />
          <polyline className="ct-bolt__core" points={pts} />
        </svg>,
      );
    }
    for (let k = 0; k < 6; k += 1) {
      const a = r() * Math.PI * 2;
      const d = 24 + r() * 26;
      parts.push(<i key={`s${k}`} className="ct-spark" style={{
        '--dx': `${Math.cos(a) * d}px`, '--dy': `${Math.sin(a) * d}px`, '--delay': `${Math.round(60 + r() * 160)}ms`,
      } as Vars} />);
    }
  }
  return <>{parts}</>;
}

/** One burst at (x, y) inside a positioned parent. `scale` shrinks it for previews. */
export function TrailBurst({ id, mode, x, y, seed, scale = 1 }: {
  id: TrailId; mode: 'full' | 'reduced'; x: number; y: number; seed: number; scale?: number;
}) {
  return (
    <span className={`ct-burst ct-burst--${id} ct-burst--${mode}`} aria-hidden="true"
      style={{ left: x, top: y, '--scale': scale } as Vars}>
      {mode === 'reduced' ? <i className="ct-soft" /> : <Particles id={id} seed={seed} />}
    </span>
  );
}

interface Burst { key: number; id: TrailId; mode: 'full' | 'reduced'; x: number; y: number }

/** Mount once at app level. Draws the worn trail when the viewer plays a card. */
export default function CardTrailLayer() {
  const looks = useMyLooks();
  const trail = isTrailId(looks.trail) ? looks.trail : null;
  const [bursts, setBursts] = useState<Burst[]>([]);
  const keyRef = useRef(0);

  useEffect(() => {
    if (!trail || typeof document === 'undefined') return undefined;
    let armed: ArmedPlay | null = null;
    let down: { x: number; y: number } | null = null;
    let observer: MutationObserver | null = null;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const disarm = () => {
      armed = null;
      observer?.disconnect();
      observer = null;
      clearTimeout(expiry);
    };
    const fire = (a: ArmedPlay) => {
      disarm();
      const mode = trailMode(trail, effectiveMotion());
      if (!mode) return;
      keyRef.current += 1;
      const b: Burst = { key: keyRef.current, id: trail, mode, x: a.x, y: a.y };
      setBursts((cur) => [...cur.slice(-(MAX_BURSTS - 1)), b]);
      const t = setTimeout(() => {
        timers.delete(t);
        setBursts((cur) => cur.filter((c) => c.key !== b.key));
      }, BURST_MS);
      timers.add(t);
    };
    const check = () => { if (armed && detectPlayedCard(armed, handIds(), Date.now())) fire(armed); };
    const keepAlive = () => {
      clearTimeout(expiry);
      expiry = setTimeout(disarm, PLAY_WINDOW_MS + 50);
      if (!observer) {
        observer = new MutationObserver(check);
        observer.observe(document.body, { childList: true, subtree: true });
      }
    };

    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      const moved = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP : false;
      down = null;
      const slot = (e.target as Element | null)?.closest?.(SLOT_SELECTOR) as HTMLElement | null;
      if (slot) {
        // A drag is only a reorder; a tap on a disabled (unplayable) card plays nothing.
        if (moved || slot.querySelector('.card[disabled]')) { disarm(); return; }
        const { x, y } = centreOf(slot.querySelector('.card') ?? slot);
        armed = { id: slot.dataset.cardId ?? '', x, y, at: Date.now(), handIds: handIds() };
        keepAlive();
      } else if (armed) {
        // A later button (51's Discard) still belongs to the same play: refresh the
        // window and re-anchor on the card in case the hand moved (a selected card lifts).
        armed = { ...armed, at: Date.now() };
        const el = document.querySelector(`${SLOT_SELECTOR}[data-card-id="${CSS.escape(armed.id)}"] .card`);
        if (el) Object.assign(armed, centreOf(el));
        keepAlive();
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      disarm();
      timers.forEach(clearTimeout);
      setBursts([]);
    };
  }, [trail]);

  if (bursts.length === 0) return null;
  return (
    <div className="card-trail-layer" aria-hidden="true">
      {bursts.map((b) => <TrailBurst key={b.key} id={b.id} mode={b.mode} x={b.x} y={b.y} seed={b.key * 7919} />)}
    </div>
  );
}

/** ~40px preview for the profile look picker; plays on hover / tap. */
export function TrailPreview({ id, size = 40 }: { id: string; size?: number }) {
  const { t } = useI18n();
  const [play, setPlay] = useState<{ key: number; mode: 'full' | 'reduced' } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!isTrailId(id)) return null;
  const start = () => {
    const mode = trailMode(id, effectiveMotion());
    if (!mode) return;
    clearTimeout(timer.current);
    setPlay({ key: Date.now(), mode });
    timer.current = setTimeout(() => setPlay(null), BURST_MS);
  };
  return (
    <span className={`ct-preview ct-preview--${id}`} role="img" aria-label={t(`level.trail.${id}`)}
      style={{ width: size, height: size }} onPointerEnter={start} onClick={start}>
      <i className="ct-preview__card" />
      {play && <TrailBurst key={play.key} id={id} mode={play.mode} x={size / 2} y={size * 0.62}
        seed={play.key} scale={size / 110} />}
    </span>
  );
}
