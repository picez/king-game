// Stage 51.5 — Google sign-in through the system browser + deep link (PKCE).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  codeChallengeFor, parseAuthDeepLink, resetAppSignInForTests, startAppSignIn, listenForAuthDeepLink, VERIFIER_KEY,
} from './appSignIn';
import { getAppTokenSync, saveAppToken } from './native';

const BASE = 'https://srv.test';

describe('codeChallengeFor (RFC 7636 Appendix B)', () => {
  it('matches the spec vector', async () => {
    expect(await codeChallengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))
      .toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('parseAuthDeepLink', () => {
  it('reads a code link', () => {
    expect(parseAuthDeepLink('com.cardmajlis.app://auth?code=abc123')).toEqual({ code: 'abc123' });
  });
  it('reads an error link', () => {
    expect(parseAuthDeepLink('com.cardmajlis.app://auth?error=banned')).toEqual({ error: 'banned' });
  });
  it('rejects foreign schemes, hosts and missing code', () => {
    expect(parseAuthDeepLink('https://evil.test/auth?code=abc')).toBeNull();
    expect(parseAuthDeepLink('other.app://auth?code=abc')).toBeNull();
    expect(parseAuthDeepLink('com.cardmajlis.app://other?code=abc')).toBeNull();
    expect(parseAuthDeepLink('com.cardmajlis.app://auth')).toBeNull();
    expect(parseAuthDeepLink('com.cardmajlis.app://auth?code=')).toBeNull();
    expect(parseAuthDeepLink('not a url')).toBeNull();
  });
});

let open: ReturnType<typeof vi.fn>;
let close: ReturnType<typeof vi.fn>;
let listener: ((e: { url: string }) => void) | null;
let remove: ReturnType<typeof vi.fn>;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); }, clear: () => m.clear(),
    key: () => null, get length() { return m.size; },
  } as Storage;
}

beforeEach(() => {
  resetAppSignInForTests();
  vi.stubGlobal('localStorage', memoryStorage());
  open = vi.fn(async () => {});
  close = vi.fn(async () => {});
  remove = vi.fn(async () => {});
  listener = null;
  vi.stubGlobal('window', {
    Capacitor: { Plugins: {
      Browser: { open, close },
      App: { addListener: vi.fn(async (_n: string, cb: (e: { url: string }) => void) => { listener = cb; return { remove }; }) },
    } },
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await saveAppToken(null);
});

describe('startAppSignIn', () => {
  it('posts the challenge, stores the verifier, opens the start URL once', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ticket: 'T 1' })));
    vi.stubGlobal('fetch', fetchMock);
    await startAppSignIn(BASE);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/app/login-ticket`);
    expect(init.method).toBe('POST');
    const verifier = localStorage.getItem(VERIFIER_KEY)!;
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.parse(init.body as string)).toEqual({ codeChallenge: await codeChallengeFor(verifier) });
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith({ url: `${BASE}/auth/google/start?app=1&ticket=T%201` });
  });
  it('throws and opens nothing when the ticket is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    await expect(startAppSignIn(BASE)).rejects.toThrow();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('listenForAuthDeepLink', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('exchanges the code with the verifier, saves the token, clears the verifier', async () => {
    localStorage.setItem(VERIFIER_KEY, 'V'.repeat(43));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ token: 'tok9' })));
    vi.stubGlobal('fetch', fetchMock);
    const done = vi.fn();
    const stop = listenForAuthDeepLink(BASE, done);
    await tick();
    listener!({ url: 'com.cardmajlis.app://auth?code=c1' });
    await tick(); await tick();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/app/session`);
    expect(JSON.parse(init.body as string)).toEqual({ code: 'c1', verifier: 'V'.repeat(43) });
    expect(close).toHaveBeenCalled();
    expect(getAppTokenSync()).toBe('tok9');
    expect(localStorage.getItem(VERIFIER_KEY)).toBeNull();
    expect(done).toHaveBeenCalledWith(true);
    stop();
    await tick();
    expect(remove).toHaveBeenCalled();
  });

  it('reports an error link without any exchange', async () => {
    localStorage.setItem(VERIFIER_KEY, 'V'.repeat(43));
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const done = vi.fn();
    listenForAuthDeepLink(BASE, done);
    await tick();
    listener!({ url: 'com.cardmajlis.app://auth?error=banned' });
    await tick();
    expect(done).toHaveBeenCalledWith(false, 'banned');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failed exchange reports an error and still clears the verifier; foreign links are ignored', async () => {
    localStorage.setItem(VERIFIER_KEY, 'V'.repeat(43));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"invalid_code"}', { status: 400 })));
    const done = vi.fn();
    listenForAuthDeepLink(BASE, done);
    await tick();
    listener!({ url: 'https://evil.test/?code=x' });
    await tick();
    expect(done).not.toHaveBeenCalled();
    listener!({ url: 'com.cardmajlis.app://auth?code=bad' });
    await tick(); await tick();
    expect(done).toHaveBeenCalledWith(false, 'error');
    expect(localStorage.getItem(VERIFIER_KEY)).toBeNull();
    expect(getAppTokenSync()).toBeNull();
  });

  it('maps a 403 banned exchange to banned', async () => {
    localStorage.setItem(VERIFIER_KEY, 'V'.repeat(43));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"banned"}', { status: 403 })));
    const done = vi.fn();
    listenForAuthDeepLink(BASE, done);
    await tick();
    listener!({ url: 'com.cardmajlis.app://auth?code=c' });
    await tick(); await tick();
    expect(done).toHaveBeenCalledWith(false, 'banned');
  });

  it('cold start: handles the launch URL once even if appUrlOpen repeats it', async () => {
    localStorage.setItem(VERIFIER_KEY, 'V'.repeat(43));
    const url = 'com.cardmajlis.app://auth?code=cold1';
    const w = (globalThis as unknown as { window: { Capacitor: { Plugins: { App: { getLaunchUrl?: unknown } } } } }).window;
    w.Capacitor.Plugins.App.getLaunchUrl = vi.fn(async () => ({ url }));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ token: 'tokC' })));
    vi.stubGlobal('fetch', fetchMock);
    const done = vi.fn();
    listenForAuthDeepLink(BASE, done);
    await tick(); await tick();
    listener!({ url });
    await tick(); await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith(true);
    expect(getAppTokenSync()).toBe('tokC');
  });

  it('re-registering with the same launch URL exchanges once and reports success once', async () => {
    localStorage.setItem(VERIFIER_KEY, 'V'.repeat(43));
    const url = 'com.cardmajlis.app://auth?code=again';
    const w = (globalThis as unknown as { window: { Capacitor: { Plugins: { App: { getLaunchUrl?: unknown } } } } }).window;
    w.Capacitor.Plugins.App.getLaunchUrl = vi.fn(async () => ({ url }));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ token: 'tokD' })));
    vi.stubGlobal('fetch', fetchMock);
    const done = vi.fn();
    const stop = listenForAuthDeepLink(BASE, done);
    await tick(); await tick();
    stop();
    listenForAuthDeepLink(BASE, done);
    await tick(); await tick(); await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith(true);
    expect(done).not.toHaveBeenCalledWith(false, expect.anything());
  });

  it('two attempts failing with the same error link both report and close the browser', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ticket: 'T' })));
    vi.stubGlobal('fetch', fetchMock);
    const done = vi.fn();
    listenForAuthDeepLink(BASE, done);
    await tick();
    for (let i = 0; i < 2; i++) {
      await startAppSignIn(BASE);
      listener!({ url: 'com.cardmajlis.app://auth?error=error' });
      await tick(); await tick();
    }
    expect(done).toHaveBeenCalledTimes(2);
    expect(done).toHaveBeenNthCalledWith(1, false, 'error');
    expect(done).toHaveBeenNthCalledWith(2, false, 'error');
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('a stale error launch URL with no pending sign-in is ignored', async () => {
    const w = (globalThis as unknown as { window: { Capacitor: { Plugins: { App: { getLaunchUrl?: unknown } } } } }).window;
    w.Capacitor.Plugins.App.getLaunchUrl = vi.fn(async () => ({ url: 'com.cardmajlis.app://auth?error=banned' }));
    const done = vi.fn();
    listenForAuthDeepLink(BASE, done);
    await tick(); await tick();
    expect(done).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });
  it('a code link with no pending sign-in (recents relaunch re-delivers an old intent) is ignored', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const w = (globalThis as unknown as { window: { Capacitor: { Plugins: { App: { getLaunchUrl?: unknown } } } } }).window;
    w.Capacitor.Plugins.App.getLaunchUrl = vi.fn(async () => ({ url: 'com.cardmajlis.app://auth?code=old' }));
    const done = vi.fn();
    listenForAuthDeepLink(BASE, done);
    await tick(); await tick();
    listener!({ url: 'com.cardmajlis.app://auth?code=old2' });
    await tick(); await tick();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });
});
