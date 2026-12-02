// ---------------------------------------------------------------------------
// Hearts online seam. Drives Hearts through the SAME server-authoritative
// functions the WS layer uses (startGame / applyActionRequest / applyBotTurn /
// applyTimeoutAction / autoAdvance / publicScreenOf / sanitizedStateFor /
// serialize+deserialize), plus the real WS CREATE_ROOM → START_GAME path.
// ---------------------------------------------------------------------------

import { describe, it, expect } from 'vitest';
import {
  createRoom, addMember, addBot, startGame, applyActionRequest, applyBotTurn, applyTimeoutAction,
  autoAdvance, publicScreenOf, actingMember, roomSummary, snapshot, sanitizedStateFor,
  serializeRoom, deserializeRoom, reconnectMember, markDisconnected, removeMember, type ServerRoom,
} from './serverCore';
import { handleClientMessage, type WsContext, type SessionRef } from '../../server/wsHandlers';
import { RoomSocialStore } from '../../server/roomSocial';
import { ConnectionLimiter, DEFAULT_RATE_LIMITS } from './rateLimit';
import type { ClientMessage, ErrorCode } from './messages';
import { getGameDefinition } from '../games/registry';
import { GAME_CATALOG } from '../games/catalog';
import { buildCreateIntent, firstConnectMessage } from './online';
import { seatOutcomesFor } from './onlineMatchOutcome';
import { isTrackedOnlineGame } from './onlineTracker';
import type { AnyGameAction } from '../games/anyGame';
import type { HeartsState } from '../games/hearts/types';
import type { Card } from '../models/types';

const def = getGameDefinition('hearts')!;
const asH = (s: unknown) => s as HeartsState;
const isHidden = (c: Card) => (c.rank as string) === '?';
const bot = (s: HeartsState): AnyGameAction => def.botAction(s) as AnyGameAction;

function humanRoom(seed: number, target?: number): { room: ServerRoom; clientForSeat: (seat: number) => string } {
  const room = createRoom({
    code: 'HRTS', gameType: 'hearts', playerCount: 4, modeSelectionType: 'fixed',
    host: { clientId: 'c0', reconnectToken: 't0', name: 'P0' }, now: 1,
    ...(target ? { heartsTargetScore: target } : {}),
  });
  for (let i = 1; i < 4; i++) addMember(room, { clientId: `c${i}`, reconnectToken: `t${i}`, name: `P${i}` });
  expect(startGame(room, { seed, now: 1 }).ok).toBe(true);
  const clientForSeat = (seat: number) => {
    for (const [cid, m] of room.members) if (m.seatIndex === seat) return cid;
    throw new Error(`no client at seat ${seat}`);
  };
  return { room, clientForSeat };
}

function botRoom(seed: number): ServerRoom {
  const room = createRoom({
    code: 'HRTB', gameType: 'hearts', playerCount: 4, modeSelectionType: 'fixed',
    host: { clientId: 'host', reconnectToken: 'ht', name: 'Host' }, now: 1, heartsTargetScore: 50,
  });
  for (let i = 1; i < 4; i++) addBot(room, 'host', { clientId: `bot-${i}`, reconnectToken: `bt-${i}` });
  expect(startGame(room, { seed, now: 1 }).ok).toBe(true);
  return room;
}

describe('Hearts online (serverCore)', () => {
  it('the catalog/definition make Hearts an online, stat-recording 4-player game', () => {
    expect(GAME_CATALOG.hearts).toMatchObject({ minPlayers: 4, maxPlayers: 4, supportsOnline: true, status: 'available' });
    expect(def.recordsStats).toBe(true);
    expect(def.supportedPlayerCounts).toEqual([4]);
  });

  it('start: deals a passing hand, records a card-free deal audit, carries the host target', () => {
    const { room } = humanRoom(5, 50);
    const s = asH(room.gameState);
    expect(s.phase).toBe('passing');
    expect(s.targetScore).toBe(50);
    expect(room.dealLog).toHaveLength(1);
    const rec = JSON.stringify(room.dealLog[0]);
    for (const c of s.handsBySeat.flat()) expect(rec).not.toContain(`"${c.rank}${c.suit}`);
    expect(room.dealLog[0]).toMatchObject({ roundIndex: 1, dealerIndex: s.dealerSeat, modeId: null });
    expect(snapshot(room).heartsTargetScore).toBe(50);
    expect(roomSummary(room).heartsTargetScore).toBe(50);
    expect(publicScreenOf(room)).toBeNull();
  });

  it('pass: only the acting seat may pick; picks are hidden from everyone else', () => {
    const { room, clientForSeat } = humanRoom(7);
    const s = asH(room.gameState);
    const seat = s.currentSeat;
    const other = clientForSeat((seat + 1) % 4);
    expect(applyActionRequest(room, other, bot(s)).ok).toBe(false);
    expect(applyActionRequest(room, clientForSeat(seat), bot(s)).ok).toBe(true);
    const after = asH(room.gameState);
    expect(after.passPicks[seat]).toHaveLength(3);
    for (let v = 0; v < 4; v++) {
      const view = asH(sanitizedStateFor(room, clientForSeat(v)));
      if (v === seat) expect(view.passPicks[seat]!.some(isHidden)).toBe(false);
      else expect(view.passPicks[seat]!.every(isHidden)).toBe(true);
    }
  });

  it('client lifecycle / malformed actions are rejected (START_GAME, START_NEXT_HAND, garbage)', () => {
    const { room, clientForSeat } = humanRoom(9);
    const actor = clientForSeat(asH(room.gameState).currentSeat);
    const before = room.gameState;
    for (const a of [
      { type: 'START_GAME', playerNames: ['a', 'b', 'c', 'd'] }, { type: 'START_NEXT_HAND' },
      null, 'x', { type: 'PASS_CARDS', cards: 'nope' }, { type: 'PLAY_CARD', card: { suit: 'x' } },
    ]) {
      expect(applyActionRequest(room, actor, a as unknown as AnyGameAction).ok).toBe(false);
    }
    expect(room.gameState).toBe(before);
  });

  it('play through the authorised path: pass → 2♣ lead → hand_complete advanced by the server', () => {
    const { room } = humanRoom(11);
    let guard = 0;
    while (asH(room.gameState).phase !== 'hand_complete' && guard++ < 500) {
      const m = actingMember(room)!;
      expect(applyActionRequest(room, m.clientId, bot(asH(room.gameState))).ok).toBe(true);
      const s = asH(room.gameState);
      if (s.phase === 'playing' && s.tricksPlayed === 0 && s.currentTrick!.plays.length === 1) {
        expect(s.currentTrick!.plays[0].card).toMatchObject({ suit: 'clubs', rank: '2' });
      }
    }
    expect(publicScreenOf(room)).toBe('round_scoring');
    expect(actingMember(room)).toBeNull();
    expect(applyBotTurn(room).acted).toBe(false);
    expect(autoAdvance(room, { seed: 77, now: 2 })).toBe(true);
    const s = asH(room.gameState);
    expect(s.handNumber).toBe(2);
    expect(s.passDir).toBe('right');
    expect(room.dealLog).toHaveLength(2);
  });

  it('a timed-out human gets a legal automatic move (pass and play)', () => {
    const { room } = humanRoom(13);
    for (let i = 0; i < 6; i++) expect(applyTimeoutAction(room).acted).toBe(true);
    expect(asH(room.gameState).phase).toBe('playing');
  });

  it('reconnect snapshot is redacted to the reconnecting seat and survives persistence', () => {
    const { room, clientForSeat } = humanRoom(15);
    for (let i = 0; i < 4 + 5; i++) applyTimeoutAction(room); // full pass + a few cards
    const c2 = clientForSeat(2);
    markDisconnected(room, c2);
    const restored = deserializeRoom(JSON.parse(JSON.stringify(serializeRoom(room))))!;
    expect(restored.gameType).toBe('hearts');
    const m = reconnectMember(restored, room.members.get(c2)!.reconnectToken)!;
    expect(m.seatIndex).toBe(2);
    const view = asH(sanitizedStateFor(restored, m.clientId));
    const real = asH(restored.gameState);
    expect(view.handsBySeat[2]).toEqual(real.handsBySeat[2]);
    for (const seat of [0, 1, 3]) {
      expect(view.handsBySeat[seat].every(isHidden)).toBe(true);
      expect(view.received[seat]).toBeNull();
    }
    expect(view.received[2]).toEqual(real.received[2]);
  });

  it('a host + 3 bots table plays a whole match to the end and yields per-seat outcomes', () => {
    const room = botRoom(17);
    let guard = 0;
    while (!def.isFinished(room.gameState) && guard++ < 20_000) {
      if (publicScreenOf(room)) { autoAdvance(room, { seed: 900 + guard }); continue; }
      expect(applyBotTurn(room).acted || applyTimeoutAction(room).acted).toBe(true); // host seat 0 is human
    }
    const s = asH(room.gameState);
    expect(s.phase).toBe('game_finished');
    const out = seatOutcomesFor('hearts', s)!;
    expect([...out.values()].filter((o) => o === 'win').length).toBe(s.winnerSeats.length);
    expect(isTrackedOnlineGame('hearts')).toBe(true);
    expect(room.dealLog.length).toBe(s.handNumber);
  });
});

describe('Hearts online (WS CREATE_ROOM → START_GAME)', () => {
  function fresh() {
    const rooms = new Map<string, ServerRoom>();
    const errors: ErrorCode[] = [];
    let n = 0;
    const ctx: WsContext = {
      rooms, sockets: new Map(), social: new RoomSocialStore(),
      send: () => {}, sendError: (_s, code) => { errors.push(code); },
      broadcastRoom: () => {}, broadcastToRoom: () => {}, broadcastAndAdvance: () => {},
      sendChatHistory: () => {}, persistRoom: () => {}, welcome: () => {},
      handleLeave: (room, clientId) => { removeMember(room, clientId); },
      makeRoomCode: () => `R${++n}`, logRoomEvent: () => {}, logLatestDeal: () => {},
    };
    const sessionRef: SessionRef = { value: null };
    const limiter = new ConnectionLimiter(DEFAULT_RATE_LIMITS, 0);
    const run = (msg: ClientMessage) => handleClientMessage(ctx, {} as never, sessionRef, () => {}, msg, limiter);
    return { rooms, errors, sessionRef, run };
  }

  it('the host intent carries gameType + target; the server stores a normalised target', () => {
    const msg = firstConnectMessage(buildCreateIntent({ gameType: 'hearts', name: 'H', modeSelectionType: 'fixed', heartsTargetScore: 50 }));
    expect(msg).toMatchObject({ t: 'CREATE_ROOM', gameType: 'hearts', heartsTargetScore: 50 });
    const { sessionRef, run } = fresh();
    run(msg);
    expect(sessionRef.value!.room).toMatchObject({ gameType: 'hearts', playerCount: 4, heartsTargetScore: 50 });
    const bad = fresh();
    bad.run({ t: 'CREATE_ROOM', name: 'H', modeSelectionType: 'fixed', gameType: 'hearts', heartsTargetScore: 73 } as ClientMessage);
    expect(bad.sessionRef.value!.room.heartsTargetScore).toBe(100);
  });

  it('host + 3 bots → START_GAME builds a server-authoritative HeartsState', () => {
    const { sessionRef, run, errors } = fresh();
    run({ t: 'CREATE_ROOM', name: 'H', modeSelectionType: 'fixed', gameType: 'hearts' } as ClientMessage);
    for (let i = 0; i < 3; i++) run({ t: 'ADD_BOT' } as ClientMessage);
    run({ t: 'START_GAME' } as ClientMessage);
    expect(errors).toEqual([]);
    const s = asH(sessionRef.value!.room.gameState);
    expect(s.gameType).toBe('hearts');
    expect(s.handsBySeat.map((h) => h.length)).toEqual([13, 13, 13, 13]);
  });
});
