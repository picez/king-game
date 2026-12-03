import { afterEach, describe, expect, it, vi } from 'vitest';
import { startKeepAwake } from './keepAwake';

function install() {
  const log: string[] = [];
  let cb: (s: { isActive: boolean }) => void = () => {};
  const remove = vi.fn();
  vi.stubGlobal('window', { Capacitor: {
    Plugins: {
      KeepAwake: { keepAwake: async () => { log.push('on'); }, allowSleep: async () => { log.push('off'); } },
      App: { addListener: async (_e: string, f: typeof cb) => { cb = f; return { remove }; } },
    },
  } });
  return { log, fire: (isActive: boolean) => cb({ isActive }), remove };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('startKeepAwake', () => {
  it('is a no-op without the plugin (web)', () => {
    expect(() => startKeepAwake()()).not.toThrow();
  });
  it('keeps awake, follows background/foreground, and sleeps on cleanup', async () => {
    const { log, fire, remove } = install();
    const stop = startKeepAwake();
    await Promise.resolve(); await Promise.resolve();
    fire(false); fire(true);
    stop();
    expect(log).toEqual(['on', 'off', 'on', 'off']);
    expect(remove).toHaveBeenCalled();
  });
  it('ignores a late appStateChange after cleanup', async () => {
    const { log, fire } = install();
    const stop = startKeepAwake();
    await Promise.resolve(); await Promise.resolve();
    stop();
    fire(true);
    expect(log).toEqual(['on', 'off']);
  });
});
