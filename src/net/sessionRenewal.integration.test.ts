// ---------------------------------------------------------------------------
// Stage 52.3 — sliding session renewal on a REAL PostgreSQL, through GET /api/me.
// SKIPPED unless TEST_DATABASE_URL points at a migrated database:
//
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:55451/kingtest \
//     npx vitest run src/net/sessionRenewal.integration.test.ts
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeAll } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';

const URL_ = process.env.TEST_DATABASE_URL;
const rnd = () => `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
const DAY = 24 * 3600 * 1000;

function req(method: string, url: string, headers: Record<string, string>): IncomingMessage {
  const r = Readable.from([]) as unknown as IncomingMessage;
  Object.assign(r, { method, url, headers, socket: { remoteAddress: '127.0.0.1' } });
  return r;
}
interface Out { status: number; headers: Record<string, string | string[]>; body: Record<string, unknown> }
function mockRes(): { res: ServerResponse; out: Out } {
  const out: Out = { status: 0, headers: {}, body: {} };
  const res = {
    headersSent: false,
    setHeader(k: string, v: string | string[]) { out.headers[k.toLowerCase()] = v; },
    writeHead(status: number, headers: Record<string, string> = {}) {
      out.status = status;
      for (const [k, v] of Object.entries(headers)) out.headers[k.toLowerCase()] = v;
      return res;
    },
    end(payload?: string) { if (payload) out.body = JSON.parse(payload); },
  };
  return { res: res as unknown as ServerResponse, out };
}
async function me(headers: Record<string, string>): Promise<Out> {
  const { handleApiRequest } = await import('../../server/api');
  const { res, out } = mockRes();
  await handleApiRequest(req('GET', '/api/me', headers), res);
  return out;
}

describe.skipIf(!URL_)('silent session renewal on Postgres (Stage 52.3)', () => {
  beforeAll(() => { process.env.DATABASE_URL = URL_; process.env.SESSION_SECRET = 'renew-it-pepper'; delete process.env.SESSION_TTL_DAYS; });

  async function seed(expiresInMs: number, revoked = false): Promise<{ token: string; hash: string }> {
    const users = await import('../../server/db/users');
    const sessions = await import('../../server/db/sessions');
    const { generateSessionToken, hashSessionToken } = await import('../../server/sessionTokens');
    const guest = await users.getOrCreateGuest(`renew-it-${rnd()}`);
    const token = generateSessionToken();
    const hash = hashSessionToken(token);
    await sessions.createSession({ userId: guest.id, tokenHash: hash, expiresAt: new Date(Date.now() + expiresInMs) });
    if (revoked) await sessions.revokeSession(hash, new Date());
    return { token, hash };
  }
  async function expiry(hash: string): Promise<number> {
    const { getDb } = await import('../../server/db/client');
    const s = (await getDb())!.sql as unknown as (q: TemplateStringsArray, ...v: unknown[]) => Promise<Array<Record<string, unknown>>>;
    const rows = await s`SELECT expires_at FROM sessions WHERE token_hash = ${hash}`;
    return new Date(rows[0].expires_at as string | Date).getTime();
  }

  it('a bearer session with under half its TTL left is extended to ~30 days; no cookie is set', async () => {
    const { token, hash } = await seed(5 * DAY);
    const before = Date.now();
    const out = await me({ 'x-app-version': '1.0.0', origin: 'https://localhost', authorization: `Bearer ${token}` });
    expect(out.body.authenticated).toBe(true);
    expect(out.headers['set-cookie']).toBeUndefined();
    const exp = await expiry(hash);
    expect(exp).toBeGreaterThan(before + 29 * DAY);
    expect(exp).toBeLessThanOrEqual(Date.now() + 30 * DAY);
  });

  it('a cookie session is extended AND the cookie is re-sent with the same token and a fresh Max-Age', async () => {
    const { token, hash } = await seed(5 * DAY);
    const out = await me({ cookie: `king_session=${token}` });
    expect(out.body.authenticated).toBe(true);
    const { SESSION_COOKIE } = await import('../../src/net/cookies');
    const setCookie = String(out.headers['set-cookie']);
    expect(setCookie).toContain(`${SESSION_COOKIE}=${token}`);
    expect(setCookie).toContain(`Max-Age=${30 * 24 * 3600}`);
    expect(await expiry(hash)).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it('a fresh session (more than half the TTL left) is not touched and sets no cookie', async () => {
    const { token, hash } = await seed(25 * DAY);
    const before = await expiry(hash);
    const out = await me({ cookie: `king_session=${token}` });
    expect(out.body.authenticated).toBe(true);
    expect(out.headers['set-cookie']).toBeUndefined();
    expect(await expiry(hash)).toBe(before);
  });

  it('revoked and expired sessions are never renewed', async () => {
    const sessions = await import('../../server/db/sessions');
    const revoked = await seed(5 * DAY, true);
    const revokedBefore = await expiry(revoked.hash);
    expect(await sessions.renewSessionIfDue(revoked.hash, new Date(), 30 * 24 * 3600)).toBe(false);
    const out = await me({ cookie: `king_session=${revoked.token}` });
    expect(out.body.authenticated).toBe(false);
    expect(await expiry(revoked.hash)).toBe(revokedBefore);

    const expired = await seed(-1000);
    const expiredBefore = await expiry(expired.hash);
    expect(await sessions.renewSessionIfDue(expired.hash, new Date(), 30 * 24 * 3600)).toBe(false);
    expect(await expiry(expired.hash)).toBe(expiredBefore);
  });
});
