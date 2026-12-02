// ---------------------------------------------------------------------------
// The worn table felt (Stage 46.1). A felt a profile level opened and the player
// wears (myLooksStore `looks.felt`) is stamped as <html data-felt="<id>">; the
// tokens live in src/styles/felt.css (imported here, so one import of this module
// from main.tsx wires both). No felt (null / unknown) → the attribute is removed
// and the theme's own felt applies again. Purely local + visual, like the card back.
// ---------------------------------------------------------------------------
import '../../styles/felt.css';
import { getMyLooks, subscribeMyLooks } from '../../progress/myLooksStore';

export type LevelFelt = 'burgundy' | 'ocean' | 'emerald' | 'onyx' | 'royal';
/** Must match the `felt` rewards in src/progress/levels.ts (guarded by a test). */
export const LEVEL_FELTS: readonly LevelFelt[] = ['burgundy', 'ocean', 'emerald', 'onyx', 'royal'];

export function isLevelFelt(v: unknown): v is LevelFelt {
  return (LEVEL_FELTS as readonly unknown[]).includes(v);
}

/** Reflect a worn felt (or none) on <html>. */
export function applyFelt(felt: string | null | undefined): void {
  const el = typeof document !== 'undefined' ? document.documentElement : null;
  if (!el) return;
  if (isLevelFelt(felt)) el.dataset.felt = felt;
  else delete el.dataset.felt;
}

applyFelt(getMyLooks().felt); // at first import
subscribeMyLooks(() => applyFelt(getMyLooks().felt));
