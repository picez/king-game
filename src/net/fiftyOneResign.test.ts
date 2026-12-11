// ---------------------------------------------------------------------------
// Stage 53 — 51 resignation (owner decision 2026-12-11): a player who leaves an
// online 51 match for good is OUT of the match (no bot plays the seat on), and when
// one seat is left standing the match ends with that seat as the winner.
// ---------------------------------------------------------------------------

import { describe, it, expect, vi } from 'vitest';
import {
  createRoom, addMember, startGame, freezeOnlineMatch, applyActionRequest, isRoomFinished,
  type ServerRoom,
} from './serverCore';
import { runPermanentLeave, type PermanentLeaveDeps } from '../../server/permanentLeave';
import { fiftyOneReducer } from '../games/fiftyOne/engine';
import { checkFiftyOneInvariants } from '../games/fiftyOne/invariants';
import { fiftyOneStandingsCompare } from '../ui/fiftyOne/fiftyOneStandings';
import type { FiftyOneState } from '../games/fiftyOne/types';

let seq = 0;
function room51(humans: 2 | 3 | 4): ServerRoom {
  const room = createRoom({
    code: `R${(seq++).toString(36).toUpperCase()}`.padEnd(4, 'X').slice(0, 4),
    gameType: 'fifty-one', playerCount: humans, modeSelectionType: 'fixed',
    host: { clientId: 'c0', reconnectToken: 't0', name: 'P0', userId: 'u0' }, now: 1,
  });
  for (let i = 1; i < humans; i++) addMember(room, { clientId: `c${i}`, reconnectToken: `t${i}`, name: `P${i}`, userId: `u${i}` });
  expect(startGame(room, { seed: 11, now: 1 }).ok).toBe(true);
  freezeOnlineMatch(room, `match-${room.code}`, 1000)!.durable = true;
  return room;
}

function deps(room: ServerRoom): { deps: PermanentLeaveDeps; advance: ReturnType<typeof vi.fn> } {
  const advance = vi.fn();
  let n = 0;
  return {
    advance,
    deps: {
      rooms: new Map([[room.code, room]]),
      dbEnabled: () => true,
      ensureDurableMatch: async () => 'already_exists',
      applyForfeit: async () => 'applied',
      detachClient: () => {},
      closeRoom: () => {},
      persist: () => {},
      broadcastRoom: () => {},
      advance,
      newIds: () => ({ clientId: `ai-${n}`, reconnectToken: `ai-hash-${n++}` }),
      now: () => 5_000,
    },
  };
}

const st = (room: ServerRoom) => room.gameState as FiftyOneState;
const clientOfSeat = (room: ServerRoom, seat: number) =>
  [...room.members.values()].find((m) => m.seatIndex === seat)!.clientId;

describe('51 RESIGN reducer', () => {
  const started = (): FiftyOneState => fiftyOneReducer(null, {
    type: 'START_GAME', playerNames: ['A', 'B', 'C'], playerTypes: ['human', 'human', 'human'], dealerSeat: 0,
  }) as FiftyOneState;

  it('takes the seat out at once, keeps every card accounted for, ranks it last', () => {
    const s0 = started();
    const out = s0.currentSeat === 0 ? 2 : 0; // a seat NOT on the clock
    const s = fiftyOneReducer(s0, { type: 'RESIGN', seat: out })!;
    expect(s.eliminatedSeats[out]).toBe(true);
    expect(s.resignedSeats?.[out]).toBe(true);
    expect(s.handsBySeat[out]).toEqual([]);
    expect(s.phase).toBe('playing');
    expect(s.currentSeat).toBe(s0.currentSeat);
    expect(checkFiftyOneInvariants(s)).toEqual([]);
    expect(s.eliminationOrder).toEqual([[out]]);
  });

  it('on the resigner\'s turn the next active seat starts a fresh turn (draw step)', () => {
    const s0 = started();
    const s = fiftyOneReducer(s0, { type: 'RESIGN', seat: s0.currentSeat })!;
    expect(s.currentSeat).not.toBe(s0.currentSeat);
    expect(s.eliminatedSeats[s.currentSeat]).toBe(false);
    expect(s.turnStep).toBe('draw');
    expect(checkFiftyOneInvariants(s)).toEqual([]);
  });

  it('one seat left standing wins the match; a second resign of the same seat is a no-op', () => {
    const s1 = fiftyOneReducer(started(), { type: 'RESIGN', seat: 0 })!;
    expect(fiftyOneReducer(s1, { type: 'RESIGN', seat: 0 })).toBe(s1);
    expect(fiftyOneReducer(s1, { type: 'RESIGN', seat: 7 })).toBe(s1);
    const s2 = fiftyOneReducer(s1, { type: 'RESIGN', seat: 2 })!;
    expect(s2.phase).toBe('game_finished');
    expect(s2.winnerSeat).toBe(1);
  });

  it('a resigner ranks below a seat knocked out on points', () => {
    const s0 = started();
    const s = fiftyOneReducer({ ...s0, eliminatedSeats: [false, true, false], eliminationOrder: [[1]],
      handsBySeat: s0.handsBySeat.map((h, i) => (i === 1 ? [] : h)),
      drawPile: [...s0.handsBySeat[1], ...s0.drawPile] }, { type: 'RESIGN', seat: 2 })!;
    expect(s.winnerSeat).toBe(0);
    const order = [0, 1, 2].sort(fiftyOneStandingsCompare(s));
    expect(order).toEqual([0, 1, 2]);
  });
});

describe('51 permanent leave = resignation', () => {
  it('a client can never send RESIGN', () => {
    const room = room51(3);
    const before = room.gameState;
    const acting = clientOfSeat(room, st(room).currentSeat);
    const other = st(room).currentSeat === 0 ? 1 : 0;
    expect(applyActionRequest(room, acting, { type: 'RESIGN', seat: other } as never)).toEqual({ ok: false, error: 'ILLEGAL_ACTION' });
    expect(room.gameState).toBe(before);
  });

  it('2 humans: the leaver resigns and the one who stayed wins', async () => {
    const room = room51(2);
    const h = deps(room);
    const res = await runPermanentLeave(room.code, 'c1', 'u1', h.deps);
    expect(res).toEqual({ ok: true, kind: 'takeover' });
    expect(st(room).phase).toBe('game_finished');
    expect(st(room).winnerSeat).toBe(0);
    expect(st(room).resignedSeats?.[1]).toBe(true);
    expect(isRoomFinished(room)).toBe(true);
    // Advancing is what records the result; the finish is no new turn.
    expect(h.advance).toHaveBeenCalledWith(room, false);
  });

  it('3 humans: the match goes on without the leaver; a turn it held passes with a fresh deadline', async () => {
    const room = room51(3);
    const seat = st(room).currentSeat;
    const h = deps(room);
    await runPermanentLeave(room.code, clientOfSeat(room, seat), `u${seat}`, h.deps);
    const s = st(room);
    expect(s.phase).toBe('playing');
    expect(s.eliminatedSeats[seat]).toBe(true);
    expect(s.currentSeat).not.toBe(seat);
    expect(h.advance).toHaveBeenCalledWith(room, true);
    expect(checkFiftyOneInvariants(s)).toEqual([]);
  });

  it('3 humans, not on the clock: the current turn and its deadline are untouched', async () => {
    const room = room51(3);
    const cur = st(room).currentSeat;
    const seat = cur === 0 ? 1 : 0;
    const h = deps(room);
    await runPermanentLeave(room.code, clientOfSeat(room, seat), `u${seat}`, h.deps);
    expect(st(room).currentSeat).toBe(cur);
    expect(st(room).eliminatedSeats[seat]).toBe(true);
    expect(h.advance).toHaveBeenCalledWith(room, false);
  });
});
