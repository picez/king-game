// ---------------------------------------------------------------------------
// Incoming invite App Links in the store app (Stage 51.9). On the website an invite
// `https://king-game-cqgd.onrender.com/?room=CODE` simply loads the page and StartMenu
// reads `?room=` from window.location. In the app the link arrives as an Android
// intent instead (appUrlOpen while running, getLaunchUrl on a cold start), and the
// WebView URL is https://localhost — so the code is handed over here and StartMenu
// feeds it into the SAME prefill-the-Join-sheet flow (never an auto-join).
// Sign-in deep links (com.cardmajlis.app://auth) are handled by appSignIn.ts only.
// ---------------------------------------------------------------------------
import { roomCodeFromQuery } from '../net/invite';
import { nativePlugin, SERVER_HTTP } from './native';

interface ListenerHandle { remove(): Promise<void> | void }
interface AppApi {
  addListener(name: 'appUrlOpen', cb: (e: { url: string }) => void): Promise<ListenerHandle> | ListenerHandle;
  getLaunchUrl?(): Promise<{ url: string } | undefined | null>;
}

/** The room code of an invite App Link (`<SERVER_HTTP>/?room=CODE`), else null. */
export function inviteCodeFromAppLink(url: string): string | null {
  if (typeof url !== 'string') return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.origin !== SERVER_HTTP || (u.pathname !== '/' && u.pathname !== '')) return null;
  return roomCodeFromQuery(u.search);
}

let pending: string | null = null;
const subscribers = new Set<(code: string) => void>();

function deliver(code: string): void {
  if (subscribers.size === 0) { pending = code; return; } // StartMenu not mounted (in a game)
  for (const cb of subscribers) cb(code);
}

function onUrl(url: string): void {
  const code = inviteCodeFromAppLink(url);
  if (code) deliver(code);
}

/**
 * Hands a room code from another native source (a push notification tap, Stage 52.7) to
 * the same prefill-the-Join-sheet pipeline. Invalid codes are ignored.
 */
export function openInviteCode(raw: string): void {
  const code = roomCodeFromQuery(`?room=${encodeURIComponent(String(raw ?? ''))}`);
  if (code) deliver(code);
}

/**
 * StartMenu subscribes while mounted. A code that arrived while it was not mounted is
 * delivered once, right away. Returns the unsubscribe function.
 */
export function subscribeInviteLinks(cb: (code: string) => void): () => void {
  subscribers.add(cb);
  if (pending) { const c = pending; pending = null; cb(c); }
  return () => { subscribers.delete(cb); };
}

/** Installs the native listener once at startup (app only). Returns an unsubscribe. */
export function installInviteLinks(): () => void {
  const app = nativePlugin<AppApi>('App');
  if (!app) return () => {};
  let handle: ListenerHandle | null = null;
  let stopped = false;
  // A cold start may report the launch URL both ways; that is harmless, because the
  // prefill is idempotent (same code, same Join sheet) and never joins by itself.
  void Promise.resolve(app.addListener('appUrlOpen', (e) => onUrl(e?.url ?? '')))
    .then((h) => { handle = h; if (stopped) void Promise.resolve(h.remove()).catch(() => {}); })
    .catch(() => {});
  void Promise.resolve(app.getLaunchUrl?.()).then((l) => {
    if (l?.url && !stopped) onUrl(l.url);
  }).catch(() => {});
  return () => { stopped = true; void Promise.resolve(handle?.remove()).catch(() => {}); };
}

/** Test-only reset. */
export function resetInviteLinksForTests(): void {
  pending = null;
  subscribers.clear();
}
