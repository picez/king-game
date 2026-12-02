// ---------------------------------------------------------------------------
// Winner celebration (Stage 13.7) — a short, premium finish-screen flourish.
//
// PURE, decorative UI: it decides NOTHING about rules/state, only reacts to a
// `kind` handed down by each game's finished screen. It renders a gold radial
// shimmer + a soft frame glow + a few card-spark glints for the WINNER / winning
// team; draw / fool / loss get NO winner-only effects (a calm state — the screen
// keeps its own neutral title/emoji). Everything is CSS-only (see winner.css):
// pointer-events:none decorative layers, a ~1.5s one-shot intro that settles to a
// static hold (no infinite loops), and it respects the animation-intensity store
// via `<html data-motion-effective>` (reduced = opacity-only, off = static state).
//
// Winner NAMES / TEAM labels / scores are already rendered by the host screens, so
// this layer never duplicates that text — it is purely the visual celebration.
// (Stage 15.4 removed the finish SOUND that briefly lived here — sound is now
// alert-only, not a decorative finish flourish. See src/audio/useSoundAlerts.ts.)
//
// Stage 46.1 — level-reward looks. When the VIEWER wins and wears a victory effect
// (looks.winEffect), a one-shot canvas effect (WinEffectCanvas) plays on top of the
// gold shimmer: full motion animates ~3.8s, reduced shows one still frame that fades,
// off adds nothing. A worn victory TUNE is the owner's explicit OPT-IN exception to
// "alert-only": it plays once per finish, only with sound switched on (winTunes.ts).
// ---------------------------------------------------------------------------

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMyLooks } from '../../progress/myLooksStore';
import { claimWinTune, playWinTune, winTuneToPlay } from '../../audio/winTunes';
import { getSoundPreference } from '../../audio/soundPreferenceStore';
import { getEffectiveMotion } from './motionPreferenceStore';
import WinEffectCanvas from './WinEffectCanvas';
import { isWinEffectId, type WinEffectId } from './winEffects';

/** Result kinds a finished screen can hand down (viewer-centric where relevant). */
export type CelebrationKind = 'win' | 'teamWin' | 'draw' | 'fool' | 'loss';

/** Only an outright winner / winning team triggers the gold celebration. */
export function isCelebratoryKind(kind: CelebrationKind): boolean {
  return kind === 'win' || kind === 'teamWin';
}

interface Props {
  /** The result from the (viewer's) perspective. */
  kind: CelebrationKind;
  /** Mount the effect (default true). Draw/fool/loss render nothing regardless. */
  visible?: boolean;
  /** Identifies this finish so the victory tune plays once per result, not per remount. */
  resultKey?: string;
}

/** The worn victory effect to show for this finish, or null (not a win / none worn / motion off). */
export function winEffectToShow(won: boolean, effect: string | null | undefined, motion: string): WinEffectId | null {
  if (!won || motion === 'off') return null;
  return isWinEffectId(effect) ? effect : null;
}

export default function WinnerCelebration({ kind, visible = true, resultKey }: Props) {
  const looks = useMyLooks();
  const won = visible && isCelebratoryKind(kind);
  // Read once per mount: the effect is a one-shot, a later settings change needn't restart it.
  const [fx, setFx] = useState(() => {
    const id = winEffectToShow(won, looks.winEffect, getEffectiveMotion());
    return id ? { id, motion: getEffectiveMotion() === 'full' ? 'full' as const : 'reduced' as const } : null;
  });

  useEffect(() => {
    if (!won) return;
    const tune = winTuneToPlay({
      viewerWon: won, tune: looks.winTune, pref: getSoundPreference(),
      hidden: typeof document !== 'undefined' && document.hidden === true,
    });
    if (tune && claimWinTune(resultKey, Date.now())) playWinTune(tune);
    // Only on the finish itself: equipping a tune later must not start music here.
  }, [won, resultKey]);

  if (!won) return null;
  return (
    <div className={`winner-celebration winner-celebration--${kind}`} aria-hidden="true">
      {fx && typeof document !== 'undefined' && createPortal(
        <WinEffectCanvas id={fx.id} motion={fx.motion} onDone={() => setFx(null)} />, document.body)}
      <span className="winner-celebration__shimmer" />
      <span className="winner-celebration__glow" />
      <span className="winner-celebration__glint winner-celebration__glint--1">✦</span>
      <span className="winner-celebration__glint winner-celebration__glint--2">✦</span>
      <span className="winner-celebration__glint winner-celebration__glint--3">✧</span>
      <span className="winner-celebration__glint winner-celebration__glint--4">✧</span>
    </div>
  );
}
