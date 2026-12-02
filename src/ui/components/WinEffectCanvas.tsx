// ---------------------------------------------------------------------------
// WinEffectCanvas (Stage 46.1) — runs one victory effect (winEffects.ts) on a single
// canvas. Full motion: a requestAnimationFrame loop for the scene's ~3.8s, then the
// loop stops and `onDone` unmounts it. Reduced motion: ONE still frame that fades
// in and out (CSS opacity only). Off: the caller renders nothing.
// The canvas is decorative: pointer-events:none, aria-hidden.
// ---------------------------------------------------------------------------

import { useEffect, useRef } from 'react';
import { buildWinEffect, effectAlpha, type WinEffectId, type WinEffectScene } from './winEffects';

/** Size the canvas backing store for the device (DPR capped: low-end phones stay cheap). */
export function prepareCanvas(canvas: HTMLCanvasElement, w: number, h: number, maxDpr = 2): CanvasRenderingContext2D | null {
  const dpr = Math.min(maxDpr, Math.max(1, globalThis.devicePixelRatio || 1));
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** Paint frame `t` of `scene` (clears first). */
export function paintFrame(ctx: CanvasRenderingContext2D, scene: WinEffectScene, w: number, h: number, t: number): void {
  ctx.clearRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  scene.draw(ctx, t);
}

interface Props {
  id: WinEffectId;
  /** 'full' animates; 'reduced' shows one calm still frame. */
  motion: 'full' | 'reduced';
  onDone?: () => void;
}

/** A full-viewport, one-shot run of the effect. */
export default function WinEffectCanvas({ id, motion, onDone }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const w = window.innerWidth, h = window.innerHeight;
    const ctx = prepareCanvas(canvas, w, h);
    if (!ctx) { done.current?.(); return; }
    const scene = buildWinEffect(id, w, h);
    if (motion === 'reduced') {
      paintFrame(ctx, scene, w, h, scene.posterAt);
      return; // the CSS fade ends it (onAnimationEnd)
    }
    let raf = 0;
    let start = -1;
    const tick = (now: number) => {
      if (start < 0) start = now;
      const t = now - start;
      if (t >= scene.duration) { ctx.clearRect(0, 0, w, h); done.current?.(); return; }
      paintFrame(ctx, scene, w, h, t);
      canvas.style.opacity = String(effectAlpha(t, scene.duration)); // the fade is a compositor-only change
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [id, motion]);

  return (
    <canvas ref={ref} aria-hidden="true"
      className={`win-fx win-fx--${id} ${motion === 'reduced' ? 'win-fx--still' : ''}`}
      onAnimationEnd={motion === 'reduced' ? () => done.current?.() : undefined} />
  );
}
