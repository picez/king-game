// ---------------------------------------------------------------------------
// Stage 51.9 — the app's bearer session lifecycle through the REAL HTTP handlers on a
// REAL PostgreSQL: guest session → bearer resolves; logout revokes; Google code exchange
// merges the ticket's guest (guest bearer stops resolving, active days follow).
//
// SKIPPED unless TEST_DATABASE_URL points at a database migrated through 0019:
//
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:55451/kingtest \
//     npx vitest run src/net/appSession.integration.test.ts
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeAll } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pkceChallenge } from '../../server/appAuth';

const URL_ = process.env.TEST_DATABASE_URL;
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const rnd = () => `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;

function req(method: string, url: string, headers: Record<string, string>, body?: unknown): IncomingMessage {
  const r = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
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
      (res as { headersSent: boolean }).headersSent = true;
      return res;
    },
    end(payload?: string) { if (payload) out.body = JSON.parse(payload); },
  };
  return { res: res as unknown as ServerResponse, out };
}

const APP = { 'x-app-version': '1.0.0', origin: 'https://localhost' };
const bearer = (t: string) => ({ ...APP, authorization: `Bearer ${t}` });

async function api() { return import('../../server/api'); }
async function call(method: string, url: string, headers: Record<string, string>, body?: unknown): Promise<Out> {
  const { handleApiRequest } = await api();
  const { res, out } = mockRes();
  await handleApiRequest(req(method, url, headers, body), res);
  return out;
}
async function whoIs(token: string): Promise<string | null> {
  const { resolveSessionUserId } = await api();
  return resolveSessionUserId(req('GET', '/api/me', { authorization: `Bearer ${token}` }));
}
async function appGuest(): Promise<{ token: string; userId: string }> {
  const out = await call('POST', '/api/guest-session', APP, { guestKey: `app-it-${rnd()}` });
  expect(out.status).toBe(200);
  expect(out.headers['set-cookie']).toBeUndefined();
  const token = out.body.token as string;
  expect(token).toMatch(/^[A-Za-z0-9_-]{20,200}$/);
  return { token, userId: (out.body.user as { id: string }).id };
}

describe.skipIf(!URL_)('app bearer sessions through the API on Postgres (Stage 51)', () => {
  beforeAll(() => { process.env.DATABASE_URL = URL_; process.env.SESSION_SECRET = 'app-it-pepper'; });

  it('an app guest session returns a token whose bearer resolves to the guest', async () => {
    const { token, userId } = await appGuest();
    expect(await whoIs(token)).toBe(userId);
    const { findValidSession } = await import('../../server/db/sessions');
    const { hashSessionToken } = await import('../../server/sessionTokens');
    expect((await findValidSession(hashSessionToken(token), new Date()))?.userId).toBe(userId);
  });

  it('app logout revokes exactly that bearer session', async () => {
    const { token } = await appGuest();
    const out = await call('POST', '/api/logout', bearer(token));
    expect(out.status).toBe(200);
    expect(await whoIs(token)).toBeNull();
  });

  it('a login ticket names the bearer guest; the code exchange merges it into the account', async () => {
    const { token: guestToken, userId: guestId } = await appGuest();
    const users = await import('../../server/db/users');
    const accountId = await users.createAccountUser({ email: null, name: `APP-IT-${rnd()}`, emailVerified: false });

    // Active days of both (one shared day, one guest-only day) — item: activity follows the merge.
    const { getDb } = await import('../../server/db/client');
    const s = (await getDb())!.sql as unknown as (q: TemplateStringsArray, ...v: unknown[]) => Promise<Array<Record<string, unknown>>>;
    await s`INSERT INTO activity_days (user_id, day) VALUES (${guestId}, '2026-01-01'), (${guestId}, '2026-01-02'), (${accountId}, '2026-01-02')`;

    // 1. Ticket: carries the guest (it is the bearer's user and a guest).
    const challenge = pkceChallenge(VERIFIER);
    const t = await call('POST', '/api/app/login-ticket', bearer(guestToken), { codeChallenge: challenge });
    expect(t.status).toBe(200);
    const { consumeLoginCode, issueLoginCode } = await import('../../server/db/appLogin');
    const ticket = await consumeLoginCode('ticket', t.body.ticket as string, new Date());
    expect(ticket).toEqual({ userId: guestId, challenge, guestUserId: null });

    // 2. What the OAuth callback mints for this ticket (Google itself is not exercised here).
    const code = await issueLoginCode('code', accountId, 60, ticket!.challenge, ticket!.userId);

    // A wrong verifier burns nothing.
    const bad = await call('POST', '/api/app/session', APP, { code, verifier: 'x'.repeat(43) });
    expect(bad.status).toBe(400);

    // 3. The exchange: an account bearer; the guest is merged and its bearer is dead.
    const ok = await call('POST', '/api/app/session', APP, { code, verifier: VERIFIER });
    expect(ok.status).toBe(200);
    expect(ok.headers['set-cookie']).toBeUndefined();
    const accountToken = ok.body.token as string;
    expect(await whoIs(accountToken)).toBe(accountId);
    expect(await whoIs(guestToken)).toBeNull();
    const guest = await users.getProfile(guestId);
    expect(guest === null || guest.isGuest === false).toBe(true);

    const days = await s`SELECT user_id, to_char(day, 'YYYY-MM-DD') AS d FROM activity_days WHERE user_id IN (${guestId}, ${accountId}) ORDER BY d`;
    expect(days.map((r) => [r.user_id, r.d])).toEqual([[accountId, '2026-01-01'], [accountId, '2026-01-02']]);

    // The code is single-use.
    const again = await call('POST', '/api/app/session', APP, { code, verifier: VERIFIER });
    expect(again.status).toBe(400);
  });
});
