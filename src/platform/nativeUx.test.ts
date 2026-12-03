// Stage 51.7 — native UX polish: no SW in the app, back button order, privacy link.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { shouldRegisterServiceWorker } from '../pwa/usePwa';
import { handleBack, installBackButton, registerBackStep, runBackStep, hasBackStep, closeTopDomLayer } from './backButton';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('service worker decision', () => {
  it('is false in the native app even in production', () => {
    vi.stubEnv('VITE_APP_TARGET', 'native'); vi.stubEnv('PROD', true);
    expect(shouldRegisterServiceWorker()).toBe(false);
  });
  it('is unchanged on the web', () => {
    vi.stubEnv('VITE_APP_TARGET', ''); vi.stubEnv('PROD', true);
    expect(shouldRegisterServiceWorker()).toBe(true);
  });
});

describe('handleBack order', () => {
  it('closes a layer first, never exits', () => {
    const exit = vi.fn(); const closeTopLayer = vi.fn(() => true);
    handleBack({ closeTopLayer, atRoot: () => true }, exit);
    expect(exit).not.toHaveBeenCalled();
  });
  it('goes back when not at root, does not exit', () => {
    const exit = vi.fn(); const goBack = vi.fn(() => true);
    handleBack({ closeTopLayer: () => false, atRoot: () => false, goBack }, exit);
    expect(goBack).toHaveBeenCalled(); expect(exit).not.toHaveBeenCalled();
  });
  it('exits only at root and only when confirmed', () => {
    const exit = vi.fn();
    handleBack({ closeTopLayer: () => false, atRoot: () => true, confirmExit: () => false }, exit);
    expect(exit).not.toHaveBeenCalled();
    handleBack({ closeTopLayer: () => false, atRoot: () => true, confirmExit: () => true }, exit);
    expect(exit).toHaveBeenCalledTimes(1);
  });
});

describe('installBackButton', () => {
  it('registers on the App plugin and routes presses', async () => {
    let cb: () => void = () => {};
    const remove = vi.fn(); const exitApp = vi.fn();
    vi.stubGlobal('window', { Capacitor: { Plugins: { App: {
      addListener: (_e: string, f: () => void) => { cb = f; return Promise.resolve({ remove }); }, exitApp } } } });
    const closeTopLayer = vi.fn(() => false);
    const off = installBackButton({ closeTopLayer, atRoot: () => true });
    cb();
    expect(closeTopLayer).toHaveBeenCalled(); expect(exitApp).toHaveBeenCalledTimes(1);
    await Promise.resolve(); off(); expect(remove).toHaveBeenCalled();
  });
  it('is a no-op without the plugin', () => {
    expect(() => installBackButton({ closeTopLayer: () => false, atRoot: () => true })()).not.toThrow();
  });
});

describe('back step registry + DOM layer', () => {
  it('latest step wins and unregisters', () => {
    const a = vi.fn(() => true); const b = vi.fn(() => true);
    const ua = registerBackStep(a); const ub = registerBackStep(b);
    expect(hasBackStep()).toBe(true);
    runBackStep(); expect(b).toHaveBeenCalled(); expect(a).not.toHaveBeenCalled();
    ub(); ua(); expect(hasBackStep()).toBe(false); expect(runBackStep()).toBe(false);
  });
  it('replays Escape only when a dialog is open', () => {
    const dispatchEvent = vi.fn(); let open: object | null = null;
    vi.stubGlobal('KeyboardEvent', class { constructor(public type: string, public init: object) {} });
    const doc = { querySelector: () => open, dispatchEvent } as unknown as Document;
    expect(closeTopDomLayer(doc)).toBe(false); expect(dispatchEvent).not.toHaveBeenCalled();
    open = {};
    expect(closeTopDomLayer(doc)).toBe(true); expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });
});

describe('wiring guards', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('admin route is disabled in the app and the privacy link opens the system browser', () => {
    expect(read('src/main.tsx')).toContain('!isNativeApp() && isAdminPath');
    const p = read('src/ui/menu/ProfilePanel.tsx');
    expect(p).toContain('href="/privacy.html"');
    expect(p).toContain("SERVER_HTTP + '/privacy'");
  });
});
