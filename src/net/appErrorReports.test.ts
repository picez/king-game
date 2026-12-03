import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  APP_ERROR_BODY_MAX, allowAppErrorReport, resetAppErrorLimiter, sanitizeAppErrorReport,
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

describe('POST /api/app/error wiring', () => {
  const api = readFileSync(join(__dirname, '../../server/api.ts'), 'utf8');
  it('is app-only, rate limited, 8 KB capped, and stored via upsertErrors', () => {
    expect(APP_ERROR_BODY_MAX).toBe(8 * 1024);
    expect(api).toContain("path === '/api/app/error' && method === 'POST'");
    const fn = api.slice(api.indexOf('async function handleAppError'));
    expect(fn).toContain('version === null');
    expect(fn).toContain('allowAppErrorReport');
    expect(fn).toContain('APP_ERROR_BODY_MAX');
    expect(fn).toContain('upsertErrors');
  });
});
