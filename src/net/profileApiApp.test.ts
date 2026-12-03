// Stage 51.4 — app-mode token handling in profileApi.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureGuestSession, logout } from './profileApi';
import { getAppTokenSync, saveAppToken } from '../platform/native';

const body = (extra: object) => new Response(JSON.stringify({ user: { id: 'u', displayName: null, isGuest: true }, guestKey: 'k', settings: null, ...extra }));

afterEach(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); await saveAppToken(null); });

describe('profileApi in the app', () => {
  it('stores the returned token; fails without one', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    vi.stubGlobal('fetch', vi.fn(async () => body({ token: 'abc' })));
    expect((await ensureGuestSession('https://x', null))?.guestKey).toBe('k');
    expect(getAppTokenSync()).toBe('abc');
    vi.stubGlobal('fetch', vi.fn(async () => body({})));
    expect(await ensureGuestSession('https://x', null)).toBeNull();
  });
  it('clears the token after logout', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    await saveAppToken('abc');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"ok":true}')));
    expect(await logout('https://x')).toBe(true);
    expect(getAppTokenSync()).toBeNull();
  });
  it('web: a token-less response still succeeds and nothing is stored', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => body({})));
    expect(await ensureGuestSession('https://x', null)).not.toBeNull();
    expect(getAppTokenSync()).toBeNull();
  });
});
