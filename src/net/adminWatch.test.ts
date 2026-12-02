// Stage 48 — an admin WATCHES a live game it takes no part in: full state for every
// game, the move log, the participation refusal, the audit entry, and no leak of the
// watch log to players (snapshot / summary / persistence).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addBot, applyBotTurn, applyTimeoutAction, autoAdvance, createRoom, publicScreenOf, roomSummary,
  serializeRoom, snapshot, startGame, addMember, type ServerRoom,
} from './serverCore';
import { GAME_CATALOG } from '../games/catalog';
import { buildWatchRoom } from '../../server/admin/watch';
import { buildWatchModel, cardsInHands, moveText } from '../admin/watchView';
import { setAdminRuntime } from '../../server/admin/runtime';
import type { AdminWatchRoom } from './admin';

const logRoomWatch = vi.fn(async () => {});
vi.mock('../../server/admin/store', () => ({
  isAdminUser: async (id: string) => (id === 'admin-1' ? { id, label: 'Admin' } : null),
  logRoomWatch: (...a: unknown[]) => (logRoomWatch as (...x: unknown[]) => Promise<void>)(...a),
}));

const ONLINE = Object.values(GAME_CATALOG).filter((g) => g.supportsOnline && g.status === 'available');

function botTable(gameType: string, players: number): ServerRoom {
  const room = createRoom({
    code: `W${gameType.slice(0, 3).toUpperCase()}`, gameType: gameType as never, playerCount: players,
    modeSelectionType: 'fixed', host: { clientId: 'h', reconnectToken: 'ht', name: 'Host', userId: 'player-acc' }, now: 1,
  });
  for (let i = 1; i < players; i++) addBot(room, 'h', { clientId: `b${i}`, reconnectToken: `bt${i}` });
  expect(startGame(room, { seed: 42, now: 1 }).ok).toBe(true);
  return room;
}

function drive(room: ServerRoom, steps: number): void {
  for (let i = 0; i < steps; i++) {
    if (publicScreenOf(room)) { autoAdvance(room, { seed: 100 + i, now: 2 }); continue; }
    if (!applyBotTurn(room).acted) applyTimeoutAction(room);
  }
}

describe('admin watch — full view of every online game', () => {
  for (const g of ONLINE) {
    it(`${g.id}: every seat's real cards, who acts, the moves`, () => {
      const room = botTable(g.id, g.minPlayers);
      drive(room, 6);
      const { view, userIds } = buildWatchRoom(room, 0);
      expect(userIds).toEqual(['player-acc']);
      expect(view.seats.map((s) => s.seat)).toEqual([...Array(g.minPlayers).keys()]);
      const model = buildWatchModel(view.state, view.seats, view.actingSeat);
      expect(cardsInHands(model), 'cards in hands').toBeGreaterThan(0);
      for (const s of model.seats) {
        expect(s.hand, `seat ${s.seat} hand`).not.toBeNull();
        for (const c of s.hand!) expect(c.rank === '?' && !c.joker, 'a hidden card in the admin view').toBe(false);
      }
      // the deal marker, then the moves, with increasing seq
      expect(view.moves[0]).toMatchObject({ seq: 1, seat: null, by: 'server', action: { type: 'DEAL' } });
      expect(view.moves.map((m) => m.seq)).toEqual([...Array(view.moves.length).keys()].map((k) => k + 1));
      expect(view.seq).toBe(view.moves.length);
      // incremental fetch: only newer moves
      expect(buildWatchRoom(room, view.seq).view.moves).toEqual([]);
      const line = moveText(view.moves[view.moves.length - 1], (s) => `P${s}`);
      expect(line).toMatch(/: [A-Z_]+/);
    });
  }

  it('the watch log never reaches players: not in the snapshot, the summary or persistence', () => {
    const room = botTable('hearts', 4);
    drive(room, 8);
    expect(room.watchLog!.length).toBeGreaterThan(1);
    for (const out of [snapshot(room), roomSummary(room), serializeRoom(room)]) {
      const json = JSON.stringify(out);
      expect(json).not.toContain('watchLog');
      expect(json).not.toContain('watchSeq');
    }
  });

  it('the log is a ring buffer (a long match cannot grow memory without bound)', () => {
    const room = botTable('durak', 2);
    drive(room, 2000);
    expect(room.watchLog!.length).toBeLessThanOrEqual(600);
  });
});

describe('GET /api/admin/live/:code/watch', () => {
  let rooms: Map<string, ServerRoom>;
  beforeEach(() => {
    logRoomWatch.mockClear();
    rooms = new Map();
    setAdminRuntime({
      liveRooms: () => [], closeRoom: () => false, connections: () => 0, onlineUserIds: () => [], kickUser: () => 0,
      watchRoom: (code, after) => { const r = rooms.get(code); return r ? buildWatchRoom(r, after) : null; },
    });
  });

  async function call(userId: string, path: string) {
    const { handleAdminRoutes } = await import('../../server/admin/routes');
    const out: { status: number; body: unknown } = { status: 0, body: null };
    const [p, q] = path.split('?');
    await handleAdminRoutes({
      req: {} as never, res: {} as never, path: p, method: 'GET', query: new URLSearchParams(q ?? ''),
      json: (status, body) => { out.status = status; out.body = body; },
      readBody: async () => ({}), resolveUserId: async () => userId,
    });
    return out;
  }

  it('an admin outside the room sees everything; the first open is written to the audit log', async () => {
    const room = botTable('tarneeb', 4);
    rooms.set(room.code, room);
    const first = await call('admin-1', `/api/admin/live/${room.code.toLowerCase()}/watch`);
    expect(first.status).toBe(200);
    const view = first.body as AdminWatchRoom;
    expect(view.gameType).toBe('tarneeb');
    expect(JSON.stringify(view.state)).not.toContain('"?"');
    expect(logRoomWatch).toHaveBeenCalledTimes(1);
    const next = await call('admin-1', `/api/admin/live/${room.code}/watch?after=${view.seq}`);
    expect(next.status).toBe(200);
    expect(logRoomWatch).toHaveBeenCalledTimes(1); // polling is not re-logged
  });

  it('refused when the admin\'s own account sits (or spectates) in that room', async () => {
    const room = botTable('king', 3);
    rooms.set(room.code, room);
    room.members.get('h')!.userId = 'admin-1';
    expect((await call('admin-1', `/api/admin/live/${room.code}/watch`)).status).toBe(403);

    const lobby = createRoom({ code: 'WSPC', gameType: 'durak', playerCount: 2, modeSelectionType: 'fixed', host: { clientId: 'x', reconnectToken: 'xt', name: 'X' }, now: 1 });
    addMember(lobby, { clientId: 'adm', reconnectToken: 'at', name: 'Adm', role: 'spectator', userId: 'admin-1' });
    rooms.set(lobby.code, lobby);
    expect((await call('admin-1', `/api/admin/live/${lobby.code}/watch`)).body).toEqual({ error: 'participating' });
    expect(logRoomWatch).not.toHaveBeenCalled();
  });

  it('a non-admin gets the same 404 as any unknown admin route; a closed room is 404', async () => {
    const room = botTable('preferans', 3);
    rooms.set(room.code, room);
    expect(await call('someone', `/api/admin/live/${room.code}/watch`)).toEqual({ status: 404, body: { error: 'not_found' } });
    expect((await call('admin-1', '/api/admin/live/NOPE/watch')).body).toEqual({ error: 'room_not_found' });
  });
});

describe('watch model details', () => {
  const seats = [0, 1].map((seat) => ({ seat, name: `P${seat}`, type: 'human' as const, connected: true, userId: null }));
  const c = (rank: string, suit: string) => ({ rank, suit });

  it('empty non-card arrays are not piles; empty card piles by name still are', () => {
    const m = buildWatchModel({ handsBySeat: [[c('A', 'spades')], []], winnerIds: [], discardPile: [], deck: [c('2', 'clubs')] }, seats, 1);
    expect(m.piles.map((p) => p.label)).toEqual(['discardPile', 'deck']);
    expect(m.seats[1].acting).toBe(true);
    expect(m.seats[0].hand).toEqual([c('A', 'spades')]);
  });

  it('{ player-N: … } records land on their seats (King scores / collected cards)', () => {
    const m = buildWatchModel({
      players: [{ hand: [c('K', 'hearts')] }, { hand: [] }],
      scores: { 'player-0': { playerId: 'player-0', total: -26 }, 'player-1': { playerId: 'player-1', total: 4 } },
      round: { collectedCards: { 'player-0': [], 'player-1': [c('Q', 'spades')] } },
    }, seats, null);
    expect(m.seats[0].numbers).toContainEqual({ label: 'scores.total', value: '-26' });
    expect(m.seats[1].extras).toContainEqual({ label: 'round.collectedCards', cards: [c('Q', 'spades')] });
    expect(m.piles).toEqual([]);
  });
});
