import { describe, it, expect, beforeEach } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleApiRequest } from '../../server/api';

// Verifies the HTTP API degrades gracefully with NO database: every /api/* route
// returns a clean 503 and never throws, so the server/lobby/local/guest-online
// paths are unaffected. No driver is loaded (repos are imported only when DB-on).

interface Captured { status: number; headers: Record<string, string>; body: unknown; }

function mockReq(method: string, url: string, headers: Record<string, string> = {}): IncomingMessage {
  return { method, url, headers, socket: { remoteAddress: '127.0.0.1' } } as unknown as IncomingMessage;
}

function mockRes(): { res: ServerResponse; out: Captured } {
  const out: Captured = { status: 0, headers: {}, body: undefined };
  const res = {
    headersSent: false,
    setHeader: () => {},
    writeHead(status: number, headers: Record<string, string> = {}) { out.status = status; out.headers = headers; this.headersSent = true; return this; },
    end(body?: string) { if (body) { try { out.body = JSON.parse(body); } catch { out.body = body; } } },
  } as unknown as ServerResponse;
  return { res, out };
}

describe('HTTP API with no DATABASE_URL', () => {
  beforeEach(() => { delete process.env.DATABASE_URL; });

  it('returns 503 db_disabled for a read route (GET /api/me)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/me'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 for a mutating route before any CSRF/DB work (POST /api/guest-session)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('POST', '/api/guest-session'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 db_disabled for the Durak stats route (GET /api/games/durak/stats)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games/durak/stats'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 db_disabled for the Deberc stats route (GET /api/games/deberc/stats)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games/deberc/stats'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 db_disabled for the Tarneeb stats route (GET /api/games/tarneeb/stats)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games/tarneeb/stats'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 db_disabled for the Tarneeb leaderboard route (GET /api/games/tarneeb/leaderboard)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games/tarneeb/leaderboard'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 db_disabled for the Preferans stats route (GET /api/games/preferans/stats)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games/preferans/stats'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 db_disabled for the Preferans leaderboard route (GET /api/games/preferans/leaderboard)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games/preferans/leaderboard'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 db_disabled for the 51 stats route (GET /api/games/fifty-one/stats)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games/fifty-one/stats'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('returns 503 db_disabled for the 51 leaderboard route (GET /api/games/fifty-one/leaderboard)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games/fifty-one/leaderboard'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('db_disabled');
  });

  it('answers CORS preflight (OPTIONS) with 204 even without a DB', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('OPTIONS', '/api/settings'), res);
    expect(out.status).toBe(204);
  });

  it('returns 503 oauth_disabled for the Google scaffold routes', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/auth/google/start'), res);
    expect(out.status).toBe(503);
    expect((out.body as { error: string }).error).toBe('oauth_disabled');
  });

  it('serves the STATIC game catalog (GET /api/games) even with no DB', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(mockReq('GET', '/api/games'), res);
    expect(out.status).toBe(200);
    const body = out.body as { games: { id: string; status: string; supportsLocal: boolean; supportsOnline: boolean }[] };
    expect(Array.isArray(body.games)).toBe(true);
    expect(body.games.map((g) => g.id)).toEqual(['king', 'durak', 'deberc', 'tarneeb', 'preferans', 'fifty-one', 'poker', 'hearts']);
    // 51 is listed publicly as available — local + online on (Stage 30.7).
    const fiftyOne = body.games.find((g) => g.id === 'fifty-one')!;
    expect(fiftyOne.status).toBe('available');
    expect(fiftyOne.supportsLocal).toBe(true);
    expect(fiftyOne.supportsOnline).toBe(true);
    const king = body.games.find((g) => g.id === 'king')!;
    const durak = body.games.find((g) => g.id === 'durak')!;
    expect(king.status).toBe('available');
    expect(king.supportsOnline).toBe(true);
    expect(durak.status).toBe('available'); // released (Stage 9.13)
    expect(durak.supportsLocal).toBe(true);
    expect(durak.supportsOnline).toBe(true);
    // Tarneeb is playable local + online (released with stats) since Stage 10.8.
    const tarneeb = body.games.find((g) => g.id === 'tarneeb')!;
    expect(tarneeb.status).toBe('available');
    expect(tarneeb.supportsLocal).toBe(true);
    expect(tarneeb.supportsOnline).toBe(true);
    // Preferans (Stage 19.7) is released — startable local AND online.
    const preferans = body.games.find((g) => g.id === 'preferans')!;
    expect(preferans.status).toBe('available');
    expect(preferans.supportsLocal).toBe(true);
    expect(preferans.supportsOnline).toBe(true);
    // Public shape only — no internal fields leak.
    expect('rulesDoc' in king).toBe(false);
    expect('rulesDoc' in preferans).toBe(false);
  });
});
