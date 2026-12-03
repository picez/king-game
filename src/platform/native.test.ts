// Stage 51.1 — native platform seam.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAppTokenSync, isNativeApp, saveAppToken, serverMediaUrl, SERVER_HTTP } from './native';

afterEach(() => vi.unstubAllEnvs());

describe('serverMediaUrl', () => {
  it('returns the input on the web', () => {
    expect(serverMediaUrl('/api/avatar/x.webp?v=1')).toBe('/api/avatar/x.webp?v=1');
    expect(isNativeApp()).toBe(false);
  });
  it('prefixes root-relative api URLs in the app', () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    expect(isNativeApp()).toBe(true);
    expect(serverMediaUrl('/api/avatar/x.webp?v=1')).toBe(`${SERVER_HTTP}/api/avatar/x.webp?v=1`);
    expect(SERVER_HTTP).toBe('https://king-game-cqgd.onrender.com');
  });
  it('passes absolute URLs and null through', () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    expect(serverMediaUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
    expect(serverMediaUrl('data:image/png;base64,AAA')).toBe('data:image/png;base64,AAA');
    expect(serverMediaUrl(null)).toBeNull();
  });
});

describe('app token', () => {
  it('save then sync read, and null clears', async () => {
    await saveAppToken('t');
    expect(getAppTokenSync()).toBe('t');
    await saveAppToken(null);
    expect(getAppTokenSync()).toBeNull();
  });
});
