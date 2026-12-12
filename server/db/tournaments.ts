// ---------------------------------------------------------------------------
// Tournaments repository (Stage 59, migration 0022). The bracket itself is the pure
// src/tournament/bracket.ts; this stores it, lists, and renders views with live names.
// Before the migration every call reports `unavailable`.
// ---------------------------------------------------------------------------

import { randomInt } from 'node:crypto';
import type { Sql } from 'postgres';
import { getDb } from './client';
import {
  championXp, isTournamentGame, parseBracket, roundsFor, sizesFor, startBracket, tableOf, currentRound,
  type Bracket,
} from '../../src/tournament/bracket';
import { normalizeTournamentCode, type TournamentError, type TournamentListItem, type TournamentView, type TPerson, type Visibility } from '../../src/tournament/api';

export class TournamentFailure extends Error { constructor(readonly code: TournamentError) { super(code); } }

async function sql(): Promise<Sql> {
  const conn = await getDb();
  if (!conn) throw new TournamentFailure('unavailable');
  return conn.sql as unknown as Sql;
}
let ready = false;
export async function tournamentsReady(): Promise<boolean> {
  if (ready) return true;
  const s = await sql();
  const [r] = await s`SELECT to_regclass('public.tournament_players') IS NOT NULL AS ok`;
  ready = r?.ok === true;
  return ready;
}
async function need(): Promise<Sql> {
  if (!(await tournamentsReady())) throw new TournamentFailure('unavailable');
  return sql();
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
/** Open + running tournaments one account may have created at a time. */
export const MAX_OWN_ACTIVE = 3;

interface Row { id: string; code: string; game_type: string; size: number; visibility: string; status: string; creator_id: string | null; club_id: string | null; bracket: unknown }

async function rowByCode(s: Sql, code: unknown): Promise<Row> {
  const c = normalizeTournamentCode(code);
  if (!c) throw new TournamentFailure('bad_request');
  const [r] = await s`SELECT id, code, game_type, size, visibility, status, creator_id, club_id, bracket FROM tournaments WHERE code = ${c}`;
  if (!r) throw new TournamentFailure('not_found');
  return r as unknown as Row;
}

export async function createTournament(userId: string, game: unknown, size: unknown, visibility: unknown): Promise<string> {
  if (!isTournamentGame(game) || typeof size !== 'number' || !sizesFor(game).includes(size)) throw new TournamentFailure('bad_request');
  const vis: Visibility = visibility === 'club' ? 'club' : 'public';
  const s = await need();
  let clubId: string | null = null;
  if (vis === 'club') {
    const [m] = await s`SELECT club_id FROM club_members WHERE user_id = ${userId}`;
    if (!m) throw new TournamentFailure('no_club');
    clubId = String(m.club_id);
  }
  const [n] = await s`SELECT count(*)::int AS n FROM tournaments WHERE creator_id = ${userId} AND status IN ('open', 'running')`;
  if (Number(n?.n) >= MAX_OWN_ACTIVE) throw new TournamentFailure('too_many');
  let code = newCode();
  for (let i = 0; i < 5 && (await s`SELECT 1 FROM tournaments WHERE code = ${code}`).length; i++) code = newCode();
  await s.begin(async (tx) => {
    const [t] = await tx`INSERT INTO tournaments (code, game_type, size, visibility, creator_id, club_id) VALUES (${code}, ${game}, ${size}, ${vis}, ${userId}, ${clubId}) RETURNING id`;
    await tx`INSERT INTO tournament_players (tournament_id, user_id) VALUES (${t.id}, ${userId})`;
  });
  return code;
}

export async function joinTournament(userId: string, code: unknown): Promise<string> {
  const s = await need();
  const t = await rowByCode(s, code);
  await s.begin(async (tx) => {
    const [cur] = await tx`SELECT status FROM tournaments WHERE id = ${t.id} FOR UPDATE`;
    if (cur?.status !== 'open') throw new TournamentFailure('not_open');
    if (t.club_id) {
      const [m] = await tx`SELECT 1 FROM club_members WHERE user_id = ${userId} AND club_id = ${t.club_id}`;
      if (!m) throw new TournamentFailure('club_only');
    }
    const [n] = await tx`SELECT count(*)::int AS n FROM tournament_players WHERE tournament_id = ${t.id}`;
    if (Number(n?.n) >= t.size) throw new TournamentFailure('full');
    await tx`INSERT INTO tournament_players (tournament_id, user_id) VALUES (${t.id}, ${userId}) ON CONFLICT DO NOTHING`;
  });
  return t.code;
}

/** Leaves an open tournament; the creator leaving cancels it. */
export async function leaveTournament(userId: string, code: unknown): Promise<string> {
  const s = await need();
  const t = await rowByCode(s, code);
  if (t.status !== 'open') throw new TournamentFailure('not_open');
  if (t.creator_id === userId) await s`UPDATE tournaments SET status = 'cancelled', finished_at = now() WHERE id = ${t.id} AND status = 'open'`;
  else await s`DELETE FROM tournament_players WHERE tournament_id = ${t.id} AND user_id = ${userId}`;
  return t.code;
}

/** The creator starts it: empty slots become bots, round 1 is drawn. */
export async function startTournament(userId: string, code: unknown, now = Date.now()): Promise<{ id: string; code: string; bracket: Bracket }> {
  const s = await need();
  const t = await rowByCode(s, code);
  if (t.creator_id !== userId) throw new TournamentFailure('not_owner');
  let bracket: Bracket | null = null;
  await s.begin(async (tx) => {
    const [cur] = await tx`SELECT status FROM tournaments WHERE id = ${t.id} FOR UPDATE`;
    if (cur?.status !== 'open') throw new TournamentFailure('not_open');
    const players = await tx`SELECT user_id FROM tournament_players WHERE tournament_id = ${t.id} ORDER BY joined_at`;
    bracket = startBracket(t.game_type as Bracket['game'], t.size, randomInt(2 ** 31), players.map((p) => String(p.user_id)), now);
    await tx`UPDATE tournaments SET status = 'running', started_at = now(), bracket = ${JSON.stringify(bracket)}::jsonb WHERE id = ${t.id}`;
  });
  return { id: t.id, code: t.code, bracket: bracket! };
}

/** Stores a bracket after a move; a crowned bracket finishes the tournament. */
export async function saveBracket(id: string, b: Bracket): Promise<void> {
  const s = await need();
  if (b.champion === null) {
    await s`UPDATE tournaments SET bracket = ${JSON.stringify(b)}::jsonb WHERE id = ${id} AND status = 'running'`;
    return;
  }
  const xp = championXp(b);
  const champ = xp === null ? null : b.slots[b.champion].userId;
  await s`UPDATE tournaments SET bracket = ${JSON.stringify(b)}::jsonb, status = 'finished', finished_at = now(),
    champion_id = (SELECT id FROM users WHERE id = ${champ}::uuid), champion_xp = ${xp ?? 0}
    WHERE id = ${id} AND status = 'running'`;
}

export async function loadRunning(): Promise<Array<{ id: string; code: string; bracket: Bracket }>> {
  if (!(await tournamentsReady())) return [];
  const s = await sql();
  const rows = await s`SELECT id, code, bracket FROM tournaments WHERE status = 'running'`;
  return rows.flatMap((r) => {
    const b = parseBracket(r.bracket);
    return b ? [{ id: String(r.id), code: String(r.code), bracket: b }] : [];
  });
}

// ── reads ───────────────────────────────────────────────────────────────────

async function people(s: Sql, ids: string[]): Promise<Map<string, { name: string | null; avatar: string | null }>> {
  if (ids.length === 0) return new Map();
  const rows = await s`SELECT u.id, u.display_name, st.avatar FROM users u LEFT JOIN user_settings st ON st.user_id = u.id
    WHERE u.id IN ${s(ids)} AND u.deleted_at IS NULL`;
  return new Map(rows.map((r) => [String(r.id), { name: (r.display_name as string | null) ?? null, avatar: (r.avatar as string | null) ?? null }]));
}

/** `live`: the in-memory bracket of a running tournament (fresher than the row). */
export async function viewTournament(code: unknown, selfId: string, live?: (id: string) => Bracket | null, now = Date.now()): Promise<TournamentView> {
  const s = await need();
  const t = await rowByCode(s, code);
  const joinedRows = await s`SELECT user_id FROM tournament_players WHERE tournament_id = ${t.id} ORDER BY joined_at`;
  const joinedIds = joinedRows.map((r) => String(r.user_id));
  const b = (t.status === 'running' ? live?.(t.id) : null) ?? parseBracket(t.bracket);
  const ids = new Set(joinedIds);
  if (b) for (const sl of b.slots) if (sl.userId) ids.add(sl.userId);
  const named = await people(s, [...ids]);
  const asPerson = (userId: string | null, bot: boolean, absent: boolean): TPerson => {
    const p = userId ? named.get(userId) : undefined;
    return { name: p?.name ?? null, avatar: p?.avatar ?? (bot && !absent ? '🤖' : null), self: !!userId && userId === selfId, bot, absent };
  };
  const slotPerson = (i: number): TPerson => {
    const sl = b!.slots[i];
    return asPerson(sl.userId, sl.bot, !!sl.absent);
  };
  const mine = b ? tableOf(b, selfId) : null;
  const cur = b ? currentRound(b) : null;
  return {
    code: t.code, game: t.game_type as TournamentView['game'], size: t.size, visibility: t.visibility === 'club' ? 'club' : 'public',
    status: t.status as TournamentView['status'], owner: t.creator_id === selfId, joined: joinedIds.includes(selfId),
    players: joinedIds.map((id) => asPerson(id, false, false)),
    rounds: (b?.rounds ?? []).map((r, ri) => ({
      tables: r.tables.map((tb, ti) => ({
        seats: tb.seats.map(slotPerson), status: tb.status, winner: tb.winner === null ? null : tb.seats.indexOf(tb.winner), byLot: !!tb.byLot,
        mine: !!mine && mine.round === ri && mine.table === ti,
      })),
    })),
    totalRounds: roundsFor({ game: t.game_type as Bracket['game'], size: t.size }),
    champion: b && b.champion !== null ? slotPerson(b.champion) : null,
    championXp: b ? championXp(b) ?? 0 : 0,
    myTable: mine && cur ? { round: mine.round, status: mine.t.status === 'playing' ? 'playing' : 'waiting', deadlineInMs: mine.t.status === 'waiting' ? Math.max(0, cur.deadline - now) : 0 } : null,
  };
}

/** Mine (any state, last 7 days) + open public ones + open ones of my club. */
export async function listTournaments(selfId: string): Promise<TournamentListItem[]> {
  const s = await need();
  const rows = await s`
    SELECT t.code, t.game_type, t.size, t.status, t.visibility, t.creator_id,
      (SELECT count(*)::int FROM tournament_players p WHERE p.tournament_id = t.id) AS players,
      EXISTS (SELECT 1 FROM tournament_players p WHERE p.tournament_id = t.id AND p.user_id = ${selfId}) AS joined
    FROM tournaments t
    WHERE (EXISTS (SELECT 1 FROM tournament_players p WHERE p.tournament_id = t.id AND p.user_id = ${selfId}) AND t.created_at > now() - interval '7 days' AND t.status <> 'cancelled')
       OR (t.status = 'open' AND t.created_at > now() - interval '2 days' AND (t.visibility = 'public'
           OR t.club_id IN (SELECT club_id FROM club_members WHERE user_id = ${selfId})))
    ORDER BY (t.status = 'running') DESC, (t.status = 'open') DESC, t.created_at DESC
    LIMIT 30`;
  return rows.map((r) => ({
    code: String(r.code), game: r.game_type as TournamentListItem['game'], size: Number(r.size), players: Number(r.players),
    status: r.status as TournamentListItem['status'], visibility: r.visibility === 'club' ? 'club' : 'public',
    joined: r.joined === true, owner: String(r.creator_id) === selfId,
  }));
}

export interface TournamentBonus { at: number; xp: number }
/** Champion XP per account (for levels and seasons). Empty before the migration. */
export async function loadTournamentBonuses(userId: string | null): Promise<Map<string, TournamentBonus[]>> {
  const out = new Map<string, TournamentBonus[]>();
  if (!(await tournamentsReady().catch(() => false))) return out;
  const s = await sql();
  const only = userId === null ? s`` : s`AND champion_id = ${userId}`;
  const rows = await s`SELECT champion_id, champion_xp, extract(epoch FROM finished_at) * 1000 AS at FROM tournaments
    WHERE status = 'finished' AND champion_id IS NOT NULL AND champion_xp > 0 ${only}`;
  for (const r of rows) {
    const k = String(r.champion_id);
    const list = out.get(k) ?? [];
    list.push({ at: Number(r.at), xp: Number(r.champion_xp) });
    out.set(k, list);
  }
  return out;
}
