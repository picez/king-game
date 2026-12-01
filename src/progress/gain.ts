// The "XP for this match" card of the end screen (Stage 45): an external store that
// OnlineGame feeds and MatchResult reads, so the seven finished screens stay untouched.

import { useSyncExternalStore } from 'react';
import { fetchMyLevel } from './levelApi';
import type { MyLevel, RecentAward } from './levels';

export interface LevelGain { award: RecentAward; level: MyLevel; /** Level before this device last looked; null = same. */ from: number | null }

/** An award older than this belongs to an earlier match. */
const FRESH_MS = 120_000;
/** The server records a result just after the finish is broadcast; poker pays out first. */
const TRIES_MS = [1200, 2500, 5000, 10_000];
const SEEN_KEY = 'king.level.seen';

/** The award of the match that just finished, or null when it is not stored yet. */
export function freshAward(level: MyLevel, game: string): RecentAward | null {
  return level.recent.find((a) => a.source !== 'solitaire' && a.game === game && a.ageMs <= FRESH_MS) ?? null;
}

/** Remembers the level on this device; returns the older one when it has grown. */
export function noteLevel(level: number, store: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): number | null {
  if (!store) return null;
  try {
    const raw = Number(store.getItem(SEEN_KEY));
    store.setItem(SEEN_KEY, String(level));
    return Number.isInteger(raw) && raw > 0 && raw < level ? raw : null; // first look: nothing to announce
  } catch { return null; }
}
function safeStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

let current: LevelGain | null = null;
let run = 0;
const subs = new Set<() => void>();
const set = (g: LevelGain | null) => { if (g !== current) { current = g; subs.forEach((f) => f()); } };

export function clearGain(): void { run++; set(null); }

/** Look the award up (a few quiet tries); a guest without an account simply gets nothing. */
export async function loadGain(base: string, game: string): Promise<void> {
  const mine = ++run;
  set(null);
  for (const wait of TRIES_MS) {
    await new Promise((r) => setTimeout(r, wait));
    if (mine !== run) return;
    const res = await fetchMyLevel(base);
    if (mine !== run) return;
    if (res.state === 'unauthenticated' || res.state === 'unavailable') return;
    const award = res.state === 'ok' ? freshAward(res.data, game) : null;
    if (res.state === 'ok' && award) { set({ award, level: res.data, from: noteLevel(res.data.level) }); return; }
  }
}

export function useGain(): LevelGain | null {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => current, () => null);
}
