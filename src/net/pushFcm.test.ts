// Stage 52.7 — FCM HTTP v1 client without an SDK: JWT signing, token caching, send results.
import { describe, it, expect, vi } from 'vitest';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import {
  buildJwtAssertion, createFcmClient, isInvalidTokenResponse, isUsablePrivateKey, parseServiceAccount,
  FCM_SCOPE, GOOGLE_TOKEN_URI, type ServiceAccount,
} from '../../server/push/fcm';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const SA_JSON = JSON.stringify({
  type: 'service_account', project_id: 'cm-test', client_email: 'push@cm-test.iam.gserviceaccount.com',
  private_key: PEM.replace(/\n/g, '\\n'), token_uri: GOOGLE_TOKEN_URI,
});
const SA = parseServiceAccount(SA_JSON) as ServiceAccount;

const dec = (part: string) => JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));

describe('service account parsing', () => {
  it('reads the downloaded JSON, un-escaping a \\n-escaped PEM', () => {
    expect(SA).toMatchObject({ projectId: 'cm-test', clientEmail: 'push@cm-test.iam.gserviceaccount.com', tokenUri: GOOGLE_TOKEN_URI });
    expect(SA.privateKey).toContain('-----BEGIN PRIVATE KEY-----\n');
  });
  it('the PEM is checked as a real private key', () => {
    expect(isUsablePrivateKey(SA.privateKey)).toBe(true);
    expect(isUsablePrivateKey('-----BEGIN PRIVATE KEY-----\nnope\n-----END PRIVATE KEY-----\n')).toBe(false);
  });
  it('rejects empty / malformed / incomplete values', () => {
    expect(parseServiceAccount(undefined)).toBeNull();
    expect(parseServiceAccount('')).toBeNull();
    expect(parseServiceAccount('{nope')).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ project_id: 'x' }))).toBeNull();
  });
});

describe('JWT assertion (RS256)', () => {
  it('has the right header + claims and verifies with the public key', () => {
    const jwt = buildJwtAssertion(SA, 1_700_000_000);
    const [h, c, sig] = jwt.split('.');
    expect(dec(h)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(dec(c)).toEqual({
      iss: SA.clientEmail, scope: FCM_SCOPE, aud: GOOGLE_TOKEN_URI, iat: 1_700_000_000, exp: 1_700_003_600,
    });
    expect(jwt).not.toMatch(/[+/=]/); // base64url
    const v = createVerify('RSA-SHA256');
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(sig.replace(/-/g, '+').replace(/_/g, '/'), 'base64'))).toBe(true);
  });
});

function fakeFetch(sendStatus: number | number[], sendBody: unknown = {}) {
  const statuses = Array.isArray(sendStatus) ? [...sendStatus] : null;
  const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  let tokenN = 0;
  const fn = vi.fn(async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
    calls.push({ url, headers: init.headers, body: init.body });
    if (url === GOOGLE_TOKEN_URI) {
      tokenN++;
      return { status: 200, ok: true, json: async () => ({ access_token: `at-${tokenN}`, expires_in: 3600 }) };
    }
    const st = statuses ? (statuses.shift() ?? 200) : (sendStatus as number);
    return { status: st, ok: st >= 200 && st < 300, json: async () => sendBody };
  });
  return { fn, calls };
}

describe('FCM client', () => {
  it('exchanges the JWT, posts the v1 message, and caches the access token', async () => {
    let now = 1_700_000_000_000;
    const { fn, calls } = fakeFetch(200);
    const c = createFcmClient(SA, { fetch: fn, now: () => now });
    expect(await c.send('tok-1', { title: 'T', body: 'B', data: { room: 'ABCD' }, tag: 'room-ABCD' })).toBe('ok');
    expect(await c.send('tok-2', { title: 'T', body: 'B', data: {} })).toBe('ok');
    const oauth = calls.filter((x) => x.url === GOOGLE_TOKEN_URI);
    expect(oauth).toHaveLength(1);
    expect(oauth[0].body).toMatch(/^grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=[\w-]+\.[\w-]+\.[\w-]+$/);
    const send = calls.find((x) => x.url.includes('messages:send'))!;
    expect(send.url).toBe('https://fcm.googleapis.com/v1/projects/cm-test/messages:send');
    expect(send.headers.authorization).toBe('Bearer at-1');
    expect(JSON.parse(send.body)).toEqual({ message: {
      token: 'tok-1', notification: { title: 'T', body: 'B' }, data: { room: 'ABCD' },
      android: { priority: 'HIGH', notification: { tag: 'room-ABCD' } },
    } });
    // 54 minutes later the cached token is still used; at 56 minutes (< 5 min left) it is renewed.
    now += 54 * 60 * 1000;
    await c.send('tok-3', { title: 'T', body: 'B', data: {} });
    expect(calls.filter((x) => x.url === GOOGLE_TOKEN_URI)).toHaveLength(1);
    now += 2 * 60 * 1000;
    await c.send('tok-4', { title: 'T', body: 'B', data: {} });
    expect(calls.filter((x) => x.url === GOOGLE_TOKEN_URI)).toHaveLength(2);
  });

  it('a 401 renews the access token once', async () => {
    const { fn, calls } = fakeFetch([401, 200]);
    const c = createFcmClient(SA, { fetch: fn });
    expect(await c.send('tok', { title: 'T', body: 'B', data: {} })).toBe('ok');
    expect(calls.filter((x) => x.url === GOOGLE_TOKEN_URI)).toHaveLength(2);
  });

  it('reports a dead token as invalid and other failures as error', async () => {
    expect(await createFcmClient(SA, { fetch: fakeFetch(404, { error: { status: 'NOT_FOUND' } }).fn, log: () => {} }).send('t', { title: '', body: '', data: {} })).toBe('invalid');
    const unreg = { error: { status: 'INVALID_ARGUMENT', details: [{ errorCode: 'UNREGISTERED' }] } };
    expect(await createFcmClient(SA, { fetch: fakeFetch(400, unreg).fn, log: () => {} }).send('t', { title: '', body: '', data: {} })).toBe('invalid');
    expect(await createFcmClient(SA, { fetch: fakeFetch(503).fn, log: () => {} }).send('t', { title: '', body: '', data: {} })).toBe('error');
    const throwing = vi.fn(async () => { throw new Error('network'); });
    expect(await createFcmClient(SA, { fetch: throwing, log: () => {} }).send('t', { title: '', body: '', data: {} })).toBe('error');
  });

  it('invalid-token classification', () => {
    expect(isInvalidTokenResponse(404, { error: { status: 'NOT_FOUND' } })).toBe(true);
    expect(isInvalidTokenResponse(404, null)).toBe(false); // a bare 404 (proxy / wrong URL) is not a dead token
    expect(isInvalidTokenResponse(404, '<html>not found</html>')).toBe(false);
    expect(isInvalidTokenResponse(403, { error: { details: [{ errorCode: 'SENDER_ID_MISMATCH' }] } })).toBe(true);
    expect(isInvalidTokenResponse(400, { error: { message: 'The registration token is not a valid FCM registration token', details: [{ errorCode: 'INVALID_ARGUMENT' }] } })).toBe(true);
    expect(isInvalidTokenResponse(400, { error: { message: 'Invalid JSON payload', details: [{ errorCode: 'INVALID_ARGUMENT' }] } })).toBe(false);
    expect(isInvalidTokenResponse(429, { error: { details: [{ errorCode: 'QUOTA_EXCEEDED' }] } })).toBe(false);
  });

  it('every Google request carries a timeout; a hung OAuth exchange maps to error and does not stick', async () => {
    let hang = true;
    const signals: Array<AbortSignal | undefined> = [];
    const fn = vi.fn((url: string, init: { signal?: AbortSignal }) => {
      signals.push(init.signal);
      if (url === GOOGLE_TOKEN_URI && hang) {
        return new Promise<never>((_res, rej) => init.signal?.addEventListener('abort', () => rej(init.signal?.reason)));
      }
      if (url === GOOGLE_TOKEN_URI) return Promise.resolve({ status: 200, ok: true, json: async () => ({ access_token: 'at', expires_in: 3600 }) });
      return Promise.resolve({ status: 200, ok: true, json: async () => ({}) });
    });
    const lines: string[] = [];
    const c = createFcmClient(SA, { fetch: fn, timeoutMs: 20, log: (l) => lines.push(l) });
    const [a, b] = await Promise.all([c.send('t1', { title: '', body: '', data: {} }), c.send('t2', { title: '', body: '', data: {} })]);
    expect([a, b]).toEqual(['error', 'error']);
    expect(fn).toHaveBeenCalledTimes(1); // the two sends shared one exchange
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    hang = false; // the in-flight exchange was cleared: the next send mints a fresh token
    expect(await c.send('t3', { title: '', body: '', data: {} })).toBe('ok');
    expect(signals.every((s) => s instanceof AbortSignal)).toBe(true);
    expect(lines).toEqual(['[King] push send failed: status=timeout code=-']);
  });

  it('failures are logged rate-limited with status + code only (never the token)', async () => {
    let now = 1_000_000;
    const lines: string[] = [];
    const body = { error: { status: 'RESOURCE_EXHAUSTED', details: [{ errorCode: 'QUOTA_EXCEEDED' }] } };
    const c = createFcmClient(SA, { fetch: fakeFetch(429, body).fn, now: () => now, log: (l) => lines.push(l) });
    await c.send('secret-token-1', { title: '', body: 'hello', data: {} });
    await c.send('secret-token-2', { title: '', body: 'hello', data: {} });
    expect(lines).toEqual(['[King] push send failed: status=429 code=QUOTA_EXCEEDED']);
    now += 61_000;
    await c.send('secret-token-3', { title: '', body: 'hello', data: {} });
    expect(lines).toHaveLength(2);
    expect(lines.join(' ')).not.toMatch(/secret|hello/);
  });
});
