// ---------------------------------------------------------------------------
// Stage 51.3 — one-time app login codes against a REAL PostgreSQL.
//
// SKIPPED unless TEST_DATABASE_URL points at a database migrated through 0019:
//
//   docker run -d --name kg-pg-51 -e POSTGRES_PASSWORD=test -e POSTGRES_DB=kingtest \
//     -p 55451:5432 postgres:16-alpine
//   DATABASE_URL=postgres://postgres:test@localhost:55451/kingtest npm run db:migrate
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:55451/kingtest \
//     npx vitest run src/net/appLogin.integration.test.ts
// ---------------------------------------------------------------------------

import { describe, it, expect } from 'vitest';
import { pkceChallenge } from '../../server/appAuth';

const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = pkceChallenge(VERIFIER);

const URL_ = process.env.TEST_DATABASE_URL;

async function repo() { process.env.DATABASE_URL = URL_; return import('../../server/db/appLogin'); }
async function newAccount(): Promise<string> {
  process.env.DATABASE_URL = URL_;
  const users = await import('../../server/db/users');
  return users.createAccountUser({ email: null, name: `APP-${Date.now()}`, emailVerified: false });
}

describe.skipIf(!URL_)('app login codes on Postgres (Stage 51.3)', () => {
  it('a code is consumed exactly once', async () => {
    const r = await repo();
    const userId = await newAccount();
    const raw = await r.issueLoginCode('code', userId, 60);
    expect(raw).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(await r.consumeLoginCode('code', raw, new Date())).toEqual({ userId, challenge: null, guestUserId: null });
    expect(await r.consumeLoginCode('code', raw, new Date())).toBeNull();
  });

  it('a ticket without a guest consumes to userId null', async () => {
    const r = await repo();
    const raw = await r.issueLoginCode('ticket', null, 120);
    expect(await r.consumeLoginCode('ticket', raw, new Date())).toEqual({ userId: null, challenge: null, guestUserId: null });
  });

  it('a ticket hands back its challenge', async () => {
    const r = await repo();
    const raw = await r.issueLoginCode('ticket', null, 120, CHALLENGE);
    expect(await r.consumeLoginCode('ticket', raw, new Date())).toEqual({ userId: null, challenge: CHALLENGE, guestUserId: null });
  });

  it('a bound code needs the matching challenge; a wrong one burns nothing', async () => {
    const r = await repo();
    const userId = await newAccount();
    const raw = await r.issueLoginCode('code', userId, 60, CHALLENGE);
    expect(await r.consumeLoginCode('code', raw, new Date(), pkceChallenge('wrong-verifier-wrong-verifier-wrong-verifier'))).toBeNull();
    expect(await r.consumeLoginCode('code', raw, new Date(), CHALLENGE)).toEqual({ userId, challenge: CHALLENGE, guestUserId: null });
    expect(await r.consumeLoginCode('code', raw, new Date(), CHALLENGE)).toBeNull();
  });

  it('a code row carries the ticket guest back to the exchange', async () => {
    const r = await repo();
    const userId = await newAccount();
    const users = await import('../../server/db/users');
    const guest = await users.getOrCreateGuest(`app-guest-${Date.now()}`);
    const raw = await r.issueLoginCode('code', userId, 60, CHALLENGE, guest.id);
    expect(await r.consumeLoginCode('code', raw, new Date(), CHALLENGE)).toEqual({ userId, challenge: CHALLENGE, guestUserId: guest.id });
  });

  it('a code with no bound challenge can never be exchanged with a verifier', async () => {
    const r = await repo();
    const raw = await r.issueLoginCode('code', await newAccount(), 60);
    expect(await r.consumeLoginCode('code', raw, new Date(), CHALLENGE)).toBeNull();
  });

  it('the kind must match (a ticket is not a code)', async () => {
    const r = await repo();
    const raw = await r.issueLoginCode('ticket', null, 120);
    expect(await r.consumeLoginCode('code', raw, new Date())).toBeNull();
    expect(await r.consumeLoginCode('ticket', raw, new Date())).toEqual({ userId: null, challenge: null, guestUserId: null });
  });

  it('an expired code (ttl 0) is refused', async () => {
    const r = await repo();
    const raw = await r.issueLoginCode('code', null, 0);
    expect(await r.consumeLoginCode('code', raw, new Date(Date.now() + 1))).toBeNull();
  });

  it('an unknown code is refused', async () => {
    const r = await repo();
    expect(await r.consumeLoginCode('code', 'no-such-code-0123456789abcdef', new Date())).toBeNull();
  });
});
