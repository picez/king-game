// ---------------------------------------------------------------------------
// Profile level repository (Stage 45). READS the results the server already
// stores and folds them with the pure rules of src/progress/levels.ts — there is
// no XP ledger, so nothing here can double-credit. The only table it owns is
// `user_looks` (migration 0017).
//
// Sources, all server-authoritative:
//   online_matches      — every finished online table game except Poker;
//   games/game_players  — Poker, and table games from before migration 0014. A
//                         rated match is written to BOTH models, so a `games` row
//                         with an online match of the same account, room and game
//                         finished next to it is skipped;
//   solitaire_results   — wins the server replayed;
//   user_stats          — the badges (the solitaire ones are per device, so they
//                         are excluded).
// Local games and Hearts vs bots are invisible to the server and give no XP.
// ---------------------------------------------------------------------------

import type { Sql } from 'postgres';
import { getDb } from './client';
import { ACHIEVEMENT_XP, allowedLooks, foldXp, levelOf, levelProgress, MORE_SLOTS, publicLooks, type Looks, type MyLevel, type PublicLevel, type XpEvent } from '../../src/progress/levels';
import { foldQuests } from '../../src/progress/quests';
import { loadTournamentBonuses } from './tournaments';
import { evaluateAchievements, type AllStats } from '../../src/stats/achievements';

async function sql(): Promise<Sql> {
  const conn = await getDb();
  if (!conn) throw new Error('levels require DATABASE_URL');
  return conn.sql as unknown as Sql;
}

const ms = (v: unknown): number => Math.round(Number(v));
const OUTCOMES = new Set(['win', 'loss', 'draw']);

export async function loadXpEvents(userId: string): Promise<XpEvent[]> {
  return (await loadXpEventsOf(userId)).get(userId) ?? [];
}

/** Stage 55: every account's XP events at once (the season table). */
export async function loadAllXpEvents(): Promise<Map<string, XpEvent[]>> {
  return loadXpEventsOf(null);
}

/** The XP events of one account, or of all of them when `userId` is null. */
async function loadXpEventsOf(userId: string | null): Promise<Map<string, XpEvent[]>> {
  const s = await sql();
  const onlyP = userId === null ? s`` : s`AND p.user_id = ${userId}`;
  const onlyGp = userId === null ? s`` : s`AND gp.user_id = ${userId}`;
  const onlyS = userId === null ? s`` : s`AND user_id = ${userId}`;
  const matches = await s`
    SELECT p.user_id, m.game_type, m.category, p.outcome,
      extract(epoch FROM m.started_at) * 1000 AS started, extract(epoch FROM m.finished_at) * 1000 AS finished,
      (SELECT count(DISTINCT x.user_id)::int FROM online_match_participants x WHERE x.match_id = m.match_id) AS accounts
    FROM online_match_participants p JOIN online_matches m ON m.match_id = p.match_id
    WHERE p.user_id IS NOT NULL ${onlyP} AND p.member_type = 'human' AND NOT p.forfeited
      AND m.status = 'finished' AND p.outcome IN ('win', 'loss', 'draw')`;
  // Every row here is human-only by the rating policy. A win-less game is a draw.
  const rated = await s`
    SELECT gp.user_id, g.game_type, gp.is_winner, extract(epoch FROM g.finished_at) * 1000 AS finished,
      EXISTS (SELECT 1 FROM game_players w WHERE w.game_id = g.id AND w.is_winner) AS decided,
      (SELECT count(DISTINCT x.user_id)::int FROM game_players x WHERE x.game_id = g.id) AS accounts
    FROM game_players gp JOIN games g ON g.id = gp.game_id
    WHERE gp.user_id IS NOT NULL ${onlyGp} AND NOT EXISTS (
      SELECT 1 FROM online_match_participants p JOIN online_matches m ON m.match_id = p.match_id
      WHERE p.user_id = gp.user_id AND m.room_code = g.room_code
        AND (m.game_type = g.game_type OR (m.game_type = 'tarneeb' AND g.game_type = 'tarneeb-solo'))
        AND m.finished_at BETWEEN g.finished_at - interval '2 minutes' AND g.finished_at + interval '2 minutes')`;
  const solitaire = await s`
    SELECT user_id, variant, daily IS NOT NULL AS daily, extract(epoch FROM created_at) * 1000 AS at
    FROM solitaire_results WHERE user_id IS NOT NULL ${onlyS}`;
  const out = new Map<string, XpEvent[]>();
  const add = (uid: unknown, e: XpEvent) => {
    const k = String(uid);
    const list = out.get(k);
    if (list) list.push(e); else out.set(k, [e]);
  };
  for (const r of matches) {
    if (!OUTCOMES.has(String(r.outcome))) continue;
    add(r.user_id, {
      kind: 'match', game: String(r.game_type), outcome: r.outcome as 'win' | 'loss' | 'draw',
      withBots: r.category === 'with_bots', accounts: Number(r.accounts) || 0, startedAt: ms(r.started), at: ms(r.finished),
    });
  }
  for (const r of rated) {
    add(r.user_id, {
      kind: 'match', game: r.game_type === 'tarneeb-solo' ? 'tarneeb' : String(r.game_type),
      outcome: r.is_winner ? 'win' : r.decided ? 'loss' : 'draw',
      withBots: false, accounts: Number(r.accounts) || 0, startedAt: null, at: ms(r.finished),
    });
  }
  for (const r of solitaire) add(r.user_id, { kind: 'solitaire', game: String(r.variant), daily: r.daily === true, at: ms(r.at) });
  return out;
}

/** XP of the earned badges (the same predicates the Profile shows). */
async function achievementXp(userId: string): Promise<number> {
  const [king, durak, deberc, tarneeb, tarneebSolo, preferans, fiftyOne, poker, hearts] = await Promise.all([
    import('./stats').then((m) => m.getUserStats(userId)),
    import('./durakStats').then((m) => m.getDurakStats(userId)),
    import('./debercStats').then((m) => m.getDebercStats(userId)),
    import('./tarneebStats').then((m) => m.getTarneebStats(userId, 'pairs')),
    import('./tarneebStats').then((m) => m.getTarneebStats(userId, 'solo')),
    import('./preferansStats').then((m) => m.getPreferansStats(userId)),
    import('./fiftyOneStats').then((m) => m.getFiftyOneStats(userId)),
    import('./pokerStats').then((m) => m.getPokerStats(userId)),
    import('./heartsStats').then((m) => m.getHeartsStats(userId)),
  ]);
  // Through the client's own parsers, so both sides evaluate the very same shapes.
  const p = await import('../../src/net/statsApi');
  const all: AllStats = {
    king: p.parseKingStats({ stats: king }), durak: p.parseDurakStats({ stats: durak }), deberc: p.parseDebercStats({ stats: deberc }),
    tarneeb: p.parseTarneebStats({ stats: tarneeb }), tarneebSolo: p.parseTarneebStats({ stats: tarneebSolo }),
    preferans: p.parsePreferansStats({ stats: preferans }), fiftyOne: p.parseFiftyOneStats({ stats: fiftyOne }),
    poker: p.parsePokerStats({ stats: poker }), hearts: p.parseHeartsStats({ stats: hearts }), solitaire: null,
  };
  return evaluateAchievements(all).reduce((n, r) => n + (r.earned ? ACHIEVEMENT_XP[r.achievement.rarity] : 0), 0);
}

/** The stored look, unfiltered. Before migration 0017 nobody wears anything. */
async function storedLooks(userId: string): Promise<unknown> {
  const s = await sql();
  const [has] = await s`SELECT to_regclass('public.user_looks') IS NOT NULL AS ok`;
  if (!has?.ok) return null;
  const [hasMore] = await s`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'user_looks' AND column_name = 'more') AS ok`;
  const row = hasMore?.ok
    ? (await s`SELECT frame, color, badge, more FROM user_looks WHERE user_id = ${userId}`)[0]
    : (await s`SELECT frame, color, badge FROM user_looks WHERE user_id = ${userId}`)[0];
  if (!row) return null;
  // Stage 46.1: the newer slots live in `more` (migration 0018); the columns win on a clash.
  const more = row.more && typeof row.more === 'object' ? row.more as Record<string, unknown> : {};
  return { ...more, frame: row.frame, color: row.color, badge: row.badge };
}

const RECENT = 15;

/** Stage 59: champion XP of won tournaments (0 before migration 0022 or on a hiccup). */
async function tournamentXp(userId: string): Promise<number> {
  try { return (await loadTournamentBonuses(userId)).get(userId)?.reduce((n, b) => n + b.xp, 0) ?? 0; } catch { return 0; }
}

export async function getMyLevel(userId: string, now = Date.now()): Promise<MyLevel> {
  const [events, fromAchievements, looks, fromTournaments] = await Promise.all([loadXpEvents(userId), achievementXp(userId), storedLooks(userId), tournamentXp(userId)]);
  const { earned, today, awards } = foldXp(events, now);
  const quests = foldQuests(events, now);
  const p = levelProgress(earned + fromAchievements + quests.earned + fromTournaments);
  return {
    ...p, today, fromAchievements, fromQuests: quests.earned, fromTournaments, quests: quests.today, looks: allowedLooks(looks, p.level),
    recent: awards.slice(-RECENT).reverse().map(({ at, ...a }) => ({ ...a, ageMs: Math.max(0, now - at) })),
  };
}

export async function getPublicLevel(userId: string): Promise<PublicLevel> {
  const { level, looks } = await getMyLevel(userId);
  return { level, ...publicLooks(looks) };
}

/** Wears what the account's level has opened (anything else is dropped). */
export async function saveLooks(userId: string, raw: unknown): Promise<Looks> {
  const [events, fromAchievements, fromTournaments] = await Promise.all([loadXpEvents(userId), achievementXp(userId), tournamentXp(userId)]);
  const now = Date.now();
  const l = allowedLooks(raw, levelOf(foldXp(events, now).earned + foldQuests(events, now).earned + fromAchievements + fromTournaments));
  const s = await sql();
  const more = Object.fromEntries(MORE_SLOTS.map((k) => [k, l[k]]));
  await s`
    INSERT INTO user_looks (user_id, frame, color, badge, more) VALUES (${userId}, ${l.frame}, ${l.color}, ${l.badge}, ${JSON.stringify(more)}::jsonb)
    ON CONFLICT (user_id) DO UPDATE SET frame = EXCLUDED.frame, color = EXCLUDED.color, badge = EXCLUDED.badge, more = EXCLUDED.more, updated_at = now()`;
  return l;
}
