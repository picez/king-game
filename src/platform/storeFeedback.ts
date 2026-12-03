// ---------------------------------------------------------------------------
// Play review prompt after wins + Play in-app (flexible) updates (Stage 52.4). App only;
// every entry point is a no-op on the website.
// ---------------------------------------------------------------------------
import { isNativeApp, nativePlugin } from './native';

export const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_PROMPT_AT_WINS = 3;
const WINS_BETWEEN_PROMPTS = 20;
const MIN_GAP_MS = 30 * DAY_MS;
const KEY = 'cardMajlis.reviewPrompt';
const LAST_GAME_KEY = 'cardMajlis.reviewLastGame';

export interface ReviewState { wins: number; nextAtWins: number; lastPromptAt: number }
export const initialReviewState = (): ReviewState => ({ wins: 0, nextAtWins: FIRST_PROMPT_AT_WINS, lastPromptAt: 0 });

/** Pure: register one more win and say whether the review prompt is due now. */
export function decideReview(prev: ReviewState, now: number): { state: ReviewState; prompt: boolean } {
  const wins = prev.wins + 1;
  const due = wins >= prev.nextAtWins && now - prev.lastPromptAt >= MIN_GAP_MS;
  if (!due) return { state: { ...prev, wins }, prompt: false };
  return { state: { wins, nextAtWins: wins + WINS_BETWEEN_PROMPTS, lastPromptAt: now }, prompt: true };
}

interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void }
interface ReviewDeps { storage?: Store | null; now?: () => number }

function defaultStorage(): Store | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

function load(storage: Store): ReviewState {
  try {
    const p = JSON.parse(storage.getItem(KEY) ?? 'null') as Partial<ReviewState> | null;
    if (p && Number.isFinite(p.wins) && Number.isFinite(p.nextAtWins) && Number.isFinite(p.lastPromptAt)) return p as ReviewState;
  } catch { /* corrupt → start over */ }
  return initialReviewState();
}

/**
 * The local player won a finished game (called once its result screen is up, so never
 * mid-game). `gameKey` dedupes re-renders/remounts of the same result.
 */
export async function noteWin(gameKey: string, deps: ReviewDeps = {}): Promise<void> {
  if (!isNativeApp()) return;
  const storage = deps.storage === undefined ? defaultStorage() : deps.storage;
  if (!storage) return;
  try {
    if (storage.getItem(LAST_GAME_KEY) === gameKey) return;
    storage.setItem(LAST_GAME_KEY, gameKey);
    const { state, prompt } = decideReview(load(storage), (deps.now ?? Date.now)());
    storage.setItem(KEY, JSON.stringify(state));
    if (prompt) await nativePlugin<{ requestReview(): Promise<void> }>('InAppReview')?.requestReview();
  } catch { /* never disturb the result screen */ }
}

// --- In-app updates (flexible only; forced updates stay with the 426 gate) -------------

// Numeric values of @capawesome/capacitor-app-update enums (web code cannot import the package).
const UPDATE_AVAILABLE = 2;
const STATUS_DOWNLOADED = 11;

interface AppUpdateApi {
  getAppUpdateInfo(): Promise<{ updateAvailability: number; flexibleUpdateAllowed?: boolean; installStatus?: number }>;
  startFlexibleUpdate(): Promise<unknown>;
  completeFlexibleUpdate(): Promise<void>;
  addListener(e: 'onFlexibleUpdateStateChange', f: (s: { installStatus: number }) => void): Promise<{ remove(): void }> | { remove(): void };
}

export interface InAppUpdate { restart(): Promise<void>; dispose(): void }

/** Checks for a Play update on app start; calls `onReady` once a flexible update is downloaded. */
export function startInAppUpdate(onReady: () => void): InAppUpdate {
  const api = isNativeApp() ? nativePlugin<AppUpdateApi>('AppUpdate') : null;
  const restart = async () => { try { await api?.completeFlexibleUpdate(); } catch { /* non-fatal */ } };
  if (!api) return { restart, dispose: () => {} };
  let announced = false;
  let disposed = false;
  let handle: { remove(): void } | null = null;
  const dispose = () => { disposed = true; handle?.remove(); handle = null; };
  const ready = () => { if (!announced) { announced = true; onReady(); } };
  void (async () => {
    try {
      const h = await api.addListener('onFlexibleUpdateStateChange', (s) => { if (!disposed && s.installStatus === STATUS_DOWNLOADED) ready(); });
      if (disposed) { h.remove(); return; }
      handle = h;
      const info = await api.getAppUpdateInfo();
      if (disposed) return;
      if (info.installStatus === STATUS_DOWNLOADED) { ready(); return; }
      if (info.updateAvailability === UPDATE_AVAILABLE && info.flexibleUpdateAllowed) await api.startFlexibleUpdate();
    } catch { /* Play not available (sideload/emulator) — ignore */ }
  })();
  return { restart, dispose };
}
