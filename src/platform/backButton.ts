// ---------------------------------------------------------------------------
// Android hardware back button (Stage 51.7). Pure + testable: the app wires real handlers.
// Order: close the topmost open layer → one in-app step back → at the root, confirm + exit.
// ---------------------------------------------------------------------------
import { nativePlugin } from './native';

interface AppPlugin {
  addListener(event: 'backButton', cb: () => void): Promise<{ remove(): void }> | { remove(): void };
  exitApp(): void;
}

export interface BackHandlers {
  /** Close the topmost modal/panel/sheet; true when something was closed. */
  closeTopLayer(): boolean;
  /** True at the main menu root (nothing left to go back to). */
  atRoot(): boolean;
  /** One step back inside the app (e.g. menu pane → menu); false = not allowed / nothing to do. */
  goBack?(): boolean;
  /** Ask before exiting; defaults to "yes" when omitted. */
  confirmExit?(): boolean;
}

/** Pure decision, exported for tests. */
export function handleBack(h: BackHandlers, exitApp: () => void): void {
  if (h.closeTopLayer()) return;
  if (!h.atRoot()) { h.goBack?.(); return; } // at a table / screen without an in-app back: do nothing
  if (!h.confirmExit || h.confirmExit()) exitApp();
}

/** Registers the listener; returns an unsubscribe. No-op outside the app. */
export function installBackButton(handlers: BackHandlers): () => void {
  const app = nativePlugin<AppPlugin>('App');
  if (!app) return () => {};
  let removed = false;
  let handle: { remove(): void } | null = null;
  void Promise.resolve(app.addListener('backButton', () => handleBack(handlers, () => app.exitApp())))
    .then((h) => { if (removed) h.remove(); else handle = h; });
  return () => { removed = true; handle?.remove(); handle = null; };
}

// --- tiny registry so deep components (menu panes) can offer a "step back" ---
const steps: Array<() => boolean> = [];

/** Register a back step (returns true when it handled the press). Latest registered wins. */
export function registerBackStep(fn: () => boolean): () => void {
  steps.push(fn);
  return () => { const i = steps.lastIndexOf(fn); if (i >= 0) steps.splice(i, 1); };
}

export function hasBackStep(): boolean { return steps.length > 0; }

export function runBackStep(): boolean {
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i]()) return true;
  return false;
}

/** Close the topmost open dialog by replaying Escape (every layer already listens for it). */
export function closeTopDomLayer(doc: Document = document): boolean {
  const open = doc.querySelector('[role="dialog"]:not(.pwa-install), [aria-modal="true"]');
  if (!open) return false;
  doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}
