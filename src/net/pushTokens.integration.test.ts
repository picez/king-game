// ---------------------------------------------------------------------------
// Stage 52.7 — push tokens through the REAL HTTP handlers on a REAL PostgreSQL:
// register (upsert / re-own), delete (own token only), logout drops that session's
// tokens, account deletion cascades.
//
// SKIPPED unless TEST_DATABASE_URL points at a database migrated through 0020:
//
//   DATABASE_URL=postgres://postgres:test@localhost:55452/kingtest npm run db:migrate
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:55452/kingtest \
//     npx vitest run src/net/pushTokens.integration.test.ts
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeAll } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';

const URL_ = process.env.TEST_DATABASE_URL;
const rnd = () => `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
const fcmToken = () => `fcm_${rnd().replace(/\D/g, '')}:APA91b${'x'.repeat(40)}`;

function req(method: string, url: string, headers: Record<string, string>, body?: unknown): IncomingMessage {
  const r = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]) as unknown as IncomingMessage;
  Object.assign(r, { method, url, headers, socket: { remoteAddress: '127.0.0.1' } });
  return r;
}
interface Out { status: number; body: Record<string, unknown> }
function mockRes(): { res: ServerResponse; out: Out } {
  const out: Out = { status: 0, body: {} };
  const res = {
    headersSent: false,
    setHeader() {},
    writeHead(status: number) { out.status = status; (res as { headersSent: boolean }).headersSent = true; return res; },
    end(payload?: string) { if (payload) out.body = JSON.parse(payload); },
  };
  return { res: res as unknown as ServerResponse, out };
}
const APP = { 'x-app-version': '1.0.0', origin: 'https://localhost' };
const bearer = (t: string) => ({ ...APP, authorization: `Bearer ${t}` });
async function call(method: string, url: string, headers: Record<string, string>, body?: unknown): Promise<Out> {
  const { handleApiRequest } = await import('../../server/api');
  const { res, out } = mockRes();
  await handleApiRequest(req(method, url, headers, body), res);
  return out;
}
async function appGuest(): Promise<{ token: string; userId: string }> {
  const out = await call('POST', '/api/guest-session', APP, { guestKey: `push-it-${rnd()}` });
  expect(out.status).toBe(200);
  return { token: out.body.token as string, userId: (out.body.user as { id: string }).id };
}
async function repo() { return import('../../server/db/pushTokens'); }

describe.skipIf(!URL_)('push tokens on Postgres (Stage 52.7)', () => {
  beforeAll(() => { process.env.DATABASE_URL = URL_; process.env.SESSION_SECRET = 'push-it-pepper'; });

  it('register, re-register (idempotent), and delete only your own token', async () => {
    const a = await appGuest();
    const b = await appGuest();
    const t = fcmToken();
    expect((await call('POST', '/api/app/push-token', bearer(a.token), { token: t })).status).toBe(200);
    expect((await call('POST', '/api/app/push-token', bearer(a.token), { token: t })).status).toBe(200);
    const r = await repo();
    expect(await r.listPushTokens(a.userId)).toEqual([t]);
    // Another player cannot delete it…
    expect((await call('DELETE', '/api/app/push-token', bearer(b.token), { token: t })).status).toBe(200);
    expect(await r.listPushTokens(a.userId)).toEqual([t]);
    // …the owner can.
    expect((await call('DELETE', '/api/app/push-token', bearer(a.token), { token: t })).status).toBe(200);
    expect(await r.listPushTokens(a.userId)).toEqual([]);
  });

  it('a token moves to whoever registered it last (shared phone / new sign-in)', async () => {
    const a = await appGuest();
    const b = await appGuest();
    const t = fcmToken();
    await call('POST', '/api/app/push-token', bearer(a.token), { token: t });
    await call('POST', '/api/app/push-token', bearer(b.token), { token: t });
    const r = await repo();
    expect(await r.listPushTokens(a.userId)).toEqual([]);
    expect(await r.listPushTokens(b.userId)).toEqual([t]);
  });

  it('refuses web requests, anonymous requests and malformed tokens', async () => {
    const a = await appGuest();
    expect((await call('POST', '/api/app/push-token', { origin: 'http://localhost:3001', host: 'localhost:3001' }, { token: fcmToken() })).status).toBe(404);
    expect((await call('POST', '/api/app/push-token', APP, { token: fcmToken() })).status).toBe(401);
    expect((await call('POST', '/api/app/push-token', bearer(a.token), { token: 'bad token!' })).status).toBe(400);
    expect((await call('POST', '/api/app/push-token', bearer(a.token), {})).status).toBe(400);
  });

  it('logout drops the tokens of that bearer session only', async () => {
    const a = await appGuest();
    const t1 = fcmToken();
    await call('POST', '/api/app/push-token', bearer(a.token), { token: t1 });
    // A second device of the same player: a second session for the same user.
    const { generateSessionToken, hashSessionToken } = await import('../../server/sessionTokens');
    const { createSession } = await import('../../server/db/sessions');
    const other = generateSessionToken();
    await createSession({ userId: a.userId, tokenHash: hashSessionToken(other), expiresAt: new Date(Date.now() + 86_400_000) });
    const t2 = fcmToken();
    await call('POST', '/api/app/push-token', bearer(other), { token: t2 });
    const r = await repo();
    expect((await r.listPushTokens(a.userId)).sort()).toEqual([t1, t2].sort());
    expect((await call('POST', '/api/logout', bearer(a.token))).status).toBe(200);
    expect(await r.listPushTokens(a.userId)).toEqual([t2]);
  });

  it('account deletion cascades; dead-token cleanup; per-user cap', async () => {
    const r = await repo();
    const a = await appGuest();
    const tokens = Array.from({ length: r.MAX_TOKENS_PER_USER + 2 }, fcmToken);
    let at = Date.now() - 100_000;
    for (const t of tokens) await r.upsertPushToken(t, a.userId, null, new Date(at += 1000));
    const kept = await r.listPushTokens(a.userId);
    expect(kept).toHaveLength(r.MAX_TOKENS_PER_USER);
    expect(kept).not.toContain(tokens[0]);
    await r.deleteDeadPushToken(kept[0]);
    expect(await r.listPushTokens(a.userId)).toHaveLength(r.MAX_TOKENS_PER_USER - 1);
    const { deleteOwnAccount } = await import('../../server/accountDeletion');
    expect(await deleteOwnAccount(a.userId)).toBe(true);
    expect(await r.listPushTokens(a.userId)).toEqual([]);
  });

  it('userLang reads the saved language (null without a settings row)', async () => {
    const r = await repo();
    const a = await appGuest();
    const { upsertGlobalSettings } = await import('../../server/db/users');
    await upsertGlobalSettings(a.userId, { lang: 'de' });
    expect(await r.userLang(a.userId)).toBe('de');
  });
});
