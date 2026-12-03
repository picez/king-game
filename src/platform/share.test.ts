import { afterEach, describe, expect, it, vi } from 'vitest';
import { canShareInvite, shareInvite } from './share';

const arg = { url: 'https://x/join/ABC', text: 'join', title: 'T' };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('shareInvite', () => {
  it('uses the Share plugin in the app', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    const share = vi.fn(async () => ({}));
    vi.stubGlobal('window', { Capacitor: { Plugins: { Share: { share } } } });
    expect(canShareInvite()).toBe(true);
    expect(await shareInvite(arg)).toBe('shared');
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: arg.url, text: arg.text }));
  });
  it('treats a cancelled native share as silent', async () => {
    vi.stubEnv('VITE_APP_TARGET', 'native');
    vi.stubGlobal('window', { Capacitor: { Plugins: { Share: { share: async () => { throw new Error('cancel'); } } } } });
    expect(await shareInvite(arg)).toBe('shared');
  });
  it('web: navigator.share when present', async () => {
    const share = vi.fn(async () => {});
    vi.stubGlobal('navigator', { share });
    expect(canShareInvite()).toBe(true);
    expect(await shareInvite(arg)).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: 'T', text: 'join', url: arg.url });
  });
  it('web: copies the link without navigator.share', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(canShareInvite()).toBe(false);
    expect(await shareInvite(arg)).toBe('copied');
    expect(writeText).toHaveBeenCalledWith(arg.url);
  });
  it('web: failed when nothing works', async () => {
    vi.stubGlobal('navigator', {});
    expect(await shareInvite(arg)).toBe('failed');
  });
});
