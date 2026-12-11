// Stage 53.2 — an absent player resigns after 5 minutes offline (online 51 only).
import { describe, it, expect, vi } from 'vitest';
import { createRoom, addMember, startGame, freezeOnlineMatch, markDisconnected, type ServerRoom } from './serverCore';
import { absentResignEligible, createAbsentResignScheduler, ABSENT_RESIGN_MS } from '../../server/absentResign';
import { runPermanentLeave, type PermanentLeaveDeps } from '../../server/permanentLeave';
import type { FiftyOneState } from '../games/fiftyOne/types';

let seq = 0;
function room(gameType: 'fifty-one' | 'durak' = 'fifty-one', humans: 2 | 3 = 2): ServerRoom {
  const r = createRoom({
    code: `A${(seq++).toString(36).toUpperCase()}`.padEnd(4, 'X').slice(0, 4),
    gameType, playerCount: humans, modeSelectionType: 'fixed',
    host: { clientId: 'c0', reconnectToken: 't0', name: 'P0', userId: 'u0' }, now: 1,
  });
  for (let i = 1; i < humans; i++) addMember(r, { clientId: `c${i}`, reconnectToken: `t${i}`, name: `P${i}`, userId: `u${i}` });
  expect(startGame(r, { seed: 9, now: 1 }).ok).toBe(true);
  freezeOnlineMatch(r, `m-${r.code}`, 1000)!.durable = true;
  return r;
}

function leaveDeps(r: ServerRoom): PermanentLeaveDeps {
  let n = 0;
  return {
    rooms: new Map([[r.code, r]]), dbEnabled: () => true,
    ensureDurableMatch: async () => 'already_exists', applyForfeit: async () => 'applied',
    detachClient: () => {}, closeRoom: () => {}, persist: () => {}, broadcastRoom: () => {}, advance: () => {},
    newIds: () => ({ clientId: `ai-${n}`, reconnectToken: `h-${n++}` }), now: () => 5_000,
  };
}

describe('who can be resigned for absence', () => {
  it('defaults to 5 minutes', () => expect(ABSENT_RESIGN_MS).toBe(300_000));

  it('only an offline seated human in an active online 51 match', () => {
    const r = room();
    expect(absentResignEligible(r, 'c1')).toBe(false); // still connected
    markDisconnected(r, 'c1');
    expect(absentResignEligible(r, 'c1')).toBe(true);
    expect(absentResignEligible(r, 'nobody')).toBe(false);
    const d = room('durak');
    markDisconnected(d, 'c1');
    expect(absentResignEligible(d, 'c1')).toBe(false); // other games: not yet
    const done = room();
    markDisconnected(done, 'c1');
    (done.gameState as FiftyOneState).phase = 'game_finished';
    expect(absentResignEligible(done, 'c1')).toBe(false);
  });
});

describe('the countdown', () => {
  it('fires once after the delay; a new disconnect restarts it; a reconnect makes it a no-op', () => {
    vi.useFakeTimers();
    try {
      const r = room();
      const expire = vi.fn((code: string, id: string) => absentResignEligible(r, id) && code === r.code);
      const s = createAbsentResignScheduler({ delayMs: 1000, expire });
      markDisconnected(r, 'c1');
      s.onDisconnect(r, 'c1');
      vi.advanceTimersByTime(600);
      s.onDisconnect(r, 'c1'); // a second drop restarts the clock
      vi.advanceTimersByTime(600);
      expect(expire).not.toHaveBeenCalled();
      vi.advanceTimersByTime(500);
      expect(expire).toHaveBeenCalledTimes(1);
      expect(expire).toHaveReturnedWith(true);
      expect(s.pending()).toBe(0);

      // Back online before the end → the expiry re-check says no.
      s.onDisconnect(r, 'c1');
      r.members.get('c1')!.connected = true;
      vi.advanceTimersByTime(1000);
      expect(expire).toHaveLastReturnedWith(false);
    } finally { vi.useRealTimers(); }
  });

  it('never starts for a connected member or another game', () => {
    const s = createAbsentResignScheduler({ delayMs: 1000, expire: () => {} });
    s.onDisconnect(room(), 'c1');
    const d = room('durak'); markDisconnected(d, 'c1'); s.onDisconnect(d, 'c1');
    expect(s.pending()).toBe(0);
  });

  it('on expiry the absent player resigns and the one who stayed wins', async () => {
    const r = room();
    markDisconnected(r, 'c1');
    expect(absentResignEligible(r, 'c1')).toBe(true);
    const res = await runPermanentLeave(r.code, 'c1', 'u1', leaveDeps(r));
    expect(res.ok).toBe(true);
    const st = r.gameState as FiftyOneState;
    expect(st.phase).toBe('game_finished');
    expect(st.winnerSeat).toBe(0);
    expect(st.resignedSeats?.[1]).toBe(true);
  });
});
