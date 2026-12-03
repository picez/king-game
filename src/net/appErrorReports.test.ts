import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  APP_ERROR_BODY_MAX, APP_ERROR_LIMITS, allowAppErrorReport, resetAppErrorLimiter, sanitizeAppErrorReport,
} from '../../server/appErrorReports';

const base = { message: 'boom', stack: 'Error: boom\n    at f (https://x.test/a.js:1:2)', screen: 'menu' };

describe('sanitizeAppErrorReport', () => {
  it('builds a server_errors row marked app:<screen>@version', () => {
    const r = sanitizeAppErrorReport(base, '0.9.0')!;
    expect(r.where).toBe('app:menu@0.9.0');
    expect(r.message).toBe('boom');
    expect(r.count).toBe(1);
    expect(r.fingerprint.startsWith('app:')).toBe(true);
  });
  it('fingerprint ignores app version and screen but not message / top frame', () => {
    const a = sanitizeAppErrorReport(base, '0.9.0')!;
    const b = sanitizeAppErrorReport({ ...base, screen: 'online' }, '0.9.1')!;
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(sanitizeAppErrorReport({ ...base, message: 'other' }, '0.9.0')!.fingerprint).not.toBe(a.fingerprint);
    expect(sanitizeAppErrorReport({ ...base, stack: 'Error: boom\n    at g (https://x.test/b.js:9:9)' }, '0.9.0')!.fingerprint).not.toBe(a.fingerprint);
  });
  it('ignores a client fingerprint and unknown fields, caps message and stack', () => {
    const r = sanitizeAppErrorReport({ ...base, fingerprint: 'evil', where: 'server', message: 'ab '.repeat(300), stack: 'cd '.repeat(3000) }, '0.9.0')!;
    expect(r.fingerprint).not.toContain('evil');
    expect(r.where.startsWith('app:')).toBe(true);
    expect(r.message.length).toBe(500);
    expect(r.stack!.length).toBe(4096);
  });
  it('maps an unknown screen to other, rejects bad input, strips URL queries', () => {
    expect(sanitizeAppErrorReport({ ...base, screen: '../x' }, '0.9.0')!.where).toBe('app:other@0.9.0');
    expect(sanitizeAppErrorReport({ message: '' }, '0.9.0')).toBeNull();
    expect(sanitizeAppErrorReport({ message: 5 }, '0.9.0')).toBeNull();
    const r = sanitizeAppErrorReport({ message: 'fail https://x.test/p?room=ABC&t=1', stack: 'at f (https://x.test/a.js?token=zzz:1:2)' }, '0.9.0')!;
    expect(r.message).not.toContain('room=');
    expect(r.stack).not.toContain('token=');
  });
});

describe('allowAppErrorReport', () => {
  it('limits per IP and recovers after the window', () => {
    resetAppErrorLimiter();
    for (let i = 0; i < 30; i++) expect(allowAppErrorReport('1.1.1.1', 0)).toBe(true);
    expect(allowAppErrorReport('1.1.1.1', 1)).toBe(false);
    expect(allowAppErrorReport('2.2.2.2', 1)).toBe(true);
    expect(allowAppErrorReport('1.1.1.1', 11 * 60 * 1000)).toBe(true);
  });
});

describe('allowAppErrorReport — spoof resistance', () => {
  it('evicts the oldest IPs on overflow instead of failing closed', () => {
    resetAppErrorLimiter();
    // Many distinct IPs, spread over time so the global cap is not hit.
    for (let i = 0; i < APP_ERROR_LIMITS.MAX_TRACKED + 50; i++) {
      allowAppErrorReport(`ip${i}`, Math.floor(i / 100) * (APP_ERROR_LIMITS.WINDOW_MS + 1));
    }
    expect(allowAppErrorReport('fresh', 1e12)).toBe(true);
  });
  it('has a global cap across all IPs', () => {
    resetAppErrorLimiter();
    let ok = 0;
    for (let i = 0; i < 300; i++) if (allowAppErrorReport(`g${i}`, 5)) ok++;
    expect(ok).toBe(APP_ERROR_LIMITS.MAX_GLOBAL);
  });
});

const upsertErrors = vi.fn(async () => {});
vi.mock('../../server/admin/store', () => ({ upsertErrors }));

describe('POST /api/app/error through handleApiRequest', () => {
  const call = async (headers: Record<string, string>, body: string, ip = '9.9.9.9') => {
    const { handleApiRequest } = await import('../../server/api');
    const req = Readable.from([Buffer.from(body)]) as unknown as IncomingMessage & { headers: Record<string, string> };
    Object.assign(req, { method: 'POST', url: '/api/app/error', headers, socket: { remoteAddress: ip } });
    const out = { status: 0 };
    const res = {
      headersSent: false, setHeader: () => {},
      writeHead(s: number) { out.status = s; return this; }, end: () => {},
    } as unknown as ServerResponse;
    await handleApiRequest(req, res);
    return out.status;
  };
  const good = JSON.stringify({ message: 'boom', stack: 'Error: boom\n at f (a.js:1:1)', screen: 'menu' });
  beforeEach(() => { process.env.DATABASE_URL = 'postgres://x'; resetAppErrorLimiter(); upsertErrors.mockClear(); });
  afterEach(() => { delete process.env.DATABASE_URL; delete process.env.TRUST_PROXY; });

  it('rejects (CSRF 403) a non-app request', async () => {
    expect(await call({}, good)).toBe(403);
    expect(upsertErrors).not.toHaveBeenCalled();
  });
  it('stores an app: fingerprint row for an app request', async () => {
    expect(await call({ 'x-app-version': '0.9.0' }, good)).toBe(200);
    const items = upsertErrors.mock.calls[0] as unknown as [{ fingerprint: string; where: string }[]];
    expect(items[0][0].fingerprint.startsWith('app:')).toBe(true);
    expect(items[0][0].where).toBe('app:menu@0.9.0');
  });
  it('413 on an oversize Content-Length', async () => {
    expect(await call({ 'x-app-version': '0.9.0', 'content-length': String(APP_ERROR_BODY_MAX + 1) }, good)).toBe(413);
  });
  it('429 after the per-IP limit; a forged X-Forwarded-For does not dodge it without TRUST_PROXY', async () => {
    let last = 0;
    for (let i = 0; i <= APP_ERROR_LIMITS.MAX_PER_WINDOW; i++) last = await call({ 'x-app-version': '0.9.0', 'x-forwarded-for': `1.2.3.${i}` }, good);
    expect(last).toBe(429);
  });
});

describe('app-only gate', () => {
  it('a cookie-less request with a bearer but no X-App-Version is refused (403|404)', async () => {
    process.env.DATABASE_URL = 'postgres://x';
    const { handleApiRequest } = await import('../../server/api');
    const req = Readable.from([Buffer.from('{}')]) as unknown as IncomingMessage;
    Object.assign(req, { method: 'POST', url: '/api/app/error', headers: { authorization: 'Bearer abc' }, socket: { remoteAddress: '8.8.8.8' } });
    let status = 0;
    const res = { headersSent: false, setHeader: () => {}, writeHead(s: number) { status = s; return this; }, end: () => {} } as unknown as ServerResponse;
    await handleApiRequest(req, res);
    delete process.env.DATABASE_URL;
    expect([403, 404]).toContain(status);
  });
});
