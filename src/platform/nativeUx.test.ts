// Stage 51.7 — native UX polish: no SW in the app, back button order, privacy link.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  // minimal fake DOM: layers are plain objects
  type Fake = { click?: () => void; closer?: boolean; block?: boolean; removed?: boolean };
  function fakeDoc(layers: Fake[], onEsc?: (e: { defaultPrevented: boolean }) => void) {
    const mk = (l: Fake) => ({
      matches: () => false,
      querySelector: (sel: string) => (sel === '[data-back-close]' ? (l.closer ? { click: l.click } : null)
        : l.block ? {} : null),
    });
    const els = layers.map(mk);
    return {
      querySelectorAll: () => els,
      contains: (el: unknown) => !layers[els.indexOf(el as never)]?.removed,
      dispatchEvent: (e: { defaultPrevented: boolean }) => { onEsc?.(e); return true; },
    } as unknown as Document;
  }
  beforeEach(() => {
    vi.stubGlobal('KeyboardEvent', class { defaultPrevented = false; constructor(public type: string, public init: object) {} });
  });
  it('no layer -> false', () => { expect(closeTopDomLayer(fakeDoc([]))).toBe(false); });
  it('clicks data-back-close of the TOPMOST layer only', () => {
    const lower = vi.fn(); const top = vi.fn();
    expect(closeTopDomLayer(fakeDoc([{ closer: true, click: lower }, { closer: true, click: top }]))).toBe(true);
    expect(top).toHaveBeenCalledTimes(1); expect(lower).not.toHaveBeenCalled();
  });
  it('data-back-block swallows without Escape', () => {
    const esc = vi.fn();
    expect(closeTopDomLayer(fakeDoc([{ block: true }], esc))).toBe(true);
    expect(esc).not.toHaveBeenCalled();
  });
  it('plain layer: Escape replayed; unhandled falls through (false)', () => {
    const esc = vi.fn();
    expect(closeTopDomLayer(fakeDoc([{}], esc))).toBe(false);
    expect(esc).toHaveBeenCalledTimes(1);
  });
  it('plain layer: handled when Escape is consumed or the layer disappears', () => {
    expect(closeTopDomLayer(fakeDoc([{}], (e) => { e.defaultPrevented = true; }))).toBe(true);
    const l: Fake = {};
    expect(closeTopDomLayer(fakeDoc([l], () => { l.removed = true; }))).toBe(true);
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
  it('Stage 51.9: no server picker / admin tile in the app; app invites use the server origin', () => {
    expect(read('src/ui/menu/ProfilePanel.tsx')).toMatch(/\{!isNativeApp\(\) && \(<>\s*<h3 className="profile-section-head">\{t\('profile\.connection'\)\}/);
    const menu = read('src/ui/StartMenu.tsx');
    expect(menu).toContain('account.isAdmin && !isNativeApp() &&');
    expect(menu).toContain('subscribeInviteLinks(prefillInvite)');
    expect(read('src/ui/online/Lobby.tsx')).toContain('isNativeApp() ? SERVER_HTTP : window.location.origin');
    expect(read('src/main.tsx')).toContain('installInviteLinks()');
  });
});

describe('data-back-* markers (source guard)', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  const closable = [
    'components/GameHelpModal', 'components/ScoreTrackerButton', 'deberc/DebercHelp', 'deberc/DebercScoreTable',
    'deberc/DebercTricksReview', 'durak/DurakHelp', 'GameScreen', 'hearts/HeartsHelp', 'poker/PokerHandRankings',
    'poker/PokerActionLog', 'poker/PokerUnrankedDialog', 'preferans/PreferansHelp', 'solitaire/SolitaireHub',
    'solitaire/SolitaireGame', 'tarneeb/TarneebHelp', 'tarneeb/TarneebTricksReview',
  ];
  const blocked = [
    'tarneeb/TarneebGameScreen', 'preferans/PreferansGameScreen', 'hearts/HeartsGameScreen',
    'fiftyOne/FiftyOneGameScreen', 'online/PermanentLeaveControl', 'deberc/DebercGameScreen',
  ];
  it.each(closable)('%s carries data-back-close', (f) => { expect(read(`src/ui/${f}.tsx`)).toContain('data-back-close'); });
  it.each(blocked)('%s carries data-back-block', (f) => { expect(read(`src/ui/${f}.tsx`)).toContain('data-back-block'); });
});
