// ---------------------------------------------------------------------------
// Profile levels (Stage 45) — the shared, PURE rules.
//
// Adapted from the owner's quiz project (XP for taking part + for the result, a
// daily ceiling, level N at 100 × N^1.5, cosmetic rewards up to level 40). Two
// deliberate differences for a card site:
//   • NO gameplay perks. Seven competitive games with ratings and a chip economy
//     must never be tilted by how long someone has had an account.
//   • XP is DERIVED, not accumulated: it is a fold over results the server already
//     stores (online matches, poker matches, verified solitaire wins, badges). So
//     it cannot be double-credited, needs no ledger and covers past games too.
// ---------------------------------------------------------------------------

import type { Rarity } from '../stats/achievements';
import { parseQuests, type QuestStatus } from './quests';

// ── XP ──────────────────────────────────────────────────────────────────────

export const XP = {
  /** A finished match with at least two different accounts and no bots. */
  people: { join: 50, win: 50, draw: 20, minutesMax: 30 },
  /** A finished online match with a bot (or with only one account at the table). */
  bots: { join: 20, win: 10, draw: 5, minutesMax: 10 },
  solitaire: { win: 20, daily: 20 },
  /** A match shorter than this gives nothing. */
  minMatchMs: 60_000,
  /** Per UTC day. The bot and solitaire ceilings sit inside the total one. */
  cap: { total: 600, bots: 200, solitaire: 150 },
} as const;

/** One-off, outside the daily ceiling. */
export const ACHIEVEMENT_XP: Record<Rarity, number> = { common: 25, uncommon: 50, rare: 75, epic: 100 };

export type XpSource = 'people' | 'bots' | 'solitaire';

/** A stored result that can earn XP. */
export type XpEvent =
  | {
    kind: 'match'; game: string; outcome: 'win' | 'loss' | 'draw'; withBots: boolean;
    /** Different accounts at the table. */
    accounts: number;
    /** Null when the start was not recorded (poker, matches before migration 0014). */
    startedAt: number | null; at: number;
  }
  | { kind: 'solitaire'; game: string; daily: boolean; at: number };

export interface XpAward {
  game: string;
  source: XpSource;
  outcome: 'win' | 'loss' | 'draw';
  at: number;
  join: number;
  result: number;
  minutes: number;
  /** What was credited after the daily ceiling. */
  xp: number;
  capped: boolean;
}

/** A match of unknown length counts as this many minutes. */
const UNKNOWN_MINUTES = 15;

const dayOf = (at: number): number => Math.floor(at / 86_400_000);

function baseAward(e: XpEvent): Omit<XpAward, 'xp' | 'capped'> {
  if (e.kind === 'solitaire') {
    return { game: e.game, source: 'solitaire', outcome: 'win', at: e.at, join: XP.solitaire.win, result: e.daily ? XP.solitaire.daily : 0, minutes: 0 };
  }
  const source: XpSource = e.withBots || e.accounts < 2 ? 'bots' : 'people';
  const rule = XP[source];
  const ms = e.startedAt === null ? null : Math.max(0, e.at - e.startedAt);
  const head = { game: e.game, source, outcome: e.outcome, at: e.at };
  if (ms !== null && ms < XP.minMatchMs) return { ...head, join: 0, result: 0, minutes: 0 };
  return {
    ...head,
    join: rule.join,
    result: e.outcome === 'win' ? rule.win : e.outcome === 'draw' ? rule.draw : 0,
    minutes: Math.min(rule.minutesMax, ms === null ? UNKNOWN_MINUTES : Math.floor(ms / 60_000)),
  };
}

export interface XpSummary {
  /** Match + solitaire XP after the ceilings. */
  earned: number;
  today: number;
  /** Oldest first. */
  awards: XpAward[];
}

/** Every stored result → the awards, applying the ceilings day by day. */
export function foldXp(events: readonly XpEvent[], now: number): XpSummary {
  const sorted = events.filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at);
  const awards: XpAward[] = [];
  let earned = 0;
  let day = NaN;
  let used = { total: 0, bots: 0, solitaire: 0 };
  let today = 0;
  for (const e of sorted) {
    const d = dayOf(e.at);
    if (d !== day) { day = d; used = { total: 0, bots: 0, solitaire: 0 }; }
    const b = baseAward(e);
    const want = b.join + b.result + b.minutes;
    let room: number = XP.cap.total - used.total;
    if (b.source !== 'people') room = Math.min(room, XP.cap[b.source] - used[b.source]);
    const xp = Math.max(0, Math.min(want, room));
    used.total += xp;
    if (b.source !== 'people') used[b.source] += xp;
    earned += xp;
    if (d === dayOf(now)) today += xp;
    awards.push({ ...b, xp, capped: xp < want });
  }
  return { earned, today, awards };
}

// ── levels ──────────────────────────────────────────────────────────────────

/** The last level with a reward; levels themselves go on. */
export const REWARDS_TOP = 40;

/** Total XP level N starts at. */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round((100 * level ** 1.5) / 10) * 10;
}

export function levelOf(xp: number): number {
  let level = Math.max(1, Math.floor((Math.max(0, xp) / 100) ** (2 / 3)) - 1);
  while (xpForLevel(level + 1) <= xp) level++;
  while (level > 1 && xpForLevel(level) > xp) level--;
  return level;
}

export interface LevelProgress { level: number; xp: number; levelAt: number; nextAt: number }

export function levelProgress(xp: number): LevelProgress {
  const level = levelOf(xp);
  return { level, xp, levelAt: xpForLevel(level), nextAt: xpForLevel(level + 1) };
}

/** Three levels per card rank: 1–3 is a Two … 37–39 an Ace, 40 and up the Joker. */
export const LEVEL_RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '🃏'] as const;
export function levelRank(level: number): string {
  return LEVEL_RANKS[Math.min(LEVEL_RANKS.length - 1, Math.floor((Math.max(1, level) - 1) / 3))];
}

// ── rewards (cosmetic only) ─────────────────────────────────────────────────

/**
 * Stage 45 opened three slots (frame, colour, badge); Stage 46.1 adds seven. PUBLIC slots
 * travel with the player's level card (lobby, table seats, leaderboards) and are checked
 * by the server; PERSONAL ones only change what the player sees on their own device.
 */
export const LOOK_SLOTS = ['frame', 'color', 'badge', 'title', 'avatar', 'cardBack', 'felt', 'winEffect', 'winTune', 'trail'] as const;
export type LookSlot = typeof LOOK_SLOTS[number];
export const PUBLIC_SLOTS = ['frame', 'color', 'badge', 'title', 'avatar'] as const satisfies readonly LookSlot[];
export type PublicSlot = typeof PUBLIC_SLOTS[number];
/** Stored in `user_looks.more` (migration 0018); the first three have their own columns. */
export const MORE_SLOTS = ['title', 'avatar', 'cardBack', 'felt', 'winEffect', 'winTune', 'trail'] as const satisfies readonly LookSlot[];

export interface LevelReward { level: number; slot: LookSlot; id: string }

const at = (slot: LookSlot, rows: ReadonlyArray<readonly [number, string]>): LevelReward[] =>
  rows.map(([level, id]) => ({ level, slot, id }));

/** Level 1 = open for everybody. Ascending by level. */
export const LEVEL_REWARDS: readonly LevelReward[] = [
  ...at('badge', [
    [1, '♠️'], [1, '♥️'], [1, '♦️'], [1, '♣️'],
    [4, '⭐'], [6, '🍀'], [7, '🎲'], [10, '🎯'], [11, '🦊'], [12, '🐺'], [15, '🔥'], [16, '⚡'], [17, '🦉'],
    [19, '🥷'], [21, '💎'], [22, '🦁'], [23, '🚀'], [25, '🏅'], [27, '🐉'], [28, '🌙'], [30, '👑'], [31, '🦄'],
    [32, '🪐'], [34, '🔱'], [35, '🌠'], [37, '⚔️'], [38, '🎩'], [39, '🏆'], [40, '🃏'],
  ]),
  ...at('color', [[2, 'sky'], [5, 'mint'], [9, 'sun'], [13, 'coral'], [18, 'violet'], [24, 'gold'], [29, 'ice'], [36, 'rainbow']]),
  ...at('frame', [[3, 'bronze'], [8, 'silver'], [14, 'gold'], [20, 'emerald'], [26, 'ruby'], [33, 'royal'], [40, 'joker']]),
  // Stage 46.1 — titles under the name (public).
  ...at('title', [[1, 'rookie'], [5, 'player'], [10, 'regular'], [15, 'expert'], [20, 'master'], [25, 'ace'], [30, 'grandmaster'], [35, 'legend'], [40, 'king']]),
  // Avatars only a level opens (never in the free list core/avatars.ts). Public.
  ...at('avatar', [[3, '🐨'], [6, '🦩'], [9, '🦚'], [12, '🦈'], [16, '🧙'], [21, '🧛'], [27, '🤴'], [32, '🐉'], [38, '👽']]),
  // Personal looks (own device only).
  ...at('cardBack', [[4, 'starry'], [11, 'damask'], [17, 'gilded'], [23, 'peacock'], [31, 'neon'], [39, 'royal']]),
  ...at('felt', [[6, 'burgundy'], [12, 'ocean'], [19, 'emerald'], [26, 'onyx'], [34, 'royal']]),
  ...at('winEffect', [[5, 'confetti'], [13, 'fireworks'], [22, 'goldRain'], [30, 'cardStorm'], [37, 'aurora']]),
  ...at('winTune', [[7, 'fanfare'], [15, 'jazz'], [24, 'oriental'], [33, 'orchestra']]),
  ...at('trail', [[9, 'sparkle'], [18, 'flame'], [28, 'stardust'], [36, 'lightning']]),
].sort((a, b) => a.level - b.level);

export type Looks = Record<LookSlot, string | null>;
export const NO_LOOKS: Looks = Object.fromEntries(LOOK_SLOTS.map((k) => [k, null])) as Looks;

/** Keeps only known looks this level has opened; anything else becomes null. */
export function allowedLooks(raw: unknown, level: number): Looks {
  const o = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {};
  const pick = (slot: LookSlot): string | null =>
    LEVEL_REWARDS.find((r) => r.slot === slot && r.id === o[slot] && r.level <= level)?.id ?? null;
  return Object.fromEntries(LOOK_SLOTS.map((k) => [k, pick(k)])) as Looks;
}

export function rewardsBetween(from: number, to: number): LevelReward[] {
  return LEVEL_REWARDS.filter((r) => r.level > from && r.level <= to);
}

// ── what other players see ──────────────────────────────────────────────────

export type PublicLooks = Record<PublicSlot, string | null>;
export interface PublicLevel extends PublicLooks { level: number }

export function publicLooks(l: Looks): PublicLooks {
  return Object.fromEntries(PUBLIC_SLOTS.map((k) => [k, l[k]])) as PublicLooks;
}

/** Strict read of a level card from the wire / a stored room; null when unusable. */
export function parsePublicLevel(raw: unknown): PublicLevel | null {
  if (!raw || typeof raw !== 'object') return null;
  const n = (raw as Record<string, unknown>).level;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 9999) return null;
  return { level: n, ...publicLooks(allowedLooks(raw, n)) };
}

export function samePublicLevel(a: PublicLevel | null | undefined, b: PublicLevel | null | undefined): boolean {
  return (a?.level === b?.level) && PUBLIC_SLOTS.every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));
}

// ── GET /api/me/level ───────────────────────────────────────────────────────

/** A recent award; the age is measured by the server, so a wrong device clock is harmless. */
export type RecentAward = Omit<XpAward, 'at'> & { ageMs: number };

export interface MyLevel extends LevelProgress {
  today: number;
  fromAchievements: number;
  /** Stage 54: XP of the daily quests done so far (outside the daily ceiling). */
  fromQuests: number;
  /** Stage 59: champion XP of won tournaments. */
  fromTournaments: number;
  /** Today's three quests (empty from an older server). */
  quests: QuestStatus[];
  looks: Looks;
  /** Newest first. */
  recent: RecentAward[];
}

const n0 = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export function parseMyLevel(raw: unknown): MyLevel | null {
  const o = (raw as { level?: unknown } | null)?.level as Record<string, unknown> | undefined;
  if (!o || typeof o !== 'object' || typeof o.xp !== 'number') return null;
  const p = levelProgress(n0(o.xp));
  const recent = (Array.isArray(o.recent) ? o.recent : []).flatMap((r): RecentAward[] => {
    if (!r || typeof r !== 'object' || typeof r.game !== 'string') return [];
    const source = r.source === 'people' || r.source === 'bots' || r.source === 'solitaire' ? r.source : null;
    const outcome = r.outcome === 'win' || r.outcome === 'loss' || r.outcome === 'draw' ? r.outcome : null;
    if (!source || !outcome) return [];
    return [{ game: r.game, source, outcome, join: n0(r.join), result: n0(r.result), minutes: n0(r.minutes), xp: n0(r.xp), capped: r.capped === true, ageMs: n0(r.ageMs) }];
  });
  return { ...p, today: n0(o.today), fromAchievements: n0(o.fromAchievements), fromQuests: n0(o.fromQuests), fromTournaments: n0(o.fromTournaments), quests: parseQuests(o.quests), looks: allowedLooks(o.looks, p.level), recent };
}
