import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decideReview, initialReviewState, noteWin, startInAppUpdate, DAY_MS,
  type ReviewState,
} from './storeFeedback';

const NOW = 1_800_000_000_000;

describe('decideReview (pure)', () => {
  it('stays quiet before the 3rd win', () => {
    let s: ReviewState = initialReviewState();
    for (let i = 0; i < 2; i++) { const r = decideReview(s, NOW); expect(r.prompt).toBe(false); s = r.state; }
    expect(s.wins).toBe(2);
  });
  it('prompts on the 3rd win, then only after 20 more', () => {
    let s: ReviewState = { wins: 2, nextAtWins: 3, lastPromptAt: 0 };
    let r = decideReview(s, NOW);
    expect(r.prompt).toBe(true);
    s = r.state;
    expect(s.lastPromptAt).toBe(NOW);
    const later = NOW + 40 * DAY_MS;
    for (let i = 0; i < 19; i++) { r = decideReview(s, later); expect(r.prompt).toBe(false); s = r.state; }
    r = decideReview(s, later); // the 23rd win
    expect(s.wins).toBe(22);
    expect(r.prompt).toBe(true);
  });
  it('never more than once per 30 days; stays due and fires once the cap passes', () => {
    const s: ReviewState = { wins: 29, nextAtWins: 25, lastPromptAt: NOW - 10 * DAY_MS };
    const early = decideReview(s, NOW);
    expect(early.prompt).toBe(false);
    expect(early.state.nextAtWins).toBe(25);
    const ok = decideReview(early.state, NOW + 21 * DAY_MS);
    expect(ok.prompt).toBe(true);
    expect(ok.state.nextAtWins).toBe(ok.state.wins + 20);
  });
});

function fakeStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
}

describe('noteWin', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it('is a no-op on the website', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'web');
    const storage = fakeStorage();
    await noteWin('a', { storage, now: () => NOW });
    expect(storage.getItem('cardMajlis.reviewPrompt')).toBeNull();
  });
  it('counts a finished game once and requests the review on the 3rd win', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    const requestReview = vi.fn(async () => {});
    vi.stubGlobal('window', { Capacitor: { Plugins: { InAppReview: { requestReview } } } });
    const storage = fakeStorage();
    const deps = { storage, now: () => NOW };
    await noteWin('g1', deps); await noteWin('g1', deps); // re-render of the same game
    await noteWin('g2', deps);
    expect(requestReview).not.toHaveBeenCalled();
    await noteWin('g3', deps);
    expect(requestReview).toHaveBeenCalledTimes(1);
  });
});

function fakeUpdate(availability: number, extra: Record<string, unknown> = {}) {
  let listener: (s: { installStatus: number }) => void = () => {};
  const api = {
    getAppUpdateInfo: vi.fn(async () => ({ updateAvailability: availability, flexibleUpdateAllowed: true, ...extra })),
    startFlexibleUpdate: vi.fn(async () => ({ code: 0 })),
    completeFlexibleUpdate: vi.fn(async () => {}),
    addListener: vi.fn(async (_e: string, f: typeof listener) => { listener = f; return { remove: vi.fn() }; }),
  };
  return { api, fire: (installStatus: number) => listener({ installStatus }) };
}

describe('startInAppUpdate', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const install = (api: unknown) => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    vi.stubGlobal('window', { Capacitor: { Plugins: { AppUpdate: api } } });
  };
  it('does nothing without a plugin', async () => {
    const onReady = vi.fn();
    startInAppUpdate(onReady);
    expect(onReady).not.toHaveBeenCalled();
  });
  it('does not start when no update is available', async () => {
    const { api } = fakeUpdate(1);
    install(api);
    startInAppUpdate(vi.fn());
    await vi.waitFor(() => expect(api.getAppUpdateInfo).toHaveBeenCalled());
    await Promise.resolve();
    expect(api.startFlexibleUpdate).not.toHaveBeenCalled();
  });
  it('does not start when flexible updates are not allowed', async () => {
    const { api } = fakeUpdate(2, { flexibleUpdateAllowed: false });
    install(api);
    startInAppUpdate(vi.fn());
    await vi.waitFor(() => expect(api.getAppUpdateInfo).toHaveBeenCalled());
    await Promise.resolve();
    expect(api.startFlexibleUpdate).not.toHaveBeenCalled();
  });
  it('starts a flexible update and reports ready only when DOWNLOADED', async () => {
    const { api, fire } = fakeUpdate(2);
    install(api);
    const onReady = vi.fn();
    const ctl = startInAppUpdate(onReady);
    await vi.waitFor(() => expect(api.startFlexibleUpdate).toHaveBeenCalled());
    fire(2);
    expect(onReady).not.toHaveBeenCalled();
    fire(11);
    expect(onReady).toHaveBeenCalledTimes(1);
    await ctl.restart();
    expect(api.completeFlexibleUpdate).toHaveBeenCalled();
  });
  it('reports ready for an update downloaded in an earlier session', async () => {
    const { api } = fakeUpdate(3, { installStatus: 11 });
    install(api);
    const onReady = vi.fn();
    startInAppUpdate(onReady);
    await vi.waitFor(() => expect(onReady).toHaveBeenCalled());
    expect(api.startFlexibleUpdate).not.toHaveBeenCalled();
  });
  it('swallows plugin errors', async () => {
    const api = { getAppUpdateInfo: vi.fn(async () => { throw new Error('x'); }), addListener: vi.fn(async () => ({ remove() {} })) };
    install(api);
    startInAppUpdate(vi.fn());
    await vi.waitFor(() => expect(api.getAppUpdateInfo).toHaveBeenCalled());
  });
});

describe('startInAppUpdate dispose', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it('removes the listener and never starts a disposed update', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    const remove = vi.fn();
    const api = {
      getAppUpdateInfo: vi.fn(async () => ({ updateAvailability: 2, flexibleUpdateAllowed: true })),
      startFlexibleUpdate: vi.fn(async () => ({})), completeFlexibleUpdate: vi.fn(),
      addListener: vi.fn(async () => ({ remove })),
    };
    vi.stubGlobal('window', { Capacitor: { Plugins: { AppUpdate: api } } });
    startInAppUpdate(vi.fn()).dispose(); // StrictMode: first run is cleaned up immediately
    await vi.waitFor(() => expect(remove).toHaveBeenCalled());
    expect(api.startFlexibleUpdate).not.toHaveBeenCalled();
  });
});
