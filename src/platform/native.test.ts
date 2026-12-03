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

describe('app token persistence (Stage 51.4)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function memStorage() {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  }

  it('loads through the Capacitor Preferences plugin', async () => {
    const store = new Map<string, string>([['cardMajlis.appToken', 'from-prefs']]);
    vi.stubGlobal('window', { Capacitor: { Plugins: { Preferences: {
      get: async ({ key }: { key: string }) => ({ value: store.get(key) ?? null }),
      set: async ({ key, value }: { key: string; value: string }) => { store.set(key, value); },
      remove: async ({ key }: { key: string }) => { store.delete(key); },
    } } } });
    const { loadAppToken, getAppTokenSync: sync, saveAppToken: save } = await import('./native');
    expect(await loadAppToken()).toBe('from-prefs');
    expect(sync()).toBe('from-prefs');
    await save('next');
    expect(store.get('cardMajlis.appToken')).toBe('next');
    await save(null);
    expect(store.has('cardMajlis.appToken')).toBe(false);
  });

  it('falls back to localStorage without the plugin', async () => {
    const ls = memStorage();
    ls.setItem('cardMajlis.appToken', 'from-ls');
    vi.stubGlobal('localStorage', ls);
    const { loadAppToken, saveAppToken: save } = await import('./native');
    expect(await loadAppToken()).toBe('from-ls');
    await save('x');
    expect(ls.getItem('cardMajlis.appToken')).toBe('x');
    await save(null);
    expect(ls.getItem('cardMajlis.appToken')).toBeNull();
  });

  it('a save during a pending load wins over the stale load result', async () => {
    let release!: (v: { value: string | null }) => void;
    vi.stubGlobal('window', { Capacitor: { Plugins: { Preferences: {
      get: () => new Promise<{ value: string | null }>((r) => { release = r; }),
      set: async () => {},
      remove: async () => {},
    } } } });
    const { loadAppToken, getAppTokenSync: sync, saveAppToken: save } = await import('./native');
    const pending = loadAppToken();
    await save('fresh');
    release({ value: 'stale' });
    expect(await pending).toBe('fresh');
    expect(sync()).toBe('fresh');
  });
});
