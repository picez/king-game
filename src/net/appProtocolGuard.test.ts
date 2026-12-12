// ---------------------------------------------------------------------------
// Stage 51.9 — protocol guard for store-app builds.
//
// An installed app build keeps speaking the protocol it shipped with for months. This
// test PINS what an app build relies on: every ClientMessage / ServerMessage `t`
// discriminant in src/net/messages.ts, and the response fields of the app's auth
// endpoints (/api/guest-session, /api/app/login-ticket, /api/app/session).
//
// CHANGING THIS LIST REQUIRES A DELIBERATE UPDATE + A MIN_APP_VERSION DECISION:
//   • removing / renaming a message type or response field breaks installed apps —
//     either keep it, or ship a new app and raise MIN_APP_VERSION so old builds get
//     UPDATE_REQUIRED instead of silently misbehaving;
//   • adding a type is backward-compatible (old apps ignore it) — just append it here.
// ---------------------------------------------------------------------------

import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ClientMessage, ServerMessage } from './messages';

const CLIENT_TYPES = [
  'CREATE_ROOM', 'JOIN_ROOM', 'RECONNECT', 'RECLAIM_ROOM', 'FIND_MY_ROOMS', 'SET_TIMER', 'LIST_ROOMS',
  'LEAVE_ROOM', 'KICK_MEMBER', 'ADD_BOT', 'UPDATE_SETTINGS', 'START_GAME', 'ACTION_REQUEST', 'HOST_STATE',
  'SEND_REACTION', 'SEND_CHAT', 'SEND_CHAT_MEDIA', 'FRIEND_INVITE', 'VOICE_JOIN', 'VOICE_LEAVE',
  'VOICE_SIGNAL_OFFER', 'VOICE_SIGNAL_ANSWER', 'VOICE_SIGNAL_ICE', 'VOICE_MUTE_STATE', 'REMATCH_READY',
  'REMATCH_DECLINE', 'POKER_REBUY_REQUEST', 'POKER_REBUY_DECLINE', 'LEAVE_GAME_PERMANENTLY', 'PING',
  'APP_STATE', // Stage 52.7 — added; deploy the server first (an older server would answer it with BAD_MESSAGE)
  'TOURNAMENT_SEAT', // Stage 59 — added (server and web ship together)
] as const;

const SERVER_TYPES = [
  'POKER_REBUY_RESULT', 'PERMANENT_LEAVE_ACCEPTED', 'WELCOME', 'ROOM_UPDATE', 'ROOMS_LIST', 'MY_ROOMS',
  'STATE_UPDATE', 'ACTION_FORWARD', 'UPDATE_REQUIRED', 'ERROR', 'KICKED', 'REACTION', 'CHAT', 'CHAT_HISTORY',
  'FRIEND_INVITE_RECEIVED', 'FRIEND_PRESENCE', 'REMATCH_STATE', 'VOICE_PEERS', 'VOICE_PEER_JOINED',
  'VOICE_PEER_LEFT', 'VOICE_SIGNAL_OFFER', 'VOICE_SIGNAL_ANSWER', 'VOICE_SIGNAL_ICE', 'VOICE_MUTE_STATE', 'PONG',
] as const;

// Compile-time half (client typecheck): the pinned lists equal the unions exactly.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const clientExact: Same<(typeof CLIENT_TYPES)[number], ClientMessage['t']> = true;
const serverExact: Same<(typeof SERVER_TYPES)[number], ServerMessage['t']> = true;

/** The `t: '…'` literals of one exported union in messages.ts (runtime half). */
function unionTypes(src: string, name: string): string[] {
  const start = src.indexOf(`export type ${name} =`);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = src.indexOf('\nexport ', start + 1);
  const block = src.slice(start, end < 0 ? undefined : end);
  return [...block.matchAll(/\{\s*t:\s*'([A-Z_]+)'/g)].map((m) => m[1]);
}

describe('app protocol guard — WebSocket message types (Stage 51.9)', () => {
  const src = readFileSync(join(process.cwd(), 'src/net/messages.ts'), 'utf8');

  it('the compile-time pins hold', () => {
    expect(clientExact && serverExact).toBe(true);
  });

  it('every pinned ClientMessage type still exists (none removed / renamed)', () => {
    const now = new Set(unionTypes(src, 'ClientMessage'));
    expect(CLIENT_TYPES.filter((t) => !now.has(t))).toEqual([]);
    expect([...now].sort()).toEqual([...CLIENT_TYPES].sort());
  });

  it('every pinned ServerMessage type still exists (none removed / renamed)', () => {
    const now = new Set(unionTypes(src, 'ServerMessage'));
    expect(SERVER_TYPES.filter((t) => !now.has(t))).toEqual([]);
    expect([...now].sort()).toEqual([...SERVER_TYPES].sort());
  });
});

// ── HTTP response shapes the app reads (DB repos mocked; no Postgres needed) ──────────

const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}$/;
const GUEST = { id: 'g-1', guestKey: 'gk', displayName: null, isGuest: true };

vi.mock('../../server/db/users', () => ({
  getOrCreateGuest: vi.fn(async () => GUEST),
  getProfile: vi.fn(async () => ({ ...GUEST, settings: { lang: 'en' } })),
}));
vi.mock('../../server/db/sessions', () => ({
  createSession: vi.fn(async () => undefined),
  findValidSession: vi.fn(async () => null),
}));
vi.mock('../../server/admin/store', () => ({ isBanned: vi.fn(async () => false) }));
vi.mock('../../server/db/appLogin', () => ({
  issueLoginCode: vi.fn(async () => 'TICKET_raw_value_0123456789abcdefABCDEF'),
  consumeLoginCode: vi.fn(async () => ({ userId: 'acct-1', challenge: 'c', guestUserId: null })),
}));

function req(url: string, body: unknown): IncomingMessage {
  const r = Readable.from([Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
  Object.assign(r, {
    method: 'POST', url, socket: { remoteAddress: '127.0.0.1' },
    headers: { 'x-app-version': '1.0.0', origin: 'https://localhost', host: 'king-game-cqgd.onrender.com' },
  });
  return r;
}
async function post(url: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const { handleApiRequest } = await import('../../server/api');
  const out = { status: 0, body: {} as Record<string, unknown> };
  const res = {
    headersSent: false,
    setHeader: () => {},
    writeHead(status: number) { out.status = status; this.headersSent = true; return this; },
    end(payload?: string) { if (payload) out.body = JSON.parse(payload); },
  } as unknown as ServerResponse;
  await handleApiRequest(req(url, body), res);
  return out;
}

describe('app protocol guard — auth response fields (Stage 51.9)', () => {
  const prevDb = process.env.DATABASE_URL;
  beforeEach(() => { process.env.DATABASE_URL = 'postgres://unused:unused@127.0.0.1:1/unused'; });
  afterAll(() => { if (prevDb === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = prevDb; });

  it('/api/guest-session (app mode) answers authenticated, guestKey, user, settings, token', async () => {
    const r = await post('/api/guest-session', { guestKey: 'gk' });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['authenticated', 'guestKey', 'settings', 'token', 'user']);
    expect(Object.keys(r.body.user as object).sort()).toEqual(['displayName', 'id', 'isGuest']);
    expect(r.body.token).toMatch(TOKEN_RE);
  });

  it('/api/app/login-ticket answers { ticket }', async () => {
    const r = await post('/api/app/login-ticket', { codeChallenge: 'A'.repeat(43) });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body)).toEqual(['ticket']);
  });

  it('/api/app/session answers { token }', async () => {
    const r = await post('/api/app/session', { code: 'some-code', verifier: 'v'.repeat(43) });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body)).toEqual(['token']);
    expect(r.body.token).toMatch(TOKEN_RE);
  });
});
