// ---------------------------------------------------------------------------
// App Google sign-in (Stage 51.5). The app asks the server for a one-time ticket
// (binding a PKCE-style challenge), opens /auth/google/start in the system browser
// and waits for the `com.cardmajlis.app://auth?code=…` deep link. The code is
// exchanged together with the secret verifier for a bearer token. The verifier is
// kept in memory AND localStorage so it survives the WebView being backgrounded.
// ---------------------------------------------------------------------------
import { nativePlugin, saveAppToken } from './native';

export const VERIFIER_KEY = 'cardMajlis.appSignInVerifier';
const LINK_PREFIX = 'com.cardmajlis.app://auth';

interface BrowserApi { open(o: { url: string }): Promise<void>; close(): Promise<void> }
interface ListenerHandle { remove(): Promise<void> | void }
interface AppApi {
  addListener(name: 'appUrlOpen', cb: (e: { url: string }) => void): Promise<ListenerHandle> | ListenerHandle;
  getLaunchUrl?(): Promise<{ url: string } | undefined | null>;
}

let memVerifier: string | null = null;
/** Deep-link URLs already handled this process: getLaunchUrl() repeats for the whole process
 *  and the listener may be re-registered (StrictMode, base change), so never exchange twice. */
const handledUrls = new Set<string>();

/** Test-only: forget handled URLs and the in-memory verifier. */
export function resetAppSignInForTests(): void {
  handledUrls.clear();
  memVerifier = null;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** RFC 7636 S256: base64url(SHA-256(verifier)). */
export async function codeChallengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(digest));
}

function newVerifier(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32))); // 43 chars
}

function storeVerifier(v: string): void {
  memVerifier = v;
  try { localStorage.setItem(VERIFIER_KEY, v); } catch { /* memory copy still works */ }
}
function takeVerifier(): string | null {
  let v: string | null = null;
  try { v = localStorage.getItem(VERIFIER_KEY); } catch { v = null; }
  return v || memVerifier;
}
function clearVerifier(): void {
  memVerifier = null;
  try { localStorage.removeItem(VERIFIER_KEY); } catch { /* ignore */ }
}

/** Mint a ticket and open Google sign-in in the system browser. Throws if no ticket. */
export async function startAppSignIn(base: string): Promise<void> {
  const verifier = newVerifier();
  const res = await fetch(`${base}/api/app/login-ticket`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codeChallenge: await codeChallengeFor(verifier) }),
  });
  const data = res.ok ? ((await res.json().catch(() => null)) as { ticket?: string } | null) : null;
  if (!data?.ticket) throw new Error('login_ticket_failed');
  const browser = nativePlugin<BrowserApi>('Browser');
  if (!browser) throw new Error('browser_unavailable');
  storeVerifier(verifier);
  // The start URL consumes the ticket: open it exactly once, never prefetch.
  await browser.open({ url: `${base}/auth/google/start?app=1&ticket=${encodeURIComponent(data.ticket)}` });
}

/** Accepts only `com.cardmajlis.app://auth?code=…` or `?error=…`. */
export function parseAuthDeepLink(url: string): { code: string } | { error: string } | null {
  if (typeof url !== 'string' || !url.startsWith(LINK_PREFIX)) return null;
  const rest = url.slice(LINK_PREFIX.length);
  if (rest !== '' && rest[0] !== '?' && rest[0] !== '/') return null;
  const q = rest.indexOf('?');
  if (q < 0) return null;
  const params = new URLSearchParams(rest.slice(q + 1).split('#')[0]);
  const code = params.get('code');
  if (code) return { code };
  const error = params.get('error');
  if (error) return { error };
  return null;
}

async function exchange(base: string, code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const verifier = takeVerifier();
  clearVerifier(); // single use, whatever the outcome
  if (!verifier) return { ok: false, error: 'error' };
  try {
    const res = await fetch(`${base}/api/app/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, verifier }),
    });
    if (res.status === 403) return { ok: false, error: 'banned' };
    const data = res.ok ? ((await res.json().catch(() => null)) as { token?: string } | null) : null;
    if (!data?.token) return { ok: false, error: 'error' };
    await saveAppToken(data.token);
    return { ok: true };
  } catch {
    return { ok: false, error: 'error' };
  }
}

/** Listen for the sign-in deep link. Returns an unsubscribe function. */
export function listenForAuthDeepLink(
  base: string, onDone: (ok: boolean, error?: string) => void,
): () => void {
  const app = nativePlugin<AppApi>('App');
  if (!app) return () => {};
  let stopped = false;
  let handle: ListenerHandle | null = null;
  const stop = () => { stopped = true; void Promise.resolve(handle?.remove()).catch(() => {}); };

  const onUrl = (url: string) => {
    const link = parseAuthDeepLink(url);
    if (!link) return;
    if ('error' in link) {
      // Error links are deterministic, so dedupe by "a sign-in is pending" instead: a stale
      // launch URL (no verifier) is ignored; handling one consumes the pending state.
      if (!takeVerifier()) return;
      clearVerifier();
    } else {
      // No sign-in pending (e.g. Android re-delivers an old intent on a recents relaunch):
      // nothing to exchange, so no false error banner either (Stage 51.9).
      if (!takeVerifier()) return;
      if (handledUrls.has(url)) return; // codes are unique per attempt; launch URL / re-registration repeat them
      handledUrls.add(url);
    }
    void (async () => {
      try { await nativePlugin<BrowserApi>('Browser')?.close(); } catch { /* nothing open on Android */ }
      if ('error' in link) { onDone(false, link.error); return; }
      const r = await exchange(base, link.code);
      if (r.ok) onDone(true); else onDone(false, r.error);
    })();
  };

  void Promise.resolve(app.addListener('appUrlOpen', (e) => onUrl(e?.url ?? '')))
    .then((h) => { handle = h; if (stopped) stop(); }).catch(() => {});
  // Cold start: the app was killed while the browser was open, so the link launched it.
  void Promise.resolve(app.getLaunchUrl?.()).then((l) => { if (l?.url && !stopped) onUrl(l.url); }).catch(() => {});
  return stop;
}
