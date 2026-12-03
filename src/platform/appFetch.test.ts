// Stage 51.4 — bearer fetch + WS protocols in app mode.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION, SERVER_HTTP, saveAppToken } from './native';
import { appWsProtocols, installAppFetch } from './appFetch';

interface Call { input: unknown; init?: RequestInit }
let calls: Call[];

beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    calls.push({ input, init });
    return new Response('{}');
  }));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await saveAppToken(null);
});

const hdr = (c: Call) => new Headers(c.init?.headers);

describe('installAppFetch', () => {
  it('adds bearer + version headers and omits credentials for the server', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    await saveAppToken('tok1');
    installAppFetch();
    await fetch(`${SERVER_HTTP}/api/me`, { headers: { 'content-type': 'application/json' } });
    const h = hdr(calls[0]);
    expect(h.get('authorization')).toBe('Bearer tok1');
    expect(h.get('x-app-version')).toBe(APP_VERSION);
    expect(h.get('content-type')).toBe('application/json');
    expect(calls[0].init?.credentials).toBe('omit');
  });

  it('omits Authorization without a token but keeps the version header', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    installAppFetch();
    await fetch(`${SERVER_HTTP}/api/me`);
    expect(hdr(calls[0]).get('authorization')).toBeNull();
    expect(hdr(calls[0]).get('x-app-version')).toBe(APP_VERSION);
  });

  it('leaves other origins and relative URLs untouched', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    await saveAppToken('tok1');
    installAppFetch();
    const init = { method: 'GET' };
    await fetch('https://example.com/x', init);
    await fetch('/cards/faces/a.png');
    expect(calls[0].init).toBe(init);
    expect(calls[1].init).toBeUndefined();
  });

  it('wraps once when called twice', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    installAppFetch();
    const first = globalThis.fetch;
    installAppFetch();
    expect(globalThis.fetch).toBe(first);
    await fetch(`${SERVER_HTTP}/api/me`);
    expect(calls).toHaveLength(1);
  });

  it('merges Headers, array and object forms and keeps an explicit Authorization', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    await saveAppToken('tok1');
    installAppFetch();
    await fetch(`${SERVER_HTTP}/a`, { headers: new Headers({ 'x-a': '1' }) });
    await fetch(`${SERVER_HTTP}/b`, { headers: [['x-b', '2']] });
    await fetch(`${SERVER_HTTP}/c`, { headers: { Authorization: 'Bearer explicit' } });
    expect(hdr(calls[0]).get('x-a')).toBe('1');
    expect(hdr(calls[0]).get('authorization')).toBe('Bearer tok1');
    expect(hdr(calls[1]).get('x-b')).toBe('2');
    expect(hdr(calls[2]).get('authorization')).toBe('Bearer explicit');
  });

  it('handles Request and URL inputs', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    await saveAppToken('tok1');
    installAppFetch();
    await fetch(new URL(`${SERVER_HTTP}/api/me`));
    await fetch(new Request(`${SERVER_HTTP}/api/me`, { headers: { 'x-r': '1' } }));
    expect(hdr(calls[0]).get('authorization')).toBe('Bearer tok1');
    expect(hdr(calls[1]).get('x-r')).toBe('1');
    expect(hdr(calls[1]).get('authorization')).toBe('Bearer tok1');
  });
});

describe('appWsProtocols', () => {
  it('is undefined on the web', () => {
    expect(appWsProtocols()).toBeUndefined();
  });
  it('lists cardmajlis, appver and bearer in the app', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    await saveAppToken('tok2');
    expect(appWsProtocols()).toEqual(['cardmajlis', `appver.${APP_VERSION}`, 'bearer.tok2']);
  });
  it('omits bearer without a token', () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    expect(appWsProtocols()).toEqual(['cardmajlis', `appver.${APP_VERSION}`]);
  });
});
