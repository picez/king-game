// ---------------------------------------------------------------------------
// Tournament runtime (Stage 59): the live brackets of running tournaments, the
// tables' rooms, and the deadline sweep. Single Node instance → one in-memory
// copy per running tournament, every move serialized per tournament and saved
// to Postgres right after. The bracket rules are pure (src/tournament/bracket.ts).
//
// A table's room is created by the first of its humans to press «Сісти за стіл»
// (TOURNAMENT_SEAT); the others land in the same room. It starts by itself once
// every expected human is seated, bots taking the bot seats; at the deadline it
// starts with whoever came. Strangers cannot take a player seat there, and the
// host has no start/kick/add-bot buttons that matter (all refused server-side).
// ---------------------------------------------------------------------------

import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  addBot, addMember, createRoom, reclaimMemberByUserId, roomTimerInfo, sanitizedStateFor, startGame,
  type ServerRoom,
} from '../src/net/serverCore';
import { getGameDefinition } from '../src/games/registry';
import { seatOutcomesFor } from '../src/net/onlineMatchOutcome';
import {
  abandonTable, attachRoom, markPlaying, recordTable, sweepDeadline, tableOf, TABLE_SIZE, type Bracket,
} from '../src/tournament/bracket';
import { normalizeTournamentCode } from '../src/tournament/api';
import { hashReconnectToken } from './reconnectToken';
import type { SessionRef, WsContext } from './wsHandlers';

interface Live { id: string; code: string; bracket: Bracket }
const live = new Map<string, Live>(); // by tournament id
const locks = new Map<string, Promise<unknown>>();

function locked<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(id) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(id, next.catch(() => {}));
  return next;
}

let ctxRef: WsContext | null = null;
const repo = () => import('./db/tournaments');

/** Boot: load every running tournament; then sweep every 20 s. */
export async function initTournaments(ctx: WsContext): Promise<void> {
  ctxRef = ctx;
  try {
    for (const t of await (await repo()).loadRunning()) live.set(t.id, t);
  } catch (err) {
    console.error('[King] tournaments not loaded →', String((err as Error)?.message ?? err).split('\n')[0].slice(0, 200));
  }
  setInterval(() => { void sweepAll(); }, 20_000).unref?.();
}

export const liveBracket = (id: string): Bracket | null => live.get(id)?.bracket ?? null;
export function adoptStarted(t: Live): void { live.set(t.id, t); }

async function save(t: Live): Promise<void> {
  try { await (await repo()).saveBracket(t.id, t.bracket); } catch (err) {
    console.error('[King] tournament not saved', t.code, '→', String((err as Error)?.message ?? err).split('\n')[0].slice(0, 200));
  }
  if (t.bracket.champion !== null) live.delete(t.id);
}

// ── rooms ───────────────────────────────────────────────────────────────────

const gameOptions = (b: Bracket) => ({
  gameType: b.game,
  playerCount: TABLE_SIZE[b.game] as 2 | 3 | 4,
  variant: b.game === 'durak' ? 'simple' as const : undefined,
  matchSize: b.game === 'deberc' ? 'small' as const : undefined,
  tarneebVariant: b.game === 'tarneeb' ? 'solo' as const : undefined,
});

function seatedUserIds(room: ServerRoom): string[] {
  return [...room.members.values()].filter((m) => m.role === 'player' && m.type === 'human' && m.userId).map((m) => m.userId!);
}
function roomOf(round: number, table: number, t: Live): ServerRoom | null {
  const code = t.bracket.rounds[round]?.tables[table]?.roomCode;
  const room = code ? ctxRef?.rooms.get(code) : undefined;
  return room && room.tournament?.id === t.id && room.tournament.round === round && room.tournament.table === table ? room : null;
}

/** Bots into the empty seats, then the game; maps seats to bracket slots for the finish. */
function startTable(t: Live, round: number, table: number, room: ServerRoom): void {
  const ctx = ctxRef!;
  if (room.started) return;
  const host = [...room.members.values()].find((m) => m.isHost);
  if (!host) return;
  // A human who walked away before the start gives the seat back to a bot.
  const tb = t.bracket.rounds[round].tables[table];
  while ([...room.members.values()].filter((m) => m.role === 'player').length < room.playerCount) {
    if (!addBot(room, host.clientId, { clientId: randomUUID(), reconnectToken: randomUUID() }).ok) break;
  }
  const res = startGame(room, { now: Date.now() });
  if (!res.ok) return;
  const players = [...room.members.values()].filter((m) => m.role === 'player' && m.seatIndex !== null);
  const seatSlots: number[] = new Array(room.playerCount).fill(-1);
  const free = [...tb.seats];
  for (const m of players) {
    if (m.type !== 'human' || !m.userId) continue;
    const slot = free.find((x) => t.bracket.slots[x].userId === m.userId && !t.bracket.slots[x].bot);
    if (slot === undefined) continue;
    seatSlots[m.seatIndex!] = slot;
    free.splice(free.indexOf(slot), 1);
  }
  for (const m of players) if (seatSlots[m.seatIndex!] === -1) seatSlots[m.seatIndex!] = free.shift() ?? -1;
  room.tournament = { ...room.tournament!, seatSlots };
  markPlaying(t.bracket, round, table);
  ctx.beginOnlineMatch?.(room);
  ctx.logLatestDeal(room);
  ctx.broadcastRoom(room);
  ctx.broadcastAndAdvance(room, { turnAdvanced: true });
  ctx.persistRoom(room);
  void save(t);
}

function maybeStart(t: Live, round: number, table: number, room: ServerRoom): void {
  const tb = t.bracket.rounds[round]?.tables[table];
  if (!tb || tb.status !== 'waiting' || room.started) return;
  const expected = tb.seats.map((x) => t.bracket.slots[x]).filter((s) => !s.bot && s.userId).map((s) => s.userId!);
  const here = new Set(seatedUserIds(room));
  if (expected.every((u) => here.has(u))) startTable(t, round, table, room);
}

/** Called from the finish path of every room: a tournament table records its champion. */
export function onRoomFinished(room: ServerRoom): void {
  const info = room.tournament;
  const state = room.gameState;
  if (!info || !state || !info.seatSlots) return;
  const t = live.get(info.id);
  if (!t) return;
  void locked(t.id, async () => {
    const def = getGameDefinition(room.gameType);
    if (!def?.isFinished(state)) return;
    const outcomes = seatOutcomesFor(room.gameType, state);
    const winners: number[] = [];
    for (const [seat, o] of outcomes ?? []) if (o === 'win' && info.seatSlots![seat] >= 0) winners.push(info.seatSlots![seat]);
    if (recordTable(t.bracket, info.round, info.table, winners, Date.now())) await save(t);
  });
}

// ── TOURNAMENT_SEAT ─────────────────────────────────────────────────────────

export async function handleTournamentSeat(
  socket: WebSocket, sessionRef: SessionRef, attachIdentity: () => void,
  getAccountUserId: () => Promise<string | null>, msg: { code?: unknown; name?: unknown; avatar?: unknown },
): Promise<void> {
  const ctx = ctxRef;
  if (!ctx) return;
  const uid = await getAccountUserId();
  if (!uid) return ctx.sendError(socket, 'NOT_SIGNED_IN', 'Sign in to play a tournament');
  const code = normalizeTournamentCode(msg.code);
  const t = code ? [...live.values()].find((x) => x.code === code) : undefined;
  if (!t) return ctx.sendError(socket, 'ROOM_NOT_FOUND', 'This tournament has no table for you now');
  await locked(t.id, async () => {
    const mine = tableOf(t.bracket, uid);
    if (!mine) return ctx.sendError(socket, 'ROOM_NOT_FOUND', 'No table for you in this round');
    let room = roomOf(mine.round, mine.table, t);
    const name = typeof msg.name === 'string' && msg.name.trim() ? msg.name.trim().slice(0, 20) : 'Player';
    const avatar = typeof msg.avatar === 'string' ? msg.avatar.slice(0, 16) : undefined;
    const leaveCurrent = () => {
      if (sessionRef.value && sessionRef.value.room !== room) { ctx.handleLeave(sessionRef.value.room, sessionRef.value.clientId); sessionRef.value = null; }
    };
    let clientId: string;
    let token = randomUUID();
    const existing = room ? reclaimMemberByUserId(room, uid) : null;
    if (room && existing) {
      leaveCurrent();
      clientId = existing.clientId;
      existing.reconnectToken = hashReconnectToken(token);
    } else if (room) {
      if (room.started) return ctx.sendError(socket, 'ILLEGAL_ACTION', 'Your table has already started');
      leaveCurrent();
      clientId = randomUUID();
      const res = addMember(room, { clientId, reconnectToken: hashReconnectToken(token), name, avatar, userId: uid });
      if (!res.ok) return ctx.sendError(socket, res.error!, 'Cannot sit at the table');
    } else {
      leaveCurrent();
      clientId = randomUUID();
      token = randomUUID();
      room = createRoom({
        code: ctx.makeRoomCode(), ...gameOptions(t.bracket), modeSelectionType: 'fixed',
        host: { clientId, reconnectToken: hashReconnectToken(token), name, avatar, userId: uid },
      });
      room.tournament = { id: t.id, code: t.code, round: mine.round, table: mine.table };
      ctx.rooms.set(room.code, room);
      if (attachRoom(t.bracket, mine.round, mine.table, room.code)) await save(t);
    }
    ctx.sockets.set(clientId, socket);
    sessionRef.value = { room, clientId };
    attachIdentity();
    ctx.welcome(socket, room.members.get(clientId)!, room, token);
    ctx.broadcastRoom(room);
    if (room.gameState) ctx.send(socket, { t: 'STATE_UPDATE', state: sanitizedStateFor(room, clientId), timer: roomTimerInfo(room, Date.now()) });
    ctx.sendChatHistory(socket, room.code);
    ctx.persistRoom(room);
    maybeStart(t, mine.round, mine.table, room);
  });
}

// ── the sweep ───────────────────────────────────────────────────────────────

async function sweepAll(now = Date.now()): Promise<void> {
  for (const t of [...live.values()]) {
    await locked(t.id, async () => {
      let changed = false;
      const round = t.bracket.rounds.length - 1;
      const r = t.bracket.rounds[round];
      if (!r || t.bracket.champion !== null) return;
      r.tables.forEach((tb, ti) => {
        const room = roomOf(round, ti, t);
        // A finished room whose result did not reach us (a restart in between).
        if (tb.status === 'playing' && room?.gameState && room.tournament?.seatSlots && getGameDefinition(room.gameType)?.isFinished(room.gameState)) {
          onRoomFinished(room);
        } else if (tb.status === 'playing' && !room) {
          changed = abandonTable(t.bracket, round, ti, now) || changed;
        } else if (tb.status === 'waiting' && tb.roomCode && !room) {
          tb.roomCode = null; changed = true; // the room was cleaned up before anyone else came
        }
      });
      const res = sweepDeadline(t.bracket, (rr, ti) => {
        const room = roomOf(rr, ti, t);
        return room ? seatedUserIds(room) : [];
      }, now);
      changed = changed || res.changed;
      for (const ti of res.startNow) {
        const room = roomOf(round, ti, t);
        if (room) startTable(t, round, ti, room);
      }
      if (changed) await save(t);
    });
  }
}

/** Tests. */
export const __test = { live, sweepAll, maybeStart, setCtx: (c: WsContext | null) => { ctxRef = c; } };
