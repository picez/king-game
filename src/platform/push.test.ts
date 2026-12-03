// Stage 52.7 — app push notifications: permission flow, token registration, Profile toggle,
// notification tap routing. Fake Capacitor plugins; no network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  installPush, onOnlineRoomEntered, setPushEnabled, pushAvailable, pushPreference, routePushTap, resetPushForTests,
} from './push';
import { subscribeInviteLinks, resetInviteLinksForTests } from './inviteLinks';
import { subscribeAppActive, followAppState, isAppActive, resetAppActiveForTests } from './appActive';
import { saveAppToken } from './native';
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
  resetAppActiveForTests();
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

describe('sign-in changes', () => {
  it('login / logout → guest re-registers under the new bearer; a null token does not', async () => {
    const { plugin, fetchMock } = setup({ perm: 'granted' });
    installPush();
    await onOnlineRoomEntered();
    await tick();
    expect(plugin.register).toHaveBeenCalledTimes(1);
    await saveAppToken('bearer-google-account');
    await tick();
    expect(plugin.register).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2); // POST again; the fetch patch adds the NEW bearer
    await saveAppToken('bearer-google-account'); // same token → nothing
    await saveAppToken(null); // logout: the server already dropped this session's tokens
    await tick();
    expect(plugin.register).toHaveBeenCalledTimes(2);
    await saveAppToken('bearer-new-guest');
    await tick();
    expect(plugin.register).toHaveBeenCalledTimes(3);
    await saveAppToken(null);
  });

  it('nothing is registered on a sign-in change while notifications are off', async () => {
    const { plugin } = setup({ perm: 'granted' });
    localStorage.setItem('cardMajlis.pushPref', 'off');
    installPush();
    await saveAppToken('bearer-x');
    await tick();
    expect(plugin.register).not.toHaveBeenCalled();
    await saveAppToken(null);
  });
});

describe('failed DELETE', () => {
  it('is retried at app start and on the next online room until it succeeds', async () => {
    const { fetchMock } = setup({ perm: 'granted' });
    installPush();
    await onOnlineRoomEntered();
    await tick();
    fetchMock.mockImplementationOnce(async () => { throw new Error('offline'); });
    await setPushEnabled(false);
    expect(localStorage.getItem('cardMajlis.pushToken')).toBe('fcm-token-1234567890abcdef');
    fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    resetPushForTests();
    installPush(); // app start
    await tick();
    expect(localStorage.getItem('cardMajlis.pushToken')).toBe('fcm-token-1234567890abcdef');
    await onOnlineRoomEntered(); // next room: succeeds
    expect(localStorage.getItem('cardMajlis.pushToken')).toBeNull();
    expect(fetchMock).toHaveBeenLastCalledWith(`${HOST}/api/app/push-token`, expect.objectContaining({ method: 'DELETE' }));
  });
});

describe('app foreground/background', () => {
  function installApp() {
    let cb: (s: { isActive: boolean }) => void = () => {};
    const addListener = vi.fn(async (_e: string, f: typeof cb) => { cb = f; return { remove: vi.fn() }; });
    vi.stubGlobal('window', { Capacitor: { Plugins: { App: { addListener } } } });
    return { fire: (isActive: boolean) => cb({ isActive }), addListener };
  }

  it('subscribeAppActive follows appStateChange through ONE native listener', async () => {
    const { fire, addListener } = installApp();
    const seen: boolean[] = [];
    const off = subscribeAppActive((a) => seen.push(a));
    const off2 = subscribeAppActive(() => {});
    await tick();
    fire(false); fire(true);
    off();
    fire(false);
    expect(seen).toEqual([false, true]);
    expect(isAppActive()).toBe(false);
    expect(addListener).toHaveBeenCalledTimes(1);
    off2();
  });

  it('followAppState: sends every change on the current transport and tells a new socket it is backgrounded', async () => {
    const { fire } = installApp();
    const room = { send: vi.fn() };
    const presence = { send: vi.fn() };
    const a = followAppState(() => room);
    const b = followAppState(() => presence); // the menu presence socket uses the same helper
    await tick();
    a.connected(room);
    expect(room.send).not.toHaveBeenCalled(); // foreground: a fresh socket needs nothing
    fire(false);
    expect(room.send).toHaveBeenLastCalledWith({ t: 'APP_STATE', active: false });
    expect(presence.send).toHaveBeenLastCalledWith({ t: 'APP_STATE', active: false });
    const reconnected = { send: vi.fn() };
    b.connected(reconnected);
    expect(reconnected.send).toHaveBeenCalledWith({ t: 'APP_STATE', active: false });
    fire(true);
    expect(presence.send).toHaveBeenLastCalledWith({ t: 'APP_STATE', active: true });
    a.stop(); b.stop();
    fire(false);
    expect(presence.send).toHaveBeenCalledTimes(2);
  });

  it('is a no-op on the website', () => {
    vi.stubGlobal('window', {});
    const t = { send: vi.fn() };
    const f = followAppState(() => t);
    f.connected(t);
    f.stop();
    expect(() => subscribeAppActive(() => {})()).not.toThrow();
    expect(t.send).not.toHaveBeenCalled();
  });
});
