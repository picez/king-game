// ---------------------------------------------------------------------------
// Victory-look previews for the profile picker (Stage 46.1).
//   <WinEffectPreview id />      — a ~40px thumbnail: a still frame of the effect; it
//                                  plays while hovered (mouse) or once per tap. With
//                                  reduced/off motion it stays a still frame.
//   <WinTunePreviewButton id />  — ▶ plays the tune (cutting any other one), ■ stops it;
//                                  sound off → it still plays on this explicit tap, quietly.
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useI18n } from '../../i18n';
import { isWinTuneId, playWinTune, playingWinTune, stopWinTune, subscribeWinTune } from '../../audio/winTunes';
import { useSoundPreference } from '../../audio/soundPreferenceStore';
import { getEffectiveMotion } from './motionPreferenceStore';
import { paintFrame, prepareCanvas } from './WinEffectCanvas';
import { buildWinEffect, isWinEffectId, type WinEffectScene } from './winEffects';

export function WinEffectPreview({ id, size = 40 }: { id: string; size?: number }) {
  const { t } = useI18n();
  const ref = useRef<HTMLCanvasElement>(null);
  const scene = useRef<{ s: WinEffectScene; ctx: CanvasRenderingContext2D } | null>(null);
  const raf = useRef(0);
  const hovering = useRef(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !isWinEffectId(id)) return;
    // the scene is laid out for a portrait phone, then shown in the square thumbnail
    const ctx = prepareCanvas(canvas, size, size, 3);
    if (!ctx) return;
    const s = buildWinEffect(id, size, size, 7);
    scene.current = { s, ctx };
    paintFrame(ctx, s, size, size, s.posterAt);
    return () => { cancelAnimationFrame(raf.current); scene.current = null; };
  }, [id, size]);

  const play = (loop: boolean) => {
    const cur = scene.current;
    if (!cur || getEffectiveMotion() !== 'full') return;
    cancelAnimationFrame(raf.current);
    let start = -1;
    const tick = (now: number) => {
      if (start < 0) start = now;
      const t = now - start;
      if (t >= cur.s.duration - 400) {
        if (loop && hovering.current) { start = now; } else { paintFrame(cur.ctx, cur.s, size, size, cur.s.posterAt); return; }
      }
      paintFrame(cur.ctx, cur.s, size, size, now - start);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };

  if (!isWinEffectId(id)) return null;
  return (
    <button type="button" className="win-preview" aria-label={t(`level.winEffect.${id}`)}
      title={t(`level.winEffect.${id}`)}
      style={{ ['--win-preview-size' as string]: `${size}px` } as CSSProperties}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') { hovering.current = true; play(true); } }}
      onPointerLeave={() => { hovering.current = false; }}
      onClick={() => play(false)}>
      <canvas ref={ref} aria-hidden="true" />
    </button>
  );
}

export function WinTunePreviewButton({ id }: { id: string }) {
  const { t } = useI18n();
  const pref = useSoundPreference();
  const now = useSyncExternalStore(subscribeWinTune, playingWinTune, () => null);
  if (!isWinTuneId(id)) return null;
  const playing = now === id;
  const name = `${t('level.preview')}: ${t(`level.winTune.${id}`)}`;
  return (
    <button type="button" className="win-tune-btn" aria-pressed={playing}
      aria-label={name} title={name}
      onClick={() => {
        if (playing) { stopWinTune(); return; } // ■ stops it
        // An explicit tap is a request to hear it: with sound off it still plays, quietly.
        // A tune that is already sounding is cut first (one at a time).
        playWinTune(id, { preference: () => (pref === 'off' ? 'subtle' : pref), isHidden: () => false });
      }}>
      <span aria-hidden="true">{playing ? '■' : '▶'}</span>
    </button>
  );
}
