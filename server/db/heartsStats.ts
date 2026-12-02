// ---------------------------------------------------------------------------
// Hearts stats repository. Mirrors server/db/fiftyOneStats.ts.
//
// Called from the WS server when an ONLINE Hearts match reaches `game_finished`.
// It lifts the score-only result into durable rows (games → game_players) and
// increments the per-(user, game_type='hearts') `user_stats` cache. ONE
// transaction, IDEMPOTENT via `games.game_key`. Requires Postgres; imported
// DYNAMICALLY on the finish path only. Bots (no user_id) are skipped. NO private
// state — final totals, the winners (ties share first place), hands played and
// public telemetry counters only. NO schema migration: the free-text `game_type`
// column already accepts 'hearts' (as it did for every earlier game).
// ---------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { eq, and, desc, asc } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import type { HeartsState } from '../../src/games/hearts/types';
import {
  isFinishedHeartsGame, summarizeFinishedHeartsGame, computeHeartsStatDeltas,
  type HeartsFinishedSummary, type HeartsStatDelta, type HeartsStatsView,
} from '../../src/net/heartsStats';
import { games, gamePlayers, userStats, users, userSettings } from './schema';
import { getDb } from './client';
import type { SeatUsers, RecordResult } from './stats';
import { matchScoped } from './stats';

const HEARTS = 'hearts';
const HEARTS_RULESET = 'hearts-v1';
const HEARTS_STATS_VERSION = 1;

async function database(): Promise<PostgresJsDatabase> {
  const conn = await getDb();
  if (!conn) throw new Error('Hearts stats repository requires DATABASE_URL (Postgres). It is opt-in.');
  return conn.db as PostgresJsDatabase;
}

/** Deterministic per-game identity: room code + hands + final totals + winners. */
function gameKey(roomCode: string, summary: HeartsFinishedSummary): string {
  const outcome = `${summary.handsPlayed}|${summary.finalScores.join(':')}`;
  const winners = [...summary.winners].sort().join(',');
  return createHash('sha256').update(`${HEARTS}|${roomCode}|${outcome}|${winners}`).digest('hex');
}

interface HeartsStatsBlob {
  totalScore: number;
  bestScore: number; // +Infinity sentinel when no games yet (lower is better)
  moonsShot: number;
  qsTaken: number;
  cleanHands: number;
  tricksTaken: number;
  pointsTaken: number;
  gamesWithoutQueen: number;
}

/** Reads the Hearts stats JSONB, defaulting missing counters safely. Pure. */
export function readHeartsStats(raw: unknown): HeartsStatsBlob {
  const o = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {};
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    totalScore: num(o.totalScore, 0),
    bestScore: num(o.bestScore, Number.POSITIVE_INFINITY),
    moonsShot: num(o.moonsShot, 0),
    qsTaken: num(o.qsTaken, 0),
    cleanHands: num(o.cleanHands, 0),
    tricksTaken: num(o.tricksTaken, 0),
    pointsTaken: num(o.pointsTaken, 0),
    gamesWithoutQueen: num(o.gamesWithoutQueen, 0),
  };
}

function serializeHeartsStats(s: HeartsStatsBlob): Record<string, unknown> {
  const out: Record<string, unknown> = {
    v: HEARTS_STATS_VERSION,
    totalScore: s.totalScore,
    moonsShot: s.moonsShot,
    qsTaken: s.qsTaken,
    cleanHands: s.cleanHands,
    tricksTaken: s.tricksTaken,
    pointsTaken: s.pointsTaken,
    gamesWithoutQueen: s.gamesWithoutQueen,
  };
  if (Number.isFinite(s.bestScore)) out.bestScore = s.bestScore;
  return out;
}

/** Records a finished online Hearts match; idempotent. Mirrors recordFinishedFiftyOneGame. */
export async function recordFinishedHeartsGame(
  roomCode: string,
  state: HeartsState,
  seatUsers: SeatUsers,
  /** (Stage 48.2) The room's per-match id: a rematch in the same room with the same outcome is a NEW row. */
  matchId: string | null = null,
): Promise<RecordResult> {
  if (!isFinishedHeartsGame(state)) return { recorded: false };
  const summary = summarizeFinishedHeartsGame(state);
  if (summary.players.length === 0) return { recorded: false };

  const deltas = computeHeartsStatDeltas(summary);
  const deltaByPlayer = new Map(deltas.map((d) => [d.playerId, d]));
  const key = matchScoped(gameKey(roomCode, summary), matchId);
  // A sole winner's user id for the games row; a shared first place → null.
  const winnerUserId = summary.winnerSeats.length === 1 ? (seatUsers.get(summary.winnerSeats[0]) ?? null) : null;

  const db = await database();
  return db.transaction(async (tx) => {
    const inserted = await tx.insert(games).values({
      gameKey: key,
      roomCode,
      gameType: HEARTS,
      rulesetId: HEARTS_RULESET,
      playerCount: summary.playerCount,
      status: 'finished',
      winnerUserId,
      result: {
        winnerSeats: summary.winnerSeats,
        winners: summary.winners,
        finalScores: summary.finalScores,
        handsPlayed: summary.handsPlayed,
        targetScore: summary.targetScore,
      },
    }).onConflictDoNothing({ target: games.gameKey }).returning({ id: games.id });

    if (inserted.length === 0) return { recorded: false };
    const gameId = inserted[0].id;

    await tx.insert(gamePlayers).values(summary.players.map((p) => ({
      gameId,
      seatIndex: p.seatIndex,
      playerId: p.playerId,
      userId: seatUsers.get(p.seatIndex) ?? null,
      name: p.name,
      avatar: p.avatar ?? null,
      type: p.type,
      finalTotal: p.finalScore,
      isWinner: p.isWinner,
    })));

    let humanPlayers = 0;
    for (const p of summary.players) {
      const userId = seatUsers.get(p.seatIndex) ?? null;
      if (!userId || p.type === 'ai') continue;
      const delta = deltaByPlayer.get(p.playerId);
      if (!delta) continue;
      humanPlayers++;
      await upsertHeartsUserStats(tx, userId, delta);
    }
    return { recorded: true, gameId, humanPlayers };
  });
}

async function upsertHeartsUserStats(tx: PostgresJsDatabase, userId: string, delta: HeartsStatDelta): Promise<void> {
  const cur = (await tx.select().from(userStats)
    .where(and(eq(userStats.userId, userId), eq(userStats.gameType, HEARTS)))
    .limit(1))[0];
  const prev = readHeartsStats(cur?.stats);
  const nextStats = serializeHeartsStats({
    totalScore: prev.totalScore + delta.finalScore,
    bestScore: Math.min(prev.bestScore, delta.finalScore),
    moonsShot: prev.moonsShot + delta.moonsShot,
    qsTaken: prev.qsTaken + delta.qsTaken,
    cleanHands: prev.cleanHands + delta.cleanHands,
    tricksTaken: prev.tricksTaken + delta.tricksTaken,
    pointsTaken: prev.pointsTaken + delta.pointsTaken,
    gamesWithoutQueen: prev.gamesWithoutQueen + (delta.noQueenGame ? 1 : 0),
  });
  const now = new Date();
  const values = {
    userId,
    gameType: HEARTS,
    gamesPlayed: (cur?.gamesPlayed ?? 0) + 1,
    gamesWon: (cur?.gamesWon ?? 0) + (delta.won ? 1 : 0),
    gamesLost: (cur?.gamesLost ?? 0) + (delta.lost ? 1 : 0),
    roundsPlayed: (cur?.roundsPlayed ?? 0) + delta.handsPlayed,
    stats: nextStats,
    lastPlayedAt: now,
    updatedAt: now,
  };
  await tx.insert(userStats).values(values).onConflictDoUpdate({
    target: [userStats.userId, userStats.gameType],
    set: {
      gamesPlayed: values.gamesPlayed,
      gamesWon: values.gamesWon,
      gamesLost: values.gamesLost,
      roundsPlayed: values.roundsPlayed,
      stats: values.stats,
      lastPlayedAt: now,
      updatedAt: now,
    },
  });
}

function pct(n: number, d: number): number | null {
  return d > 0 ? Math.round((n / d) * 100) : null;
}
function avg(total: number, count: number): number | null {
  return count > 0 ? Math.round(total / count) : null;
}

function toHeartsStatsView(
  row: { gamesPlayed: number; gamesWon: number; gamesLost: number; roundsPlayed: number; lastPlayedAt: Date | null } | null,
  blob: HeartsStatsBlob,
): HeartsStatsView {
  const gamesPlayed = row?.gamesPlayed ?? 0;
  return {
    gameType: 'hearts',
    gamesPlayed,
    gamesWon: row?.gamesWon ?? 0,
    gamesLost: row?.gamesLost ?? 0,
    winRate: pct(row?.gamesWon ?? 0, gamesPlayed),
    roundsPlayed: row?.roundsPlayed ?? 0,
    totalScore: blob.totalScore,
    averageScore: avg(blob.totalScore, gamesPlayed),
    bestScore: Number.isFinite(blob.bestScore) ? blob.bestScore : null,
    moonsShot: blob.moonsShot,
    qsTaken: blob.qsTaken,
    cleanHands: blob.cleanHands,
    tricksTaken: blob.tricksTaken,
    pointsTaken: blob.pointsTaken,
    gamesWithoutQueen: blob.gamesWithoutQueen,
    lastGameAt: row?.lastPlayedAt ? row.lastPlayedAt.toISOString() : null,
  };
}

/** Reads a user's cached Hearts stats as a full derived view. */
export async function getHeartsStats(userId: string): Promise<HeartsStatsView> {
  const db = await database();
  const row = (await db.select().from(userStats)
    .where(and(eq(userStats.userId, userId), eq(userStats.gameType, HEARTS)))
    .limit(1))[0];
  return toHeartsStatsView(row ?? null, readHeartsStats(row?.stats));
}

/** Public Hearts leaderboard row — display fields + counters (no userId). */
export interface HeartsLeaderboardEntry {
  displayName: string | null;
  avatar: string | null;
  gamesPlayed: number;
  gamesWon: number;
  winRate: number | null;
  averageScore: number | null;
  bestScore: number | null;
  moonsShot: number;
  lastGameAt: string | null;
  self: boolean;
}

/** Top players by wins (then games played). Public fields only; `self` marks the caller. */
export async function getHeartsLeaderboard(
  limit = 20, selfUserId: string | null = null,
): Promise<HeartsLeaderboardEntry[]> {
  const db = await database();
  const rows = await db.select({
    userId: userStats.userId,
    displayName: users.displayName,
    avatar: userSettings.avatar,
    gamesPlayed: userStats.gamesPlayed,
    gamesWon: userStats.gamesWon,
    stats: userStats.stats,
    lastPlayedAt: userStats.lastPlayedAt,
  }).from(userStats)
    .innerJoin(users, eq(users.id, userStats.userId))
    .leftJoin(userSettings, eq(userSettings.userId, userStats.userId))
    .where(eq(userStats.gameType, HEARTS))
    .orderBy(desc(userStats.gamesWon), desc(userStats.gamesPlayed), asc(userStats.updatedAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  return rows.map((r) => {
    const blob = readHeartsStats(r.stats);
    return {
      displayName: r.displayName,
      avatar: r.avatar ?? null,
      gamesPlayed: r.gamesPlayed,
      gamesWon: r.gamesWon,
      winRate: pct(r.gamesWon, r.gamesPlayed),
      averageScore: avg(blob.totalScore, r.gamesPlayed),
      bestScore: Number.isFinite(blob.bestScore) ? blob.bestScore : null,
      moonsShot: blob.moonsShot,
      lastGameAt: r.lastPlayedAt ? r.lastPlayedAt.toISOString() : null,
      self: selfUserId != null && r.userId === selfUserId,
    };
  });
}
