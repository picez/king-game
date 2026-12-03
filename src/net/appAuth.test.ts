// Stage 51.2 — bearer-token sessions for the store app (server/appAuth.ts).
// Pure tests over fake IncomingMessage objects + source-shape guards on the wiring in
// server/api.ts / server/index.ts. The web cookie path must stay exactly as before.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  APP_ORIGINS, WS_APP_PROTOCOL, bearerFrom, appVersionFrom, pickProtocol,
  hasSessionCookie, isAppOrigin,
} from '../../server/appAuth';
import { handleApiRequest } from '../../server/api';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUv_-0123456789xyz';

function req(headers: Record<string, string | string[] | undefined>, method = 'GET', url = '/api/me'): IncomingMessage {
  return { method, url, headers, socket: { remoteAddress: '127.0.0.1' }, on: () => {} } as unknown as IncomingMessage;
}

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('APP_ORIGINS / WS_APP_PROTOCOL constants', () => {
  it('are the exact app origins and protocol name', () => {
    expect(APP_ORIGINS).toEqual(['https://localhost', 'capacitor://localhost']);
    expect(WS_APP_PROTOCOL).toBe('cardmajlis');
    expect(isAppOrigin('https://localhost')).toBe(true);
    expect(isAppOrigin('capacitor://localhost')).toBe(true);
    expect(isAppOrigin('http://localhost')).toBe(false);
    expect(isAppOrigin('https://localhost:8443')).toBe(false);
    expect(isAppOrigin(undefined)).toBe(false);
  });
});

describe('bearerFrom', () => {
  it('reads Authorization: Bearer <token>', () => {
    expect(bearerFrom(req({ authorization: `Bearer ${TOKEN}` }))).toBe(TOKEN);
  });

  it('accepts a case-insensitive scheme', () => {
    expect(bearerFrom(req({ authorization: `bearer ${TOKEN}` }))).toBe(TOKEN);
  });

  it('reads bearer.<token> from Sec-WebSocket-Protocol', () => {
    expect(bearerFrom(req({ 'sec-websocket-protocol': `cardmajlis, bearer.${TOKEN}` }))).toBe(TOKEN);
    expect(bearerFrom(req({ 'sec-websocket-protocol': `cardmajlis,appver.1.0.0,bearer.${TOKEN}` }))).toBe(TOKEN);
  });

  it('rejects tokens with spaces, short tokens, long tokens, and bad characters', () => {
    expect(bearerFrom(req({ authorization: 'Bearer abc def ghi jkl mno pqr stu' }))).toBeNull();
    expect(bearerFrom(req({ authorization: `Bearer  ${TOKEN}` }))).toBeNull(); // double space
    expect(bearerFrom(req({ authorization: `Bearer ${TOKEN} ` }))).toBeNull();
    expect(bearerFrom(req({ authorization: 'Bearer short' }))).toBeNull();
    expect(bearerFrom(req({ authorization: `Bearer ${'a'.repeat(19)}` }))).toBeNull();
    expect(bearerFrom(req({ authorization: `Bearer ${'a'.repeat(20)}` }))).toBe('a'.repeat(20));
    expect(bearerFrom(req({ authorization: `Bearer ${'a'.repeat(200)}` }))).toBe('a'.repeat(200));
    expect(bearerFrom(req({ authorization: `Bearer ${'a'.repeat(201)}` }))).toBeNull();
    expect(bearerFrom(req({ authorization: `Bearer ${'a'.repeat(20)}=` }))).toBeNull();
    expect(bearerFrom(req({ authorization: `Basic ${TOKEN}` }))).toBeNull();
    expect(bearerFrom(req({ authorization: 'Bearer ' }))).toBeNull();
    expect(bearerFrom(req({ 'sec-websocket-protocol': 'cardmajlis, bearer.short' }))).toBeNull();
    expect(bearerFrom(req({ 'sec-websocket-protocol': 'cardmajlis, bearer.' }))).toBeNull();
  });

  it('returns null with no credential at all', () => {
    expect(bearerFrom(req({}))).toBeNull();
    expect(bearerFrom(req({ 'sec-websocket-protocol': 'cardmajlis' }))).toBeNull();
  });
});

describe('appVersionFrom', () => {
  it('reads X-App-Version', () => {
    expect(appVersionFrom(req({ 'x-app-version': '1.2.3' }))).toBe('1.2.3');
  });

  it('reads appver.<semver> from Sec-WebSocket-Protocol', () => {
    expect(appVersionFrom(req({ 'sec-websocket-protocol': `cardmajlis, appver.0.9.1, bearer.${TOKEN}` }))).toBe('0.9.1');
  });

  it('is null for the web (no header) and for garbage', () => {
    expect(appVersionFrom(req({}))).toBeNull();
    expect(appVersionFrom(req({ 'x-app-version': '' }))).toBeNull();
    expect(appVersionFrom(req({ 'x-app-version': 'latest' }))).toBeNull();
    expect(appVersionFrom(req({ 'x-app-version': '1.2' }))).toBeNull();
    expect(appVersionFrom(req({ 'x-app-version': '1.2.3; drop' }))).toBeNull();
    expect(appVersionFrom(req({ 'sec-websocket-protocol': 'cardmajlis, appver.x' }))).toBeNull();
  });
});

describe('pickProtocol', () => {
  it('selects cardmajlis when offered, never a credential entry', () => {
    expect(pickProtocol(new Set(['cardmajlis', 'bearer.x']))).toBe('cardmajlis');
    expect(pickProtocol(new Set(['bearer.x', 'appver.1.0.0', 'cardmajlis']))).toBe('cardmajlis');
  });

  it('returns false when cardmajlis is not offered', () => {
    expect(pickProtocol(new Set())).toBe(false);
    expect(pickProtocol(new Set(['bearer.x']))).toBe(false);
  });
});

describe('hasSessionCookie', () => {
  it('is true whenever the session cookie is present (even empty)', () => {
    expect(hasSessionCookie(req({ cookie: 'king_session=abc' }))).toBe(true);
    expect(hasSessionCookie(req({ cookie: 'x=1; king_session=' }))).toBe(true);
  });
  it('is false with no cookie / other cookies only', () => {
    expect(hasSessionCookie(req({}))).toBe(false);
    expect(hasSessionCookie(req({ cookie: 'king_oauth=zzz; other=1' }))).toBe(false);
  });
});

describe('CORS for the app origins (no DB needed)', () => {
  interface Out { status: number; headers: Record<string, string>; }
  function mockRes(): { res: ServerResponse; out: Out } {
    const out: Out = { status: 0, headers: {} };
    const res = {
      headersSent: false,
      setHeader: () => {},
      writeHead(status: number, headers: Record<string, string> = {}) {
        out.status = status;
        out.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
        this.headersSent = true; return this;
      },
      end: () => {},
    } as unknown as ServerResponse;
    return { res, out };
  }

  it('preflight from https://localhost echoes the origin and allows authorization + x-app-version', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(req({ origin: 'https://localhost', host: 'king-game-cqgd.onrender.com' }, 'OPTIONS', '/api/me'), res);
    expect(out.status).toBe(204);
    expect(out.headers['access-control-allow-origin']).toBe('https://localhost');
    const allowed = out.headers['access-control-allow-headers'].split(',').map((s) => s.trim());
    expect(allowed).toEqual(expect.arrayContaining(['content-type', 'authorization', 'x-app-version']));
    // The app never uses cookies → no credentialed CORS for app origins.
    expect(out.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('capacitor://localhost is echoed too; a foreign origin is not', async () => {
    const a = mockRes();
    await handleApiRequest(req({ origin: 'capacitor://localhost', host: 'h' }, 'GET', '/api/games'), a.res);
    expect(a.out.headers['access-control-allow-origin']).toBe('capacitor://localhost');
    const b = mockRes();
    await handleApiRequest(req({ origin: 'https://evil.example', host: 'h' }, 'GET', '/api/games'), b.res);
    expect(b.out.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('same-origin web CORS is unchanged (credentials still allowed)', async () => {
    const { res, out } = mockRes();
    await handleApiRequest(req({ origin: 'http://h:3001', host: 'h:3001' }, 'GET', '/api/games'), res);
    expect(out.headers['access-control-allow-origin']).toBe('http://h:3001');
    expect(out.headers['access-control-allow-credentials']).toBe('true');
  });
});

describe('wiring source guards', () => {
  const api = read('server/api.ts');
  const index = read('server/index.ts');

  it('resolveUserId falls back to bearerFrom when there is no session cookie', () => {
    const fn = api.slice(api.indexOf('async function resolveUserId'), api.indexOf('export async function resolveSessionUserId'));
    expect(fn).toContain('hasSessionCookie(req)');
    expect(fn).toContain('bearerFrom(req)');
    expect(fn).toContain('findValidSession(hashSessionToken(');
    // Cookie first: the cookie branch appears before the bearer read.
    expect(fn.indexOf('SESSION_COOKIE')).toBeLessThan(fn.indexOf('bearerFrom(req)'));
  });

  it('the CSRF Origin check is skipped only for cookie-less bearer/app requests', () => {
    const start = api.indexOf('// CSRF:');
    const block = api.slice(start, api.indexOf("'bad_origin'", start));
    expect(block).toContain('bearerFrom(req)');
    expect(block).toMatch(/!hasSessionCookie\(req\)/);
    expect(block).toContain('isOriginAllowed(req.headers.origin, req.headers.host, ALLOWED_ORIGINS)');
  });

  it('guest-session / logout use app mode (token in body, no cookie) only with an app version', () => {
    const guest = api.slice(api.indexOf('async function handleGuestSession'), api.indexOf('async function handleLogout'));
    expect(guest).toContain('appVersionFrom(req)');
    expect(guest).toMatch(/token/);
    const logout = api.slice(api.indexOf('async function handleLogout'), api.indexOf('async function handleDeleteMe'));
    expect(logout).toContain('appVersionFrom(req)');
    expect(logout).toContain('bearerFrom(req)');
    expect(logout).toContain('revokeSession(hashSessionToken(');
  });

  it('the early 429 / 500 answers for /api carry CORS headers (app can read them, Stage 51.9)', () => {
    const block = index.slice(index.indexOf('const limitKind = httpLimitKind('), index.indexOf('if (SERVE_STATIC)'));
    expect(block).toMatch(/writeHead\(429, \{\s*\.\.\.corsHeaders\(req\)/);
    expect(block).toMatch(/writeHead\(500, \{ \.\.\.corsHeaders\(req\)/);
    expect(api).toContain('export function corsHeaders(');
  });

  it('the WS server accepts app origins and negotiates the cardmajlis protocol', () => {
    const verify = index.slice(index.indexOf('function verifyOrigin'), index.indexOf('// ── Server state'));
    expect(verify).toContain('isAppOrigin(info.origin)');
    expect(index).toMatch(/new WebSocketServer\(\{[^}]*handleProtocols: \(protocols\) => pickProtocol\(protocols\)/);
  });
});

describe('CSRF Origin check — behaviour (dummy DATABASE_URL; the unknown route 404s before any DB access)', () => {
  interface Out { status: number; body: unknown; }
  function mockRes(): { res: ServerResponse; out: Out } {
    const out: Out = { status: 0, body: undefined };
    const res = {
      headersSent: false,
      setHeader: () => {},
      writeHead(status: number) { out.status = status; this.headersSent = true; return this; },
      end(body?: unknown) { if (body !== undefined) { try { out.body = JSON.parse(body as string); } catch { out.body = body; } } },
    } as unknown as ServerResponse;
    return { res, out };
  }
  async function post(headers: Record<string, string>): Promise<number> {
    const prev = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgres://unused:unused@127.0.0.1:1/unused';
    try {
      const { res, out } = mockRes();
      await handleApiRequest(req({ host: 'king-game-cqgd.onrender.com', ...headers }, 'POST', '/api/zz-no-such-route'), res);
      return out.status;
    } finally {
      if (prev === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = prev;
    }
  }
  const evil = 'https://evil.example';

  it('a cookie + a forged bearer from a foreign Origin is still rejected', async () => {
    expect(await post({ origin: evil, cookie: 'king_session=victim', authorization: `Bearer ${TOKEN}` })).toBe(403);
  });
  it('a cookie + an app version from a foreign Origin is still rejected', async () => {
    expect(await post({ origin: evil, cookie: 'king_session=victim', 'x-app-version': '1.0.0' })).toBe(403);
  });
  it('a cookie + a WS-style bearer protocol header from a foreign Origin is still rejected', async () => {
    expect(await post({ origin: evil, cookie: 'king_session=victim', 'sec-websocket-protocol': `cardmajlis, bearer.${TOKEN}` })).toBe(403);
  });
  it('no cookie and no bearer from a foreign / missing Origin is rejected (web unchanged)', async () => {
    expect(await post({ origin: evil })).toBe(403);
    expect(await post({})).toBe(403);
  });
  it('a malformed bearer does not bypass the check', async () => {
    expect(await post({ origin: evil, authorization: 'Bearer short' })).toBe(403);
  });
  it('a cookie-less bearer request passes the Origin check (reaches routing → 404)', async () => {
    expect(await post({ origin: 'https://localhost', authorization: `Bearer ${TOKEN}` })).toBe(404);
    expect(await post({ authorization: `Bearer ${TOKEN}` })).toBe(404);
  });
  it('a cookie-less app request (X-App-Version, first guest token) passes the Origin check', async () => {
    expect(await post({ origin: 'https://localhost', 'x-app-version': '1.0.0' })).toBe(404);
  });
});
