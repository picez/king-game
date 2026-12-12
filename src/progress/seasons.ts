// ---------------------------------------------------------------------------
// Monthly seasons (Stage 55) — the shared, PURE rules.
//
// A season is a calendar month, Kyiv time (the same clock as the daily quests).
// Season points = the XP earned in that month: match + solitaire XP after the
// daily ceilings, plus the daily quests. Badge XP (one-off) does not count.
// Nothing is reset or stored: the all-time tables and levels stay as they are,
// and the season table is folded from the same results as XP. The top three of
// every finished season get a trophy — a look only, like every reward here.
// ---------------------------------------------------------------------------

import { foldXp, type XpEvent } from './levels';
import { foldQuests, questDay } from './quests';

/** The first season (`YYYY-MM`). */
export const SEASONS_START = '2026-12';
export const SEASON_PODIUM = 3;

export function seasonOf(at: number): string {
  return questDay(at).slice(0, 7);
}

/** `2026-12` → `2027-01`. */
export function nextSeason(season: string): string {
  const [y, m] = season.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/** The moment the season ends (midnight Kyiv on the 1st of the next month). */
export function seasonEndsAt(season: string): number {
  const next = nextSeason(season);
  const [y, m] = next.split('-').map(Number);
  // Kyiv is UTC+2 or UTC+3: the turn is one of the few hours before UTC midnight.
  for (let t = Date.UTC(y, m - 1, 1) - 4 * 3_600_000; t <= Date.UTC(y, m - 1, 1); t += 3_600_000) {
    if (seasonOf(t) === next) return t;
  }
  return Date.UTC(y, m - 1, 1);
}

/** One account's points per season, from its XP events. */
export function seasonPoints(events: readonly XpEvent[], now: number, bonuses: ReadonlyArray<{ at: number; xp: number }> = []): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (season: string, n: number) => {
    if (season < SEASONS_START || n <= 0) return;
    out[season] = (out[season] ?? 0) + n;
  };
  for (const a of foldXp(events, now).awards) add(seasonOf(a.at), a.xp);
  for (const [day, n] of Object.entries(foldQuests(events, now).byDay)) add(day.slice(0, 7), n);
  // Stage 59: a won tournament counts in the month it ended.
  for (const b of bonuses) add(seasonOf(b.at), b.xp);
  return out;
}

export interface SeasonRow { userId: string; points: number }

/** Highest first; a tie goes to the account that is first by id (stable, not by luck). */
export function rankSeason(points: ReadonlyMap<string, Record<string, number>>, season: string): SeasonRow[] {
  const rows: SeasonRow[] = [];
  for (const [userId, per] of points) {
    const p = per[season] ?? 0;
    if (p > 0) rows.push({ userId, points: p });
  }
  return rows.sort((a, b) => b.points - a.points || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

export interface Trophy { season: string; place: number }

/** Every finished season's podium → the trophies per account (oldest first). */
export function seasonTrophies(points: ReadonlyMap<string, Record<string, number>>, now: number): Map<string, Trophy[]> {
  const current = seasonOf(now);
  const seasons = new Set<string>();
  for (const per of points.values()) for (const s of Object.keys(per)) if (s < current) seasons.add(s);
  const out = new Map<string, Trophy[]>();
  for (const season of [...seasons].sort()) {
    rankSeason(points, season).slice(0, SEASON_PODIUM).forEach((r, i) => {
      const list = out.get(r.userId);
      const t = { season, place: i + 1 };
      if (list) list.push(t); else out.set(r.userId, [t]);
    });
  }
  return out;
}

// ── the wire: GET /api/seasons/current ──────────────────────────────────────

export interface SeasonEntry { displayName: string | null; avatar: string | null; points: number; self: boolean; trophies: number }
export interface SeasonBoard {
  season: string;
  endsInMs: number;
  board: SeasonEntry[];
  /** The caller's place when signed in and on the table (may be past the top 20). */
  me: { rank: number; points: number } | null;
  myTrophies: Trophy[];
  last: { season: string; podium: Omit<SeasonEntry, 'self' | 'trophies'>[] } | null;
}

const SEASON_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v.slice(0, 64) : null);

function entry(r: unknown): SeasonEntry | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  return { displayName: str(o.displayName), avatar: str(o.avatar), points: num(o.points), self: o.self === true, trophies: num(o.trophies) };
}
function trophy(r: unknown): Trophy | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  const place = num(o.place);
  return typeof o.season === 'string' && SEASON_RE.test(o.season) && place >= 1 && place <= SEASON_PODIUM ? { season: o.season, place } : null;
}

export function parseSeasonBoard(raw: unknown): SeasonBoard | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.season !== 'string' || !SEASON_RE.test(o.season)) return null;
  const list = <T,>(v: unknown, f: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.slice(0, 100).map(f).filter((x): x is T => x !== null) : []);
  const me = o.me && typeof o.me === 'object' ? o.me as Record<string, unknown> : null;
  const last = o.last && typeof o.last === 'object' ? o.last as Record<string, unknown> : null;
  return {
    season: o.season,
    endsInMs: num(o.endsInMs),
    board: list(o.board, entry),
    me: me && num(me.rank) > 0 ? { rank: num(me.rank), points: num(me.points) } : null,
    myTrophies: list(o.myTrophies, trophy),
    last: last && typeof last.season === 'string' && SEASON_RE.test(last.season)
      ? { season: last.season, podium: list(last.podium, entry).slice(0, SEASON_PODIUM).map(({ self: _s, trophies: _t, ...e }) => e) }
      : null,
  };
}
