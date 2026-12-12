// ---------------------------------------------------------------------------
// Season table repository (Stage 55). Folds every account's XP events with the
// pure rules of src/progress/seasons.ts — nothing is stored, nothing is reset.
// The fold over all accounts is cached for a minute: the table is public and
// polled, the results behind it change only when a match or a solitaire ends.
// ---------------------------------------------------------------------------

import type { Sql } from 'postgres';
import { getDb } from './client';
import { loadAllXpEvents } from './levels';
import { loadTournamentBonuses } from './tournaments';
import {
  rankSeason, SEASON_PODIUM, seasonEndsAt, seasonOf, seasonPoints, seasonTrophies,
  type SeasonBoard, type SeasonEntry, type Trophy,
} from '../../src/progress/seasons';

const TTL_MS = 60_000;
const TOP = 20;

interface Fold { at: number; points: Map<string, Record<string, number>>; trophies: Map<string, Trophy[]> }
let cache: Fold | null = null;
let pending: Promise<Fold> | null = null;

async function fold(now: number): Promise<Fold> {
  if (cache && now - cache.at < TTL_MS) return cache;
  if (!pending) {
    pending = (async () => {
      const [all, bonuses] = await Promise.all([loadAllXpEvents(), loadTournamentBonuses(null)]);
      const points = new Map<string, Record<string, number>>();
      for (const [userId, events] of all) points.set(userId, seasonPoints(events, now, bonuses.get(userId)));
      for (const [userId, list] of bonuses) if (!all.has(userId)) points.set(userId, seasonPoints([], now, list));
      cache = { at: now, points, trophies: seasonTrophies(points, now) };
      return cache;
    })().finally(() => { pending = null; });
  }
  return pending;
}

/** Tests: forget the cached fold. */
export function resetSeasonCache(): void { cache = null; }

async function people(ids: string[]): Promise<Map<string, { displayName: string | null; avatar: string | null }>> {
  if (ids.length === 0) return new Map();
  const conn = await getDb();
  if (!conn) throw new Error('seasons require DATABASE_URL');
  const s = conn.sql as unknown as Sql;
  const rows = await s`
    SELECT u.id, u.display_name, st.avatar FROM users u LEFT JOIN user_settings st ON st.user_id = u.id
    WHERE u.id IN ${s(ids)} AND u.deleted_at IS NULL`;
  return new Map(rows.map((r) => [String(r.id), { displayName: (r.display_name as string | null) ?? null, avatar: (r.avatar as string | null) ?? null }]));
}

export async function getSeasonBoard(selfUserId: string | null, now = Date.now()): Promise<SeasonBoard> {
  const f = await fold(now);
  const season = seasonOf(now);
  const ranked = rankSeason(f.points, season);
  const lastSeason = [...new Set([...f.trophies.values()].flat().map((t) => t.season))].sort().pop() ?? null;
  const podium = lastSeason ? rankSeason(f.points, lastSeason).slice(0, SEASON_PODIUM) : [];
  const named = await people([...new Set([...ranked.slice(0, TOP), ...podium].map((r) => r.userId))]);
  // An account deleted since is left out of the table (its results may linger in old rows).
  const shown = ranked.filter((r) => named.has(r.userId)).slice(0, TOP);
  const board: SeasonEntry[] = shown.map((r) => ({
    ...named.get(r.userId)!, points: r.points, self: r.userId === selfUserId, trophies: f.trophies.get(r.userId)?.length ?? 0,
  }));
  const myIndex = selfUserId ? ranked.findIndex((r) => r.userId === selfUserId) : -1;
  return {
    season,
    endsInMs: Math.max(0, seasonEndsAt(season) - now),
    board,
    me: myIndex >= 0 ? { rank: myIndex + 1, points: ranked[myIndex].points } : null,
    myTrophies: selfUserId ? f.trophies.get(selfUserId) ?? [] : [],
    last: lastSeason
      ? { season: lastSeason, podium: podium.filter((r) => named.has(r.userId)).map((r) => ({ ...named.get(r.userId)!, points: r.points })) }
      : null,
  };
}

/** Stage 58: every account's points in the current season (from the same cached fold). */
export async function currentSeasonPoints(now = Date.now()): Promise<Map<string, number>> {
  const f = await fold(now);
  const season = seasonOf(now);
  const out = new Map<string, number>();
  for (const [userId, per] of f.points) if (per[season]) out.set(userId, per[season]);
  return out;
}
