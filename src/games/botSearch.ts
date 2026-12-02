// ---------------------------------------------------------------------------
// Bot difficulty (Stage 46.0) — the shared, game-agnostic part.
//
//   easy   → the normal bot, but now and then a random LEGAL alternative instead
//            (a "mistake"), so a beginner can win;
//   normal → exactly the existing per-game heuristic (unchanged behaviour);
//   hard   → a determinized Monte-Carlo search over the same alternatives.
//
// HARD NEVER PEEKS. It only knows what its seat is allowed to see: the game's own
// `redactStateFor(state, seat)` decides that. Every card the redaction hides is put
// back into ONE pool and re-dealt at random into the same hidden slots (same counts),
// so a sample is a possible world, not the real one. For each candidate move the bot
// plays the rest of the hand with the normal heuristic for everyone, in many sampled
// worlds, and keeps the move with the best average outcome for its own seat/team.
//
// Everything is deterministic: the randomness is seeded from the state itself, so the
// same position always gets the same move (tests, replays, server = client).
// ---------------------------------------------------------------------------

export type BotLevel = 'easy' | 'normal' | 'hard';
export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal', 'hard'];
export const DEFAULT_BOT_LEVEL: BotLevel = 'normal';

/** Anything else (missing, legacy room, garbage) → 'normal' = the old behaviour. */
export function normalizeBotLevel(v: unknown): BotLevel {
  return v === 'easy' || v === 'hard' ? v : 'normal';
}

/** How often an easy bot replaces its move with a random legal one. */
export const EASY_MISTAKE_RATE = 0.4;

export interface SearchSpec<S, A> {
  reducer: (state: S, action: A, ctx?: { rng?: () => number }) => S | null;
  redact: (state: S, seat: number) => S;
  /** The normal heuristic for whoever acts now (also drives public screens), or null. */
  normalAction: (state: S) => A | null;
  /** Legal-looking alternatives to `normal` at the root (validated by the reducer). */
  alternatives: (state: S, seat: number, normal: A) => A[];
  /** Stop the rollout here (end of the hand / round). */
  isRolloutEnd: (state: S) => boolean;
  /** Higher = better for `seat` (own or team score, relative to the others). */
  evaluate: (state: S, seat: number) => number;
}

// ── seeded randomness ───────────────────────────────────────────────────────

/** FNV-1a over a string → 32-bit seed. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function stateSeed(state: unknown, salt = ''): number {
  return hashSeed(salt + JSON.stringify(state));
}

// ── determinization ─────────────────────────────────────────────────────────

const isCardLike = (v: unknown): v is { suit: unknown; rank: unknown } =>
  !!v && typeof v === 'object' && !Array.isArray(v) && 'suit' in v && 'rank' in v;

const sameCard = (a: unknown, b: unknown): boolean =>
  isCardLike(a) && isCardLike(b) && a.suit === b.suit && a.rank === b.rank
  && (a as { id?: unknown }).id === (b as { id?: unknown }).id;

type Slot = { parent: Record<string | number, unknown>; key: string | number };

/** Every card slot of `real` whose value the redacted view does not show. */
function hiddenSlots(real: unknown, seen: unknown, out: Slot[], parent: Slot | null): void {
  if (isCardLike(real)) {
    if (parent && !sameCard(real, seen)) out.push(parent);
    return;
  }
  if (!real || typeof real !== 'object') return;
  const structureDiffers = !seen || typeof seen !== 'object' || Array.isArray(real) !== Array.isArray(seen)
    || (Array.isArray(real) && (seen as unknown[]).length !== real.length);
  for (const key of Object.keys(real)) {
    const child = (real as Record<string, unknown>)[key];
    const k: string | number = Array.isArray(real) ? Number(key) : key;
    const seenChild = structureDiffers ? undefined : (seen as Record<string, unknown>)[key];
    hiddenSlots(child, seenChild, out, { parent: real as Record<string | number, unknown>, key: k });
  }
}

/**
 * A possible world for `seat`: a deep copy of `state` whose hidden cards (per the game's
 * own redaction) are shuffled among the hidden slots. Visible cards never move.
 */
export function determinize<S>(state: S, redacted: S, rng: () => number): S {
  const copy = structuredClone(state);
  const slots: Slot[] = [];
  hiddenSlots(copy, redacted, slots, null);
  const pool = slots.map((s) => s.parent[s.key]);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  slots.forEach((s, i) => { s.parent[s.key] = pool[i]; });
  return copy;
}

// ── the levels ──────────────────────────────────────────────────────────────

/** The root alternatives the reducer accepts (always including `normal` first). */
export function legalAlternatives<S, A>(spec: SearchSpec<S, A>, state: S, seat: number, normal: A): A[] {
  const out: A[] = [normal];
  const seen = new Set([JSON.stringify(normal)]);
  for (const a of spec.alternatives(state, seat, normal)) {
    const key = JSON.stringify(a);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const next = spec.reducer(state, a);
      if (next && next !== state) out.push(a);
    } catch { /* illegal */ }
  }
  return out;
}

export function easyAction<S, A>(spec: SearchSpec<S, A>, state: S, seat: number, normal: A): A {
  const rng = mulberry32(stateSeed(state, 'easy'));
  if (rng() >= EASY_MISTAKE_RATE) return normal;
  const options = legalAlternatives(spec, state, seat, normal);
  return options[Math.floor(rng() * options.length)] ?? normal;
}

export interface HardBudget { samples: number; maxMs: number; maxRolloutSteps: number; }
export const DEFAULT_HARD_BUDGET: HardBudget = { samples: 24, maxMs: 120, maxRolloutSteps: 400 };

function rollout<S, A>(spec: SearchSpec<S, A>, start: S, rng: () => number, maxSteps: number): S {
  let s = start;
  for (let i = 0; i < maxSteps && !spec.isRolloutEnd(s); i++) {
    const a = spec.normalAction(s);
    if (a == null) break;
    const next = spec.reducer(s, a, { rng });
    if (!next || next === s) break;
    s = next;
  }
  return s;
}

/**
 * Monte-Carlo over sampled worlds. Every candidate is scored in the SAME worlds (common
 * random numbers), which keeps the comparison fair with few samples. Ties keep the
 * normal move. Bounded by `samples` and a wall-clock budget so a turn never stalls.
 */
export function hardAction<S, A>(
  spec: SearchSpec<S, A>, state: S, seat: number, normal: A,
  budget: HardBudget = DEFAULT_HARD_BUDGET, now: () => number = Date.now,
): A {
  const options = legalAlternatives(spec, state, seat, normal);
  if (options.length < 2) return normal;
  const rng = mulberry32(stateSeed(state, 'hard'));
  const redacted = spec.redact(state, seat);
  const totals = options.map(() => 0);
  const deadline = now() + budget.maxMs;
  let done = 0;
  for (let n = 0; n < budget.samples; n++) {
    if (n > 0 && now() > deadline) break;
    const world = determinize(state, redacted, rng);
    const rolloutSeed = Math.floor(rng() * 2 ** 32);
    options.forEach((a, i) => {
      const next = spec.reducer(world, a, { rng: mulberry32(rolloutSeed) });
      if (!next || next === world) { totals[i] -= 1e9; return; } // illegal in this world
      totals[i] += spec.evaluate(rollout(spec, next, mulberry32(rolloutSeed + 1), budget.maxRolloutSteps), seat);
    });
    done++;
  }
  if (done === 0) return normal;
  let best = 0;
  for (let i = 1; i < options.length; i++) if (totals[i] > totals[best] + 1e-9) best = i;
  return options[best];
}

/** Apply a level to a game's normal move. */
export function actionForLevel<S, A>(
  spec: SearchSpec<S, A>, state: S, seat: number, normal: A, level: BotLevel,
  budget?: HardBudget,
): A {
  if (level === 'easy') return easyAction(spec, state, seat, normal);
  if (level === 'hard') return hardAction(spec, state, seat, normal, budget);
  return normal;
}
