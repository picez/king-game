// ---------------------------------------------------------------------------
// Daily quests (Stage 54) — the shared, PURE rules.
//
// Like the XP of src/progress/levels.ts, quests are DERIVED, not stored: the
// three quests of a day follow from the date alone, and whether one is done
// follows from the results the server already keeps. So a quest can never be
// credited twice, needs no table and no clock on the device.
//
//   • Every account gets the same three quests a day; the day turns over at
//     midnight Kyiv time.
//   • Slot 1 is a light table-game quest, slot 2 a solitaire one (so a day can
//     always be finished alone), slot 3 a harder table-game quest.
//   • Online matches with bots count too: there are few tables of people yet.
//     A match shorter than a minute counts for nothing, as for XP.
//   • Quest XP sits outside the daily XP ceiling (like the badges) and only
//     days from QUESTS_START on count, so older history is not paid twice.
// ---------------------------------------------------------------------------

import type { XpEvent } from './levels';

export type QuestKind = 'play' | 'win' | 'people' | 'variety' | 'solitaire' | 'daily';

export interface Quest {
  /** Stable within the day, e.g. `play:durak:1`. */
  id: string;
  kind: QuestKind;
  /** How many times. */
  n: number;
  /** A table game or a solitaire variant; absent = any. */
  game?: string;
  xp: number;
}

export interface QuestStatus extends Quest { progress: number; done: boolean }

export const QUEST_XP = { easy: 40, solo: 60, hard: 100 } as const;
/** The first day that pays; earlier days have no quests. */
export const QUESTS_START = '2026-12-11';

export const QUEST_GAMES = ['king', 'durak', 'deberc', 'tarneeb', 'preferans', 'fifty-one', 'poker', 'hearts'] as const;
/** Never reorder or extend: the list length picks past days' quests (and their XP). */
export const QUEST_SOLITAIRES = ['klondike-1', 'spider-1', 'freecell', 'pyramid', 'tripeaks', 'yukon', 'forty-thieves'] as const;

const MIN_MATCH_MS = 60_000;

// ── the day ─────────────────────────────────────────────────────────────────

let kyiv: Intl.DateTimeFormat | null = null;
function formatter(): Intl.DateTimeFormat {
  if (kyiv) return kyiv;
  for (const timeZone of ['Europe/Kyiv', 'Europe/Kiev']) {
    try { kyiv = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }); return kyiv; } catch { /* older ICU */ }
  }
  kyiv = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' });
  return kyiv;
}

/** `YYYY-MM-DD` of the quest day a moment belongs to (Kyiv calendar). */
export function questDay(at: number): string {
  return formatter().format(new Date(at));
}

// ── the three quests of a day ───────────────────────────────────────────────

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
const pick = <T,>(list: readonly T[], seed: number): T => list[seed % list.length];

function make(kind: QuestKind, n: number, xp: number, game?: string): Quest {
  return { id: [kind, game, n].filter((p) => p !== undefined).join(':'), kind, n, xp, ...(game ? { game } : {}) };
}

export function questsForDay(day: string): Quest[] {
  const a = hash(`${day}:a`), b = hash(`${day}:b`), c = hash(`${day}:c`);
  const easy = pick([
    () => make('play', 1, QUEST_XP.easy),
    () => make('play', 1, QUEST_XP.easy, pick(QUEST_GAMES, a >>> 8)),
    () => make('play', 2, QUEST_XP.easy),
  ], a)();
  const solo = pick([
    () => make('solitaire', 1, QUEST_XP.solo),
    () => make('solitaire', 3, QUEST_XP.solo),
    () => make('solitaire', 1, QUEST_XP.solo, pick(QUEST_SOLITAIRES, b >>> 8)),
    () => make('daily', 1, QUEST_XP.solo),
  ], b)();
  const hard = pick([
    () => make('win', 1, QUEST_XP.hard),
    () => make('win', 1, QUEST_XP.hard, pick(QUEST_GAMES, c >>> 8)),
    () => make('play', 3, QUEST_XP.hard),
    () => make('variety', 2, QUEST_XP.hard),
    () => make('people', 1, QUEST_XP.hard),
  ], c)();
  return [easy, solo, hard];
}

// ── progress ────────────────────────────────────────────────────────────────

type Match = Extract<XpEvent, { kind: 'match' }>;
const counts = (e: Match): boolean => e.startedAt === null || e.at - e.startedAt >= MIN_MATCH_MS;

/** How far the events of ONE day go towards a quest (capped at n). */
export function questProgress(q: Quest, dayEvents: readonly XpEvent[]): number {
  const matches = dayEvents.filter((e): e is Match => e.kind === 'match' && counts(e));
  const ofGame = (e: { game: string }) => !q.game || e.game === q.game;
  let got: number;
  switch (q.kind) {
    case 'play': got = matches.filter(ofGame).length; break;
    case 'win': got = matches.filter((e) => ofGame(e) && e.outcome === 'win').length; break;
    case 'people': got = matches.filter((e) => !e.withBots && e.accounts >= 2).length; break;
    case 'variety': got = new Set(matches.map((e) => e.game)).size; break;
    case 'solitaire': got = dayEvents.filter((e) => e.kind === 'solitaire' && ofGame(e)).length; break;
    case 'daily': got = dayEvents.filter((e) => e.kind === 'solitaire' && e.daily).length; break;
  }
  return Math.min(q.n, got);
}

export interface QuestSummary {
  /** XP of every quest done since QUESTS_START. */
  earned: number;
  day: string;
  today: QuestStatus[];
  /** Quest XP per day (`YYYY-MM-DD`) — the season table needs it by month. */
  byDay: Record<string, number>;
}

export function foldQuests(events: readonly XpEvent[], now: number): QuestSummary {
  const byDay = new Map<string, XpEvent[]>();
  for (const e of events) {
    if (!Number.isFinite(e.at)) continue;
    const d = questDay(e.at);
    if (d < QUESTS_START) continue;
    const list = byDay.get(d);
    if (list) list.push(e); else byDay.set(d, [e]);
  }
  const statusOf = (d: string): QuestStatus[] => questsForDay(d).map((q) => {
    const progress = questProgress(q, byDay.get(d) ?? []);
    return { ...q, progress, done: progress >= q.n };
  });
  let earned = 0;
  const perDay: Record<string, number> = {};
  for (const d of byDay.keys()) {
    let got = 0;
    for (const s of statusOf(d)) if (s.done) got += s.xp;
    if (got > 0) perDay[d] = got;
    earned += got;
  }
  const day = questDay(now);
  return { earned, day, today: day < QUESTS_START ? [] : statusOf(day), byDay: perDay };
}

// ── the wire ────────────────────────────────────────────────────────────────

const KINDS = new Set<QuestKind>(['play', 'win', 'people', 'variety', 'solitaire', 'daily']);
const pos = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export function parseQuests(raw: unknown): QuestStatus[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 5).flatMap((r): QuestStatus[] => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>;
    if (typeof o.id !== 'string' || !KINDS.has(o.kind as QuestKind)) return [];
    const n = pos(o.n);
    if (n < 1) return [];
    const progress = Math.min(n, pos(o.progress));
    return [{
      id: o.id, kind: o.kind as QuestKind, n, xp: pos(o.xp), progress, done: progress >= n,
      ...(typeof o.game === 'string' && o.game ? { game: o.game } : {}),
    }];
  });
}
