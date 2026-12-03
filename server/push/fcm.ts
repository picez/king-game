// ---------------------------------------------------------------------------
// Stage 52.7 — Firebase Cloud Messaging (HTTP v1) sender, no SDK.
//
// The root lockfile policy rules out firebase-admin, so this is the whole client:
//   1. a service-account JWT (RS256, signed with node:crypto) is exchanged at Google's
//      OAuth2 token endpoint for an access token (cached until ~5 min before expiry);
//   2. POST https://fcm.googleapis.com/v1/projects/<project_id>/messages:send.
// The service account JSON comes from env FCM_SERVICE_ACCOUNT (see notify.ts). Nothing
// here logs a token, a key, or a message body.
// ---------------------------------------------------------------------------

import { createPrivateKey, createSign } from 'node:crypto';

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
/** Refresh the access token this long before Google says it expires. */
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;
/** Every Google request is aborted after this long (a hung OAuth exchange must not stall pushes). */
export const FCM_FETCH_TIMEOUT_MS = 10_000;
/** The same failure (status + error code) is logged at most once per this window. */
const FAILURE_LOG_WINDOW_MS = 60_000;

export interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  tokenUri: string;
}

/** Parses the service-account JSON (as downloaded from Google Cloud); null when unusable. */
export function parseServiceAccount(raw: string | undefined | null): ServiceAccount | null {
  if (!raw || !raw.trim()) return null;
  let j: Record<string, unknown>;
  try { j = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  const projectId = j.project_id, clientEmail = j.client_email;
  // Render env values sometimes arrive with literal "\n" sequences in the PEM.
  const privateKey = typeof j.private_key === 'string' ? j.private_key.replace(/\\n/g, '\n') : null;
  if (typeof projectId !== 'string' || !projectId || typeof clientEmail !== 'string' || !clientEmail || !privateKey) return null;
  const tokenUri = typeof j.token_uri === 'string' && j.token_uri.startsWith('https://') ? j.token_uri : GOOGLE_TOKEN_URI;
  return { projectId, clientEmail, privateKey, tokenUri };
}

/** True when the PEM parses as a private key (checked once at startup). */
export function isUsablePrivateKey(pem: string): boolean {
  try { createPrivateKey(pem); return true; } catch { return false; }
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** The signed JWT assertion for the OAuth2 jwt-bearer grant. `nowSec` = unix seconds. */
export function buildJwtAssertion(sa: ServiceAccount, nowSec: number): string {
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = { iss: sa.clientEmail, scope: FCM_SCOPE, aud: sa.tokenUri, iat: nowSec, exp: nowSec + 3600 };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return `${unsigned}.${b64url(signer.sign(sa.privateKey))}`;
}

/** The FCM error code of a response body (for logs: never the token or the message). */
function errorCodeOf(body: unknown): string {
  const err = (body as { error?: { status?: unknown; details?: Array<{ errorCode?: unknown }> } } | null)?.error;
  const code = Array.isArray(err?.details) ? err.details.find((d) => typeof d?.errorCode === 'string')?.errorCode : undefined;
  const v = typeof code === 'string' ? code : typeof err?.status === 'string' ? err.status : '-';
  return v.replace(/[^A-Z_]/g, '').slice(0, 40) || '-';
}

/** One notification to one device. `data` values must be strings (FCM rule). */
export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, string>;
  /** Same tag replaces the previous notification on the device (e.g. one per room). */
  tag?: string;
}

/** ok = accepted; invalid = the token is dead (delete it); error = anything else (keep it). */
export type SendResult = 'ok' | 'invalid' | 'error';

export interface FcmClient {
  send(token: string, msg: PushMessage): Promise<SendResult>;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) =>
  Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;

/** True when an FCM error response says the registration token itself is unusable. */
export function isInvalidTokenResponse(status: number, body: unknown): boolean {
  const err = (body as { error?: { status?: unknown; details?: Array<{ errorCode?: unknown }> } } | null)?.error;
  const codes = Array.isArray(err?.details) ? err.details.map((d) => d?.errorCode) : [];
  if (codes.includes('UNREGISTERED')) return true;
  // A dead token is 404 NOT_FOUND with that status in the body — not just any 404 (a proxy/URL error).
  if (status === 404 && err?.status === 'NOT_FOUND') return true;
  // A token from another Firebase project, or a malformed token string.
  if (status === 403 && codes.includes('SENDER_ID_MISMATCH')) return true;
  if (status === 400 && codes.includes('INVALID_ARGUMENT')) {
    const msg = String((body as { error?: { message?: unknown } } | null)?.error?.message ?? '');
    return /registration token/i.test(msg);
  }
  return false;
}

export function createFcmClient(sa: ServiceAccount, deps: {
  fetch?: FetchLike; now?: () => number; timeoutMs?: number; log?: (line: string) => void;
} = {}): FcmClient {
  const rawFetch: FetchLike = deps.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = deps.timeoutMs ?? FCM_FETCH_TIMEOUT_MS;
  const doFetch: FetchLike = (url, init) => rawFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.log(line));
  const lastLogged = new Map<string, number>();
  function logFailure(what: string, status: number | string, code: string): void {
    const key = `${what}|${status}|${code}`;
    const t = now();
    if ((lastLogged.get(key) ?? -Infinity) > t - FAILURE_LOG_WINDOW_MS) return;
    lastLogged.set(key, t);
    log(`[King] push ${what} failed: status=${status} code=${code}`);
  }
  let cached: { token: string; expiresAt: number } | null = null;
  let inflight: Promise<string> | null = null;

  async function fetchAccessToken(): Promise<string> {
    const assertion = buildJwtAssertion(sa, Math.floor(now() / 1000));
    const res = await doFetch(sa.tokenUri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${assertion}`,
    });
    const j = (await res.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
    if (!res.ok || typeof j?.access_token !== 'string') {
      logFailure('oauth', res.status, errorCodeOf(j));
      throw new Error(`fcm oauth failed (${res.status})`);
    }
    const ttlSec = typeof j.expires_in === 'number' && j.expires_in > 0 ? j.expires_in : 3600;
    cached = { token: j.access_token, expiresAt: now() + ttlSec * 1000 - EXPIRY_MARGIN_MS };
    return j.access_token;
  }

  async function accessToken(): Promise<string> {
    if (cached && now() < cached.expiresAt) return cached.token;
    // One exchange at a time: a burst of turn notifications shares the same request.
    inflight ??= fetchAccessToken().finally(() => { inflight = null; });
    return inflight;
  }

  async function post(token: string, msg: PushMessage, bearer: string) {
    const payload = {
      message: {
        token,
        notification: { title: msg.title, body: msg.body },
        data: msg.data,
        android: { priority: 'HIGH', ...(msg.tag ? { notification: { tag: msg.tag } } : {}) },
      },
    };
    return doFetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.projectId)}/messages:send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify(payload),
    });
  }

  return {
    async send(token, msg) {
      try {
        let res = await post(token, msg, await accessToken());
        if (res.status === 401) { // a revoked/rotated access token: mint a fresh one once
          cached = null;
          res = await post(token, msg, await accessToken());
        }
        if (res.ok) return 'ok';
        const body = await res.json().catch(() => null);
        const invalid = isInvalidTokenResponse(res.status, body);
        if (!invalid) logFailure('send', res.status, errorCodeOf(body));
        return invalid ? 'invalid' : 'error';
      } catch (e) {
        if (String((e as Error)?.message ?? '').startsWith('fcm oauth failed')) return 'error'; // logged already
        logFailure('send', (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError' ? 'timeout' : 'network', '-');
        return 'error';
      }
    },
  };
}
