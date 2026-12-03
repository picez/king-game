import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCrashReporter, installCrashReports, setCrashScreen, resetCrashReportsForTests } from './crashReports';

describe('createCrashReporter', () => {
  const mk = () => {
    const send = vi.fn();
    return { send, r: createCrashReporter({ send, screen: () => 'menu', version: '0.9.0' }) };
  };
  it('sends message, trimmed stack, screen and version', () => {
    const { send, r } = mk();
    const e = new Error('boom'); e.stack = 'Error: boom\n at f (https://x/a.js?room=ABC:1:2)\n' + 'z'.repeat(9000);
    r.report(e);
    expect(send).toHaveBeenCalledTimes(1);
    const p = send.mock.calls[0][0];
    expect(p.message).toBe('boom');
    expect(p.screen).toBe('menu');
    expect(p.appVersion).toBe('0.9.0');
    expect(p.stack.length).toBeLessThanOrEqual(4096);
    expect(p.stack).not.toContain('room=');
    expect(Object.keys(p).sort()).toEqual(['appVersion', 'message', 'screen', 'stack']);
  });
  it('dedupes by message + first frame', () => {
    const { send, r } = mk();
    const e = new Error('same'); e.stack = 'Error: same\n at f (a.js:1:1)';
    r.report(e); r.report(e);
    const e2 = new Error('same'); e2.stack = 'Error: same\n at g (b.js:1:1)';
    r.report(e2);
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('caps at 5 reports per session', () => {
    const { send, r } = mk();
    for (let i = 0; i < 9; i++) r.report(new Error(`m${i}`));
    expect(send).toHaveBeenCalledTimes(5);
  });
  it('describes non-Error rejections by type and key names only, never values', () => {
    const { send, r } = mk();
    r.report({ code: 1, secretText: 'hello player Ivan' });
    r.report({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, ['k'.repeat(40)]: 1 });
    expect(send).toHaveBeenCalledTimes(2);
    const m0 = send.mock.calls[0][0].message;
    expect(m0).toContain('object');
    expect(m0).toContain('code,secretText');
    expect(m0).not.toContain('Ivan');
    expect(m0).not.toContain('{');
    expect(send.mock.calls[1][0].message).toContain('a,b,c,d,e');
    expect(send.mock.calls[1][0].message).not.toContain(',f');
  });
  it('handles non-Error reasons and never throws when send fails', () => {
    const send = vi.fn(() => { throw new Error('net'); });
    const r = createCrashReporter({ send, screen: () => 'online', version: '1' });
    expect(() => r.report('plain string')).not.toThrow();
    expect(() => r.report(undefined)).not.toThrow();
  });
});

describe('installCrashReports', () => {
  const add = vi.fn();
  beforeEach(() => { resetCrashReportsForTests(); add.mockClear(); vi.stubGlobal('window', { addEventListener: add }); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('is a no-op on the website', () => {
    vi.stubEnv('VITE_APP_TARGET', 'web');
    installCrashReports();
    expect(add).not.toHaveBeenCalled();
  });
  it('in app mode listens for error + unhandledrejection, once', () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    installCrashReports(); installCrashReports();
    const types = add.mock.calls.map((c) => c[0]);
    expect(types.filter((t) => t === 'error')).toHaveLength(1);
    expect(types.filter((t) => t === 'unhandledrejection')).toHaveLength(1);
    setCrashScreen('solitaire');
  });
});
