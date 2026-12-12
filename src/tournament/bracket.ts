// ---------------------------------------------------------------------------
// Tournaments (Stage 59) — the pure bracket. No DB, no sockets, no clock reads.
//
// A tournament is rounds of tables of S seats (S = the game's table size). Every
// table sends ONE player on — its champion — so a tournament has S^k slots and k
// rounds: S=2 → 4 or 8 slots, S=3 → 3 or 9, S=4 → 4 or 16. Slots that nobody
// filled by the start are bots. A table of bots only is decided at once by lot;
// a human who has not sat down at their table by its deadline becomes a bot for
// the rest of the tournament (the technical loss of the design). Ties (two seats
// sharing the win) are broken by lot. Every lot comes from the stored seed, so a
// bracket replays the same from the same calls.
// ---------------------------------------------------------------------------

export const TOURNAMENT_GAMES = ['durak', 'fifty-one', 'deberc', 'king', 'hearts', 'tarneeb'] as const;
export type TournamentGame = typeof TOURNAMENT_GAMES[number];
export const isTournamentGame = (v: unknown): v is TournamentGame => typeof v === 'string' && (TOURNAMENT_GAMES as readonly string[]).includes(v);

/** Seats at one table: duels where the game allows it, else its smallest each-for-self table. */
export const TABLE_SIZE: Record<TournamentGame, number> = { durak: 2, 'fifty-one': 2, deberc: 3, king: 4, hearts: 4, tarneeb: 4 };
export const sizesFor = (g: TournamentGame): number[] => {
  const s = TABLE_SIZE[g];
  return s === 2 ? [4, 8] : [s, s * s];
};
/** Minutes a human has to sit down at their table once a round starts. */
export const SEAT_DEADLINE_MS = 5 * 60_000;
/** XP for the champion (outside the daily ceiling, counted in the season). */
export const CHAMPION_XP = { people: 150, bots: 50 } as const;

export interface Slot { userId: string | null; bot: boolean; absent?: boolean }
export type TableStatus = 'waiting' | 'playing' | 'done';
export interface Table { seats: number[]; status: TableStatus; roomCode: string | null; winner: number | null; byLot?: boolean }
export interface Round { tables: Table[]; startedAt: number; deadline: number }
export interface Bracket { game: TournamentGame; size: number; seed: number; slots: Slot[]; rounds: Round[]; champion: number | null }

// ── lots ────────────────────────────────────────────────────────────────────

/** mulberry32 step on the stored seed: returns [0,1) and advances the seed. */
function lot(b: Bracket): number {
  let t = (b.seed = (b.seed + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(b: Bracket, list: readonly T[]): T => list[Math.floor(lot(b) * list.length)];
function shuffle<T>(b: Bracket, list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(lot(b) * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

// ── building ────────────────────────────────────────────────────────────────

export function roundsFor(b: Pick<Bracket, 'game' | 'size'>): number {
  let n = b.size, r = 0;
  while (n > 1) { n /= TABLE_SIZE[b.game]; r++; }
  return r;
}
export const humanCount = (b: Bracket): number => b.slots.filter((s) => s.userId && !s.bot).length;

/** Fills the empty slots with bots, seats round 1 by lot and decides the bot-only tables. */
export function startBracket(game: TournamentGame, size: number, seed: number, userIds: string[], now: number): Bracket {
  if (!sizesFor(game).includes(size)) throw new Error('bad size');
  if (userIds.length > size) throw new Error('too many players');
  const b: Bracket = {
    game, size, seed: seed >>> 0, champion: null, rounds: [],
    slots: Array.from({ length: size }, (_, i) => (i < userIds.length ? { userId: userIds[i], bot: false } : { userId: null, bot: true })),
  };
  openRound(b, shuffle(b, b.slots.map((_, i) => i)), now);
  return b;
}

function openRound(b: Bracket, order: number[], now: number): void {
  const s = TABLE_SIZE[b.game];
  const tables: Table[] = [];
  for (let i = 0; i < order.length; i += s) tables.push({ seats: order.slice(i, i + s), status: 'waiting', roomCode: null, winner: null });
  b.rounds.push({ tables, startedAt: now, deadline: now + SEAT_DEADLINE_MS });
  for (const t of tables) if (t.seats.every((x) => b.slots[x].bot)) decide(b, t, t.seats, true);
  advance(b, now);
}

function decide(b: Bracket, t: Table, winners: readonly number[], byLot: boolean): void {
  t.winner = winners.length === 1 ? winners[0] : pick(b, winners);
  t.status = 'done';
  if (byLot || winners.length !== 1) t.byLot = true;
}

/** Opens the next round once every table of the current one is done; crowns the last. */
function advance(b: Bracket, now: number): void {
  const cur = b.rounds[b.rounds.length - 1];
  if (!cur || cur.tables.some((t) => t.status !== 'done')) return;
  const next = cur.tables.map((t) => t.winner!);
  if (next.length === 1) { b.champion = next[0]; return; }
  openRound(b, next, now);
}

// ── queries ─────────────────────────────────────────────────────────────────

export const currentRound = (b: Bracket): Round | null => (b.champion === null ? b.rounds[b.rounds.length - 1] ?? null : null);

/** The live table of this account (where it still has to play), or null. */
export function tableOf(b: Bracket, userId: string): { round: number; table: number; t: Table } | null {
  const r = currentRound(b);
  if (!r) return null;
  const slot = b.slots.findIndex((s) => s.userId === userId && !s.bot);
  if (slot < 0) return null;
  const ti = r.tables.findIndex((t) => t.status !== 'done' && t.seats.includes(slot));
  return ti < 0 ? null : { round: b.rounds.length - 1, table: ti, t: r.tables[ti] };
}

// ── moves (each returns true when something changed) ────────────────────────

export function attachRoom(b: Bracket, round: number, table: number, roomCode: string): boolean {
  const t = b.rounds[round]?.tables[table];
  if (!t || t.status === 'done' || t.roomCode === roomCode) return false;
  t.roomCode = roomCode;
  return true;
}
export function markPlaying(b: Bracket, round: number, table: number): boolean {
  const t = b.rounds[round]?.tables[table];
  if (!t || t.status !== 'waiting') return false;
  t.status = 'playing';
  return true;
}

/** A finished table: `winners` are slots (one, or several on a shared win). */
export function recordTable(b: Bracket, round: number, table: number, winners: readonly number[], now: number): boolean {
  const t = b.rounds[round]?.tables[table];
  if (!t || t.status === 'done' || round !== b.rounds.length - 1) return false;
  const valid = winners.filter((w) => t.seats.includes(w));
  decide(b, t, valid.length ? valid : t.seats, valid.length === 0);
  advance(b, now);
  return true;
}

/**
 * The deadline pass: humans of a WAITING table who are not seated by now become bots.
 * A table left with no humans is decided by lot; the rest are reported so the server
 * can start them with bots in the empty seats.
 */
export function sweepDeadline(b: Bracket, seated: (round: number, table: number) => readonly string[], now: number): { changed: boolean; startNow: number[] } {
  const r = currentRound(b);
  const out = { changed: false, startNow: [] as number[] };
  if (!r || now < r.deadline) return out;
  const round = b.rounds.length - 1;
  r.tables.forEach((t, ti) => {
    if (t.status !== 'waiting') return;
    const here = new Set(seated(round, ti));
    for (const x of t.seats) {
      const s = b.slots[x];
      if (!s.bot && s.userId && !here.has(s.userId)) { s.bot = true; s.absent = true; out.changed = true; }
    }
    if (t.seats.every((x) => b.slots[x].bot)) { decide(b, t, t.seats, true); out.changed = true; }
    else out.startNow.push(ti);
  });
  if (out.changed) advance(b, now);
  return out;
}

/** A table whose room is gone (server restart lost it) — decided by lot among its seats. */
export function abandonTable(b: Bracket, round: number, table: number, now: number): boolean {
  const t = b.rounds[round]?.tables[table];
  if (!t || t.status === 'done') return false;
  decide(b, t, t.seats, true);
  advance(b, now);
  return true;
}

/** Champion XP: more when people (not only bots) were in it. Null when no human champion. */
export function championXp(b: Bracket): number | null {
  if (b.champion === null) return null;
  const s = b.slots[b.champion];
  if (!s.userId || s.absent) return null;
  return humanCount(b) + b.slots.filter((x) => x.absent).length >= 2 ? CHAMPION_XP.people : CHAMPION_XP.bots;
}

/** Defensive read of a stored bracket (null when unusable). */
export function parseBracket(raw: unknown): Bracket | null {
  const o = raw as Bracket | null;
  if (!o || typeof o !== 'object' || !isTournamentGame(o.game) || !Array.isArray(o.slots) || !Array.isArray(o.rounds)) return null;
  if (!sizesFor(o.game).includes(o.size) || o.slots.length !== o.size) return null;
  return o;
}
