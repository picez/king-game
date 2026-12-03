// ---------------------------------------------------------------------------
// App-mode networking (Stage 51.4). In the bundled Capacitor app every request to
// the game server carries `Authorization: Bearer <token>` + `X-App-Version` instead
// of the cookie, and the WebSocket sends the same as subprotocols. On the web none
// of this is installed and nothing changes.
// ---------------------------------------------------------------------------

import { markUpdateRequired } from '../net/appVersion';
import { APP_VERSION, SERVER_HTTP, getAppTokenSync, isNativeApp } from './native';

const PATCHED = Symbol.for('cardMajlis.appFetchPatched');

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (typeof URL !== 'undefined' && input instanceof URL) return input.href;
  return (input as Request).url ?? '';
}

function isServerUrl(url: string): boolean {
  return url === SERVER_HTTP || url.startsWith(SERVER_HTTP + '/') || url.startsWith(SERVER_HTTP + '?');
}

/** Wraps `fetch` once; only server-bound requests are touched. */
export function installAppFetch(): void {
  const g = globalThis as unknown as { fetch: typeof fetch & { [PATCHED]?: boolean } };
  if (typeof g.fetch !== 'function' || g.fetch[PATCHED]) return;
  const original = g.fetch.bind(globalThis);
  const wrapped: typeof fetch & { [PATCHED]?: boolean } = (input, init) => {
    if (!isServerUrl(urlOf(input))) return original(input, init);
    const headers = new Headers(
      init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined),
    );
    const token = getAppTokenSync();
    if (token && !headers.has('authorization')) headers.set('authorization', `Bearer ${token}`);
    headers.set('x-app-version', APP_VERSION);
    return original(input, { ...init, headers, credentials: 'omit' }).then((res) => {
      if (res.status === 426) markUpdateRequired();
      return res;
    });
  };
  wrapped[PATCHED] = true;
  g.fetch = wrapped;
}

/** WebSocket subprotocols: undefined on the web; in the app version + bearer token. */
export function appWsProtocols(): string[] | undefined {
  if (!isNativeApp()) return undefined;
  const token = getAppTokenSync();
  return ['cardmajlis', `appver.${APP_VERSION}`, ...(token ? [`bearer.${token}`] : [])];
}
