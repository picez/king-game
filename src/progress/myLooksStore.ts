// ---------------------------------------------------------------------------
// The looks the signed-in player wears (Stage 46.1) — one tiny external store so any
// screen (table felt, card backs, the finish screen, card trails) can follow them without
// prop drilling. Hydrated from GET /api/me/level by the menu and updated when the player
// changes a look; cached in localStorage so a reload or a direct room link keeps them.
// The SERVER already filtered them by level; the cache is re-filtered on read anyway.
// ---------------------------------------------------------------------------
import { useSyncExternalStore } from 'react';
import { allowedLooks, NO_LOOKS, type Looks } from './levels';
import { armWinTuneUnlock } from '../audio/winTuneAudio';

const KEY = 'cardmajlis.myLooks.v1';
let current: Looks = load();
const listeners = new Set<() => void>();
// A worn victory tune needs the audio unlocked by a tap BEFORE the finish screen (winTuneAudio.ts).
const armTune = (l: Looks) => { if (l.winTune) armWinTuneUnlock(); };
armTune(current);

function load(): Looks {
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null') as { level?: number; looks?: unknown } | null;
    return raw && typeof raw.level === 'number' ? allowedLooks(raw.looks, raw.level) : NO_LOOKS;
  } catch { return NO_LOOKS; }
}

export function getMyLooks(): Looks { return current; }

/** `level` is the account level the looks were checked against (null = signed out). */
export function setMyLooks(looks: Looks | null, level: number | null): void {
  const next = looks && level ? allowedLooks(looks, level) : NO_LOOKS;
  try {
    if (looks && level) globalThis.localStorage?.setItem(KEY, JSON.stringify({ level, looks: next }));
    else globalThis.localStorage?.removeItem(KEY);
  } catch { /* private mode */ }
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  armTune(next);
  listeners.forEach((l) => l());
}

export function subscribeMyLooks(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useMyLooks(): Looks {
  return useSyncExternalStore(subscribeMyLooks, getMyLooks, getMyLooks);
}
