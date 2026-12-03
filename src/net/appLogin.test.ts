// Stage 51.3 — the store app's Google sign-in (ticket → OAuth → one-time code → token).
// Pure tests (deep-link builder, signed state round-trip) + source-shape guards on the
// wiring in server/api.ts and the migration. The DB half lives in
// appLogin.integration.test.ts (skipped without TEST_DATABASE_URL).
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appRedirect, pkceChallenge, CHALLENGE_RE, VERIFIER_RE, applyAppLoginGuest, type AppLoginGuestDeps,
} from '../../server/appAuth';
import { signState, verifyState, type OAuthStatePayload } from '../../server/oauthState';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const SECRET = 'test-secret';
const NOW = 1_700_000_000;

function payload(over: Partial<OAuthStatePayload> = {}): OAuthStatePayload {
  return { state: 'st', codeVerifier: 'cv', nonce: 'no', guestUserId: null, iat: NOW, ...over };
}

describe('appRedirect', () => {
  it('builds the app deep link with a one-time code', () => {
    expect(appRedirect('code', 'abc')).toBe('com.cardmajlis.app://auth?code=abc');
  });
  it('builds the app deep link with an error status', () => {
    expect(appRedirect('error', 'banned')).toBe('com.cardmajlis.app://auth?error=banned');
    expect(appRedirect('error', 'error')).toBe('com.cardmajlis.app://auth?error=error');
  });
  it('URL-encodes the value (never lets it break out of the query)', () => {
    expect(appRedirect('error', 'a&b=c')).toBe('com.cardmajlis.app://auth?error=a%26b%3Dc');
  });
});

describe('pkceChallenge (RFC 7636 S256)', () => {
  it('matches the RFC 7636 Appendix B vector', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('produces a 43-char base64url challenge the ticket route accepts', () => {
    expect(CHALLENGE_RE.test(pkceChallenge('x'.repeat(43)))).toBe(true);
  });
  it('challenge / verifier shapes', () => {
    expect(CHALLENGE_RE.test('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')).toBe(true);
    expect(CHALLENGE_RE.test('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-c')).toBe(false); // 42
    expect(CHALLENGE_RE.test('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM=')).toBe(false);
    expect(CHALLENGE_RE.test('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw+cM')).toBe(false);
    expect(VERIFIER_RE.test('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(true);
    expect(VERIFIER_RE.test('short')).toBe(false);
    expect(VERIFIER_RE.test('a'.repeat(129))).toBe(false);
    expect(VERIFIER_RE.test(`${'a'.repeat(42)} `)).toBe(false);
  });
});

describe('applyAppLoginGuest — the ticket guest is merged only after the verifier, never promoted', () => {
  function deps(profiles: Record<string, { isGuest: boolean } | null>) {
    const merge = vi.fn(async () => ({ merged: true }));
    const d: AppLoginGuestDeps = {
      getProfile: vi.fn(async (id: string) => profiles[id] ?? null),
      mergeGuestInto: merge,
    };
    return { d, merge };
  }

  it('a live guest different from the account is merged once into it', async () => {
    const { d, merge } = deps({ G: { isGuest: true } });
    expect(await applyAppLoginGuest(d, { accountId: 'A', guestUserId: 'G' })).toBe(true);
    expect(merge).toHaveBeenCalledTimes(1);
    expect(merge).toHaveBeenCalledWith('G', 'A');
  });
  it('no guest → nothing', async () => {
    const { d, merge } = deps({});
    expect(await applyAppLoginGuest(d, { accountId: 'A', guestUserId: null })).toBe(false);
    expect(d.getProfile).not.toHaveBeenCalled();
    expect(merge).not.toHaveBeenCalled();
  });
  it('the "guest" is already an account (or gone) → nothing', async () => {
    const { d, merge } = deps({ G: { isGuest: false } });
    expect(await applyAppLoginGuest(d, { accountId: 'A', guestUserId: 'G' })).toBe(false);
    expect(await applyAppLoginGuest(d, { accountId: 'A', guestUserId: 'missing' })).toBe(false);
    expect(merge).not.toHaveBeenCalled();
  });
  it('the guest IS the account → nothing', async () => {
    const { d, merge } = deps({ A: { isGuest: true } });
    expect(await applyAppLoginGuest(d, { accountId: 'A', guestUserId: 'A' })).toBe(false);
    expect(merge).not.toHaveBeenCalled();
  });
});

describe('signed OAuth state carries the app flag', () => {
  it('round-trips app: true and the app challenge', () => {
    const ch = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
    const out = verifyState(signState(payload({ app: true, appChallenge: ch }), SECRET), SECRET, NOW + 5);
    expect(out?.app).toBe(true);
    expect(out?.appChallenge).toBe(ch);
  });
  it('an old (web) state without the flag still verifies and is not app mode', () => {
    const out = verifyState(signState(payload(), SECRET), SECRET, NOW + 5);
    expect(out).not.toBeNull();
    expect(out?.app).toBeUndefined();
  });
});

describe('wiring source guards (server/api.ts)', () => {
  const api = read('server/api.ts');

  it('routes the three app sign-in endpoints', () => {
    expect(api).toContain("path === '/api/app/login-ticket' && method === 'POST'");
    expect(api).toContain("path === '/api/app/session' && method === 'POST'");
    expect(api).toContain("path === '/auth/google/start' && method === 'GET'");
  });

  it('start in app mode takes the guest ONLY from a consumed ticket, never from the browser cookie', () => {
    const fn = api.slice(api.indexOf('async function handleGoogleStart'), api.indexOf('async function handleGoogleCallback'));
    expect(fn).toContain("consumeLoginCode('ticket'");
    expect(fn).toMatch(/app: true, appChallenge/);
    expect(fn).toContain('appChallenge = consumed.challenge');
    // resolveUserId (cookie/bearer) is used only in the web branch.
    const appBranch = fn.slice(fn.indexOf('if (appMode)'), fn.indexOf('} else {', fn.indexOf('if (appMode)')));
    expect(appBranch).not.toContain('resolveUserId');
  });

  it('callback in app mode issues a 60 s one-time code and never sets the session cookie', () => {
    const fn = api.slice(api.indexOf('async function handleGoogleCallback'), api.indexOf('function clientIp'));
    expect(fn).toContain("issueLoginCode('code', userId, 60, payload.appChallenge, payload.guestUserId)");
    expect(fn).toContain("if (!payload.appChallenge) return fail('error')");
    expect(fn).toContain("appRedirect('code', raw)");
    expect(fn).toContain("'banned'");
    const appBranch = fn.slice(fn.indexOf('if (appMode)', fn.indexOf('isBanned')), fn.indexOf('// Issue a fresh session'));
    expect(appBranch).not.toContain('SESSION_COOKIE');
    expect(appBranch).not.toContain('createSession');
  });

  it('app-mode callback resolves the account from the Google identity alone (no promote, no merge)', () => {
    const fn = api.slice(api.indexOf('async function handleGoogleCallback'), api.indexOf('function clientIp'));
    const start = fn.indexOf('if (appMode) {', fn.indexOf('findUserByProviderAccount'));
    expect(start).toBeGreaterThan(0);
    const appBranch = fn.slice(start, fn.indexOf('} else if (existing) {', start));
    expect(appBranch).toContain('userId = existing ?? await createAccountUser(profile);');
    expect(appBranch.replace(/\/\/.*$/gm, '')).not.toMatch(/promoteGuestToAccount|mergeGuestInto|guestUserId/);
    // The account-resolution branch runs BEFORE linkProviderAccount and the web branch.
    expect(start).toBeLessThan(fn.indexOf('linkProviderAccount(userId'));
  });

  it('the code exchange applies the guest only after the verifier-bound consume and the ban check', () => {
    const fn = api.slice(api.indexOf('async function handleAppSession'), api.indexOf('// ── Google OAuth'));
    const consume = fn.indexOf("consumeLoginCode('code'");
    const ban = fn.indexOf('isBanned(userId)');
    const apply = fn.indexOf('applyAppLoginGuest(');
    const session = fn.indexOf('createSession(');
    expect(consume).toBeGreaterThan(0);
    expect(consume).toBeLessThan(ban);
    expect(ban).toBeLessThan(apply);
    expect(apply).toBeLessThan(session);
    expect(fn).toContain('guestUserId: consumed.guestUserId');
    expect(fn).not.toContain('promoteGuestToAccount');
  });

  it('the login ticket lives 120 s and only ever carries a cookie-less bearer guest', () => {
    const fn = api.slice(api.indexOf('async function handleAppLoginTicket'), api.indexOf('async function handleAppSession'));
    expect(fn).toContain("issueLoginCode('ticket', guestUserId, 120, codeChallenge)");
    expect(fn).toContain("'invalid_challenge'");
    expect(fn).toContain('CHALLENGE_RE.test(codeChallenge)');
    expect(fn).toContain('120');
    expect(fn).toContain('hasSessionCookie(req)');
    expect(fn).toContain('isGuest');
  });

  it('the code exchange consumes once, answers invalid_code, and returns the token in the body', () => {
    const fn = api.slice(api.indexOf('async function handleAppSession'), api.indexOf('// ── Google OAuth'));
    expect(fn).toContain("consumeLoginCode('code', code, new Date(), pkceChallenge(verifier))");
    expect(fn).toContain('VERIFIER_RE.test(verifier)');
    expect(fn).toContain("'invalid_code'");
    expect(fn).toContain('createSession(');
    expect(fn).toMatch(/\{ token \}/);
    expect(fn).not.toContain('setSessionCookie');
  });
});

describe('migration 0019_app_login.sql', () => {
  const sql = read('server/db/migrations/0019_app_login.sql');
  it('creates app_login_codes with the agreed shape', () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS app_login_codes/);
    expect(sql).toMatch(/kind\s+text NOT NULL CHECK \(kind IN \('ticket', 'code'\)\)/);
    expect(sql).toMatch(/code_hash\s+text NOT NULL UNIQUE/);
    expect(sql).toMatch(/user_id\s+uuid REFERENCES users\(id\) ON DELETE CASCADE/);
    expect(sql).toMatch(/used_at\s+timestamptz/);
    expect(sql).toMatch(/challenge\s+text,/);
    expect(sql).toMatch(/guest_user_id uuid REFERENCES users\(id\) ON DELETE SET NULL/);
    expect(sql).toContain('ALTER TABLE app_login_codes ADD COLUMN IF NOT EXISTS challenge text;');
    expect(sql).toContain('ALTER TABLE app_login_codes ADD COLUMN IF NOT EXISTS guest_user_id uuid');
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS \w+ ON app_login_codes \(user_id\)/);
  });
  it('the schema mirrors it', () => {
    expect(read('server/db/schema.ts')).toContain("pgTable('app_login_codes'");
    expect(read('server/db/schema.ts')).toContain("challenge: text('challenge')");
    expect(read('server/db/schema.ts')).toContain("guestUserId: uuid('guest_user_id')");
  });
});
