import { describe, expect, it, vi } from 'vitest';
import { startBracket, tableOf, SEAT_DEADLINE_MS } from '../tournament/bracket';
import { applyBotTurn, autoAdvance, takeoverSeatWithAi, type ServerRoom } from './serverCore';
import { getGameDefinition } from '../games/registry';
import { __test, adoptStarted, handleTournamentSeat, onRoomFinished } from '../../server/tournaments';
import type { WsContext } from '../../server/wsHandlers';

vi.spyOn(console, 'error').mockImplementation(() => {}); // no DB here: saves log and move on

function fakeCtx() {
  const rooms = new Map<string, ServerRoom>();
  const errors: string[] = [];
  let n = 0;
  const noop = () => {};
  const ctx = {
    rooms, sockets: new Map(), social: {} as never,
    send: noop, sendError: (_s: unknown, code: string) => { errors.push(code); }, broadcastRoom: noop, broadcastToRoom: noop,
    broadcastAndAdvance: noop, sendChatHistory: noop, persistRoom: noop, beginOnlineMatch: noop, welcome: noop,
    handleLeave: noop, makeRoomCode: () => `T${String(++n).padStart(3, '0')}`, logRoomEvent: noop, logLatestDeal: noop,
  } as unknown as WsContext;
  return { ctx, rooms, errors };
}
const sock = {} as never;
const flush = () => new Promise((r) => setTimeout(r, 0));

function playOut(room: ServerRoom): void {
  for (const m of [...room.members.values()]) {
    if (m.type === 'human') takeoverSeatWithAi(room, m.clientId, { clientId: `${m.clientId}-ai`, reconnectToken: 'x' });
  }
  for (let i = 0; i < 5000 && !getGameDefinition(room.gameType)!.isFinished(room.gameState as never); i++) {
    if (!applyBotTurn(room).acted && !autoAdvance(room)) break;
  }
}

describe('tournament runtime (Stage 59)', () => {
  it('seat → auto start with bots → finish → the bracket records the table', async () => {
    const { ctx, rooms, errors } = fakeCtx();
    __test.setCtx(ctx);
    const b = startBracket('durak', 4, 21, ['a'], Date.now());
    adoptStarted({ id: 't1', code: 'ABC234', bracket: b });
    const ref = { value: null };
    await handleTournamentSeat(sock, ref, () => {}, async () => 'a', { code: 'abc234', name: 'A' });
    expect(errors).toEqual([]);
    expect(rooms.size).toBe(1);
    const room = [...rooms.values()][0];
    expect(room.started).toBe(true); // the opponent is a bot → no one to wait for
    expect(room.tournament?.seatSlots?.every((x) => x >= 0)).toBe(true);
    const mine = tableOf(b, 'a')!;
    expect(mine.t.status).toBe('playing');
    playOut(room);
    onRoomFinished(room);
    await flush(); await flush();
    expect(b.rounds[0].tables[mine.table].status).toBe('done');
    expect(b.rounds).toHaveLength(2); // both semis done → the final is open
  });

  it('a stranger cannot sit; a table waits for its second human, then starts', async () => {
    const { ctx, rooms, errors } = fakeCtx();
    __test.setCtx(ctx);
    const ids = ['a', 'b'];
    let b = startBracket('durak', 4, 1, ids, Date.now());
    for (let seed = 2; tableOf(b, 'a')!.t.seats.join() !== tableOf(b, 'b')?.t.seats.join(); seed++) b = startBracket('durak', 4, seed, ids, Date.now());
    adoptStarted({ id: 't2', code: 'XYZ234', bracket: b });
    await handleTournamentSeat(sock, { value: null }, () => {}, async () => 'zed', { code: 'XYZ234', name: 'Z' });
    expect(errors).toEqual(['ROOM_NOT_FOUND']);
    await handleTournamentSeat(sock, { value: null }, () => {}, async () => 'a', { code: 'XYZ234', name: 'A' });
    const room = [...rooms.values()][0];
    expect(room.started).toBe(false);
    await handleTournamentSeat(sock, { value: null }, () => {}, async () => 'b', { code: 'XYZ234', name: 'B' });
    expect(rooms.size).toBe(1);
    expect(room.started).toBe(true);
  });

  it('the deadline starts a table with whoever came and drops the rest', async () => {
    const { ctx, rooms } = fakeCtx();
    __test.setCtx(ctx);
    const ids = ['a', 'b'];
    let b = startBracket('durak', 4, 1, ids, Date.now());
    for (let seed = 2; tableOf(b, 'a')!.t.seats.join() !== tableOf(b, 'b')?.t.seats.join(); seed++) b = startBracket('durak', 4, seed, ids, Date.now());
    __test.live.clear();
    adoptStarted({ id: 't3', code: 'DDD234', bracket: b });
    await handleTournamentSeat(sock, { value: null }, () => {}, async () => 'a', { code: 'DDD234', name: 'A' });
    const room = [...rooms.values()][0];
    expect(room.started).toBe(false);
    await __test.sweepAll(Date.now() + SEAT_DEADLINE_MS + 1);
    expect(room.started).toBe(true);
    expect(b.slots.find((s) => s.userId === 'b')!.absent).toBe(true);
  });
});
