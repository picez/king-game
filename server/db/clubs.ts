// ---------------------------------------------------------------------------
// Clubs repository (Stage 58, migration 0021). One club per account; the club
// row goes when its last member leaves; a leaving owner hands the club to the
// longest-standing member. Every write runs in one transaction. Before the
// migration the tables are missing and every call reports `unavailable`.
// ---------------------------------------------------------------------------

import { randomInt } from 'node:crypto';
import type { Sql } from 'postgres';
import { getDb } from './client';
import { CLUB_MAX_MEMBERS, isClubEmblem, normalizeClubCode, sanitizeClubName, type ClubBoardRow, type ClubError, type MyClub } from '../../src/net/clubs';

export class ClubFailure extends Error { constructor(readonly code: ClubError) { super(code); } }

async function sql(): Promise<Sql> {
  const conn = await getDb();
  if (!conn) throw new ClubFailure('unavailable');
  return conn.sql as unknown as Sql;
}

let ready: boolean | null = null;
/** True once migration 0021 is in. Cached when true (tables never go away). */
export async function clubsReady(): Promise<boolean> {
  if (ready) return true;
  const s = await sql();
  const [r] = await s`SELECT to_regclass('public.club_members') IS NOT NULL AS ok`;
  ready = r?.ok === true;
  return ready;
}
async function need(): Promise<Sql> {
  if (!(await clubsReady())) throw new ClubFailure('unavailable');
  return sql();
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');

export async function clubIdOf(userId: string): Promise<string | null> {
  const s = await need();
  const [r] = await s`SELECT club_id FROM club_members WHERE user_id = ${userId}`;
  return r ? String(r.club_id) : null;
}

/** Same club (the room-invite check, next to friendship). False before the migration. */
export async function sameClub(a: string, b: string): Promise<boolean> {
  if (a === b || !(await clubsReady())) return false;
  const s = await sql();
  const [r] = await s`SELECT 1 FROM club_members x JOIN club_members y ON y.club_id = x.club_id WHERE x.user_id = ${a} AND y.user_id = ${b}`;
  return !!r;
}

export interface ClubDeps { isOnline(userId: string): boolean; seasonPoints(): Promise<Map<string, number>> }

export async function getMyClub(userId: string, deps: ClubDeps): Promise<MyClub | null> {
  const s = await need();
  const [c] = await s`SELECT c.id, c.name, c.emblem, c.invite_code FROM club_members m JOIN clubs c ON c.id = m.club_id WHERE m.user_id = ${userId}`;
  if (!c) return null;
  const rows = await s`
    SELECT m.user_id, m.role, u.display_name, st.avatar FROM club_members m
    JOIN users u ON u.id = m.user_id LEFT JOIN user_settings st ON st.user_id = m.user_id
    WHERE m.club_id = ${c.id} ORDER BY m.joined_at`;
  const points = await deps.seasonPoints();
  const members = rows.map((r) => {
    const id = String(r.user_id);
    return { userId: id, displayName: (r.display_name as string | null) ?? null, avatar: (r.avatar as string | null) ?? null, owner: r.role === 'owner', online: deps.isOnline(id), points: points.get(id) ?? 0, self: id === userId };
  }).sort((a, b) => b.points - a.points);
  const total = members.reduce((n, m) => n + m.points, 0);
  const board = await clubBoard(userId, deps);
  const rank = board.findIndex((r) => r.mine);
  return {
    name: String(c.name), emblem: String(c.emblem), code: String(c.invite_code),
    owner: members.some((m) => m.self && m.owner), members, points: total, rank: rank >= 0 ? rank + 1 : null,
  };
}

export async function createClub(userId: string, rawName: unknown, rawEmblem: unknown): Promise<void> {
  const name = sanitizeClubName(rawName);
  if (!name || !isClubEmblem(rawEmblem)) throw new ClubFailure('bad_name');
  const s = await need();
  await s.begin(async (tx) => {
    const [mine] = await tx`SELECT 1 FROM club_members WHERE user_id = ${userId} FOR UPDATE`;
    if (mine) throw new ClubFailure('already_in_club');
    const [taken] = await tx`SELECT 1 FROM clubs WHERE lower(name) = lower(${name})`;
    if (taken) throw new ClubFailure('name_taken');
    let code = newCode();
    for (let i = 0; i < 5 && (await tx`SELECT 1 FROM clubs WHERE invite_code = ${code}`).length; i++) code = newCode();
    const [c] = await tx`INSERT INTO clubs (name, emblem, invite_code) VALUES (${name}, ${rawEmblem}, ${code}) RETURNING id`;
    await tx`INSERT INTO club_members (user_id, club_id, role) VALUES (${userId}, ${c.id}, 'owner')`;
  }).catch((e: unknown) => {
    // Two creates racing: the unique indexes decide (name, or the one-club-per-account key).
    if ((e as { code?: string })?.code === '23505') {
      throw new ClubFailure(String((e as { constraint_name?: string }).constraint_name ?? '').includes('name') ? 'name_taken' : 'already_in_club');
    }
    throw e;
  });
}

export async function joinClub(userId: string, rawCode: unknown): Promise<void> {
  const code = normalizeClubCode(rawCode);
  if (!code) throw new ClubFailure('bad_code');
  const s = await need();
  await s.begin(async (tx) => {
    const [c] = await tx`SELECT id FROM clubs WHERE invite_code = ${code} FOR UPDATE`;
    if (!c) throw new ClubFailure('not_found');
    const [mine] = await tx`SELECT club_id FROM club_members WHERE user_id = ${userId}`;
    if (mine) throw new ClubFailure('already_in_club');
    const [n] = await tx`SELECT count(*)::int AS n FROM club_members WHERE club_id = ${c.id}`;
    if (Number(n?.n) >= CLUB_MAX_MEMBERS) throw new ClubFailure('full');
    await tx`INSERT INTO club_members (user_id, club_id) VALUES (${userId}, ${c.id})`;
  });
}

/** Leaves; a leaving owner hands over to the longest-standing member; the last one closes the club. */
export async function leaveClub(userId: string): Promise<void> {
  const s = await need();
  await s.begin(async (tx) => {
    const [m] = await tx`SELECT club_id, role FROM club_members WHERE user_id = ${userId} FOR UPDATE`;
    if (!m) return;
    await tx`DELETE FROM club_members WHERE user_id = ${userId}`;
    const [next] = await tx`SELECT user_id FROM club_members WHERE club_id = ${m.club_id} ORDER BY joined_at LIMIT 1`;
    if (!next) { await tx`DELETE FROM clubs WHERE id = ${m.club_id}`; return; }
    if (m.role === 'owner') await tx`UPDATE club_members SET role = 'owner' WHERE user_id = ${next.user_id}`;
  });
}

export async function removeMember(ownerId: string, memberId: unknown): Promise<void> {
  if (typeof memberId !== 'string' || memberId === ownerId) throw new ClubFailure('not_found');
  const s = await need();
  await s.begin(async (tx) => {
    const [o] = await tx`SELECT club_id FROM club_members WHERE user_id = ${ownerId} AND role = 'owner'`;
    if (!o) throw new ClubFailure('not_owner');
    const del = await tx`DELETE FROM club_members WHERE user_id = ${memberId} AND club_id = ${o.club_id} RETURNING 1`;
    if (del.length === 0) throw new ClubFailure('not_found');
  });
}

/** Clubs of the season by their members' XP (top 20). */
export async function clubBoard(selfUserId: string | null, deps: Pick<ClubDeps, 'seasonPoints'>): Promise<ClubBoardRow[]> {
  const s = await need();
  const rows = await s`SELECT c.id, c.name, c.emblem, m.user_id FROM clubs c JOIN club_members m ON m.club_id = c.id`;
  const points = await deps.seasonPoints();
  const by = new Map<string, ClubBoardRow & { id: string }>();
  for (const r of rows) {
    const id = String(r.id);
    const row = by.get(id) ?? { id, name: String(r.name), emblem: String(r.emblem), members: 0, points: 0, mine: false };
    row.members++;
    row.points += points.get(String(r.user_id)) ?? 0;
    if (selfUserId && String(r.user_id) === selfUserId) row.mine = true;
    by.set(id, row);
  }
  return [...by.values()].sort((a, b) => b.points - a.points || b.members - a.members || a.name.localeCompare(b.name))
    .slice(0, 20).map(({ id: _id, ...r }) => r);
}
