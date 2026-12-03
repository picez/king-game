// Stage 51.9 — incoming invite App Links in the store app feed the ?room= prefill flow.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inviteCodeFromAppLink, installInviteLinks, subscribeInviteLinks, resetInviteLinksForTests,
} from './inviteLinks';

const HOST = 'https://king-game-cqgd.onrender.com';
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('inviteCodeFromAppLink', () => {
  it('reads the room code of a server invite link (normalised)', () => {
    expect(inviteCodeFromAppLink(`${HOST}/?room=abcd`)).toBe('ABCD');
    expect(inviteCodeFromAppLink(`${HOST}?room=WXYZ`)).toBe('WXYZ');
    expect(inviteCodeFromAppLink(`${HOST}/?x=1&room=Q7K2#h`)).toBe('Q7K2');
  });
  it('ignores other hosts, paths, schemes, sign-in links and bad codes', () => {
    expect(inviteCodeFromAppLink('https://evil.test/?room=ABCD')).toBeNull();
    expect(inviteCodeFromAppLink(`${HOST}/admin?room=ABCD`)).toBeNull();
    expect(inviteCodeFromAppLink('http://king-game-cqgd.onrender.com/?room=ABCD')).toBeNull();
    expect(inviteCodeFromAppLink('com.cardmajlis.app://auth?code=abc')).toBeNull();
    expect(inviteCodeFromAppLink(`${HOST}/?room=ab`)).toBeNull();
    expect(inviteCodeFromAppLink(`${HOST}/`)).toBeNull();
    expect(inviteCodeFromAppLink('not a url')).toBeNull();
  });
});

describe('installInviteLinks + subscribeInviteLinks', () => {
  let listener: ((e: { url: string }) => void) | null;
  let getLaunchUrl: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetInviteLinksForTests();
    listener = null;
    getLaunchUrl = vi.fn(async () => null);
    vi.stubGlobal('window', {
      Capacitor: { Plugins: { App: {
        addListener: vi.fn(async (_n: string, cb: (e: { url: string }) => void) => { listener = cb; return { remove: vi.fn() }; }),
        getLaunchUrl,
      } } },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a warm appUrlOpen invite reaches the mounted StartMenu', async () => {
    installInviteLinks();
    await tick();
    const got = vi.fn();
    const off = subscribeInviteLinks(got);
    listener!({ url: `${HOST}/?room=abcd` });
    expect(got).toHaveBeenCalledWith('ABCD');
    listener!({ url: 'com.cardmajlis.app://auth?code=x' }); // sign-in links are not invites
    expect(got).toHaveBeenCalledTimes(1);
    off();
  });

  it('a cold-start launch URL is kept until StartMenu subscribes, then delivered once', async () => {
    getLaunchUrl.mockResolvedValue({ url: `${HOST}/?room=COLD` });
    installInviteLinks();
    await tick(); await tick();
    const got = vi.fn();
    subscribeInviteLinks(got)();
    expect(got).toHaveBeenCalledWith('COLD');
    const again = vi.fn();
    subscribeInviteLinks(again);
    expect(again).not.toHaveBeenCalled();
  });

  it('is a no-op on the website (no App plugin)', () => {
    vi.stubGlobal('window', {});
    expect(() => installInviteLinks()()).not.toThrow();
  });
});
