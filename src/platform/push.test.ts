// Stage 52.7 — app push notifications: permission flow, token registration, Profile toggle,
// notification tap routing. Fake Capacitor plugins; no network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installPush, onOnlineRoomEntered, setPushEnabled, pushAvailable, pushPreference, routePushTap, resetPushForTests,
} from './push';
import { subscribeInviteLinks, resetInviteLinksForTests } from './inviteLinks';
import { subscribeAppActive } from './appActive';
import { SESSION_KEY } from '../net/session';

const HOST = 'https://king-game-cqgd.onrender.com';
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

type Perm = 'granted' | 'denied' | 'prompt';
function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
  };
}

function setup(opts: { perm?: Perm; answer?: Perm } = {}) {
  let perm: Perm = opts.perm ?? 'prompt';
  const listeners: Record<string, (e: unknown) => void> = {};
  const plugin = {
    checkPermissions: vi.fn(async () => ({ receive: perm })),
    requestPermissions: vi.fn(async () => { perm = opts.answer ?? 'granted'; return { receive: perm }; }),
    register: vi.fn(async () => { listeners.registration?.({ value: 'fcm-token-1234567890abcdef' }); }),
    addListener: vi.fn(async (name: string, cb: (e: unknown) => void) => { listeners[name] = cb; return { remove: vi.fn() }; }),
  };
  vi.stubGlobal('window', { Capacitor: { Plugins: { PushNotifications: plugin } } });
  vi.stubGlobal('localStorage', memStorage());
  const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
  vi.stubGlobal('fetch', fetchMock);
  return { plugin, listeners, fetchMock };
}

beforeEach(() => {
  resetPushForTests();
  resetInviteLinksForTests();
  vi.stubEnv('VITE_APP_TARGET', 'native');
  vi.stubEnv('VITE_PUSH', '1');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('availability', () => {
  it('needs the app, a Firebase-enabled build, and the plugin', () => {
    setup();
    expect(pushAvailable()).toBe(true);
    vi.stubEnv('VITE_PUSH', '');
    expect(pushAvailable()).toBe(false); // built without google-services.json → never register
    vi.stubEnv('VITE_PUSH', '1');
    vi.stubEnv('VITE_APP_TARGET', '');
    vi.stubGlobal('window', {});
    expect(pushAvailable()).toBe(false); // website
  });

  it('website: entering a room and the toggle do nothing', async () => {
    vi.stubEnv('VITE_APP_TARGET', '');
    vi.stubGlobal('window', {});
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    await onOnlineRoomEntered();
    expect(await setPushEnabled(true)).toBe('off');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('permission flow', () => {
  it('asks the first time a room is entered, registers, and posts the token', async () => {
    const { plugin, fetchMock } = setup();
    installPush();
    await tick();
    expect(plugin.requestPermissions).not.toHaveBeenCalled(); // never at launch
    await onOnlineRoomEntered();
    await tick();
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1);
    expect(plugin.register).toHaveBeenCalledTimes(1);
    expect(pushPreference()).toBe('on');
    expect(fetchMock).toHaveBeenCalledWith(`${HOST}/api/app/push-token`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ token: 'fcm-token-1234567890abcdef' }),
    }));
    await onOnlineRoomEntered(); // once per run
    expect(plugin.register).toHaveBeenCalledTimes(1);
  });

  it('a refusal is remembered as off and never asked again', async () => {
    const { plugin, fetchMock } = setup({ answer: 'denied' });
    installPush();
    await onOnlineRoomEntered();
    expect(pushPreference()).toBe('off');
    resetPushForTests();
    await onOnlineRoomEntered();
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1);
    expect(plugin.register).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('already granted (Android < 13): no prompt, just registers', async () => {
    const { plugin } = setup({ perm: 'granted' });
    await onOnlineRoomEntered();
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
    expect(plugin.register).toHaveBeenCalledTimes(1);
  });
});

describe('Profile toggle', () => {
  it('off deletes the stored token; on registers again', async () => {
    const { plugin, fetchMock } = setup({ perm: 'granted' });
    installPush();
    await onOnlineRoomEntered();
    await tick();
    expect(await setPushEnabled(false)).toBe('off');
    expect(fetchMock).toHaveBeenLastCalledWith(`${HOST}/api/app/push-token`, expect.objectContaining({
      method: 'DELETE', body: JSON.stringify({ token: 'fcm-token-1234567890abcdef' }),
    }));
    expect(pushPreference()).toBe('off');
    expect(await setPushEnabled(true)).toBe('on');
    await tick();
    expect(plugin.register).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(`${HOST}/api/app/push-token`, expect.objectContaining({ method: 'POST' }));
  });

  it('on while the OS blocks notifications reports denied', async () => {
    setup({ perm: 'denied' });
    expect(await setPushEnabled(true)).toBe('denied');
    expect(pushPreference()).toBe('off');
  });
});

describe('notification tap', () => {
  it('data.room goes to the invite pipeline', async () => {
    const { listeners } = setup();
    installPush();
    await tick();
    const got = vi.fn();
    subscribeInviteLinks(got);
    listeners.pushNotificationActionPerformed({ actionId: 'tap', notification: { data: { room: 'ab12', kind: 'invite' } } });
    expect(got).toHaveBeenCalledWith('AB12');
  });

  it('the room of the saved session is not prefilled (the app resumes it); junk is ignored', () => {
    setup();
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      version: 1, serverUrl: 'wss://x/ws', roomCode: 'AB12', reconnectToken: 't', playerName: 'P',
      role: 'join', seatIndex: 0, savedAt: Date.now(),
    }));
    const got = vi.fn();
    subscribeInviteLinks(got);
    routePushTap({ room: 'AB12', kind: 'turn' });
    routePushTap({ room: 42 });
    routePushTap(undefined);
    expect(got).not.toHaveBeenCalled();
    routePushTap({ room: 'CD34' });
    expect(got).toHaveBeenCalledWith('CD34');
  });
});

describe('subscribeAppActive', () => {
  it('follows appStateChange and unsubscribes', async () => {
    let cb: (s: { isActive: boolean }) => void = () => {};
    const remove = vi.fn();
    vi.stubGlobal('window', { Capacitor: { Plugins: { App: { addListener: async (_e: string, f: typeof cb) => { cb = f; return { remove }; } } } } });
    const seen: boolean[] = [];
    const off = subscribeAppActive((a) => seen.push(a));
    await tick();
    cb({ isActive: false }); cb({ isActive: true });
    off();
    cb({ isActive: false });
    expect(seen).toEqual([false, true]);
    expect(remove).toHaveBeenCalled();
  });
  it('is a no-op on the website', () => {
    vi.stubGlobal('window', {});
    expect(() => subscribeAppActive(() => {})()).not.toThrow();
  });
});
