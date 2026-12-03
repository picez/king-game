// ---------------------------------------------------------------------------
// Stage 51.2 — bearer-token sessions for the store app (Capacitor).
//
// The website keeps its SameSite=Lax session cookie + Origin check, unchanged.
// The app (served from https://localhost / capacitor://localhost) carries the SAME
// opaque session token as a bearer instead: `Authorization: Bearer <token>` on HTTP,
// or a `bearer.<token>` entry in `Sec-WebSocket-Protocol` on the WS upgrade (browsers
// cannot set headers on a WebSocket). A bearer is not an ambient credential, so a
// cross-site page cannot make the browser attach it — which is why a cookie-less
// bearer request may skip the CSRF Origin check (see server/api.ts).
//
// Everything here is pure (headers in, values out) and never throws.
// ---------------------------------------------------------------------------

import type { IncomingMessage } from 'node:http';
import { createHash } from 'node:crypto';
import { SESSION_COOKIE, parseCookies } from '../src/net/cookies';

/** Origins of the bundled app's WebView (Android, iOS). */
export const APP_ORIGINS: readonly string[] = ['https://localhost', 'capacitor://localhost'];

/** The WS subprotocol the app offers (and the server selects) alongside its credential entries. */
export const WS_APP_PROTOCOL = 'cardmajlis';

const TOKEN_RE = /^[A-Za-z0-9_-]{20,200}$/;
const AUTH_RE = /^Bearer ([A-Za-z0-9_-]{20,200})$/i;
const SEMVER_RE = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

function headerString(v: string | string[] | undefined): string | null {
  if (typeof v === 'string') return v;
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
  return null;
}

/** The offered `Sec-WebSocket-Protocol` entries (trimmed, non-empty). */
function offeredProtocols(req: IncomingMessage): string[] {
  const raw = headerString(req.headers['sec-websocket-protocol']);
  if (!raw) return [];
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

/** The protocol entry value after `prefix`, or null. */
function protocolValue(req: IncomingMessage, prefix: string): string | null {
  for (const p of offeredProtocols(req)) {
    if (p.startsWith(prefix)) return p.slice(prefix.length);
  }
  return null;
}

/** True when `origin` is one of the app's WebView origins. */
export function isAppOrigin(origin: string | null | undefined): boolean {
  return typeof origin === 'string' && APP_ORIGINS.includes(origin);
}

/**
 * The bearer session token of this request: `Authorization: Bearer <token>`, else a
 * `bearer.<token>` WS subprotocol entry. Token = 20–200 chars of `[A-Za-z0-9_-]`;
 * anything else (spaces, padding, wrong scheme) → null.
 */
export function bearerFrom(req: IncomingMessage): string | null {
  const auth = headerString(req.headers.authorization);
  if (auth) {
    const m = AUTH_RE.exec(auth);
    if (m) return m[1];
  }
  const fromProtocol = protocolValue(req, 'bearer.');
  return fromProtocol !== null && TOKEN_RE.test(fromProtocol) ? fromProtocol : null;
}

/**
 * The app's version (`X-App-Version`, else a `appver.<semver>` WS subprotocol entry),
 * or null — null means "not the app" (the website never sends it).
 */
export function appVersionFrom(req: IncomingMessage): string | null {
  const header = headerString(req.headers['x-app-version']);
  if (header && SEMVER_RE.test(header)) return header;
  const fromProtocol = protocolValue(req, 'appver.');
  return fromProtocol !== null && SEMVER_RE.test(fromProtocol) ? fromProtocol : null;
}

/** `ws` handleProtocols: select `cardmajlis` when offered; never echo a credential entry. */
export function pickProtocol(protocols: Set<string>): string | false {
  return protocols.has(WS_APP_PROTOCOL) ? WS_APP_PROTOCOL : false;
}

/** True when the request carries the web session cookie at all (even with an empty value). */
export function hasSessionCookie(req: IncomingMessage): boolean {
  return Object.prototype.hasOwnProperty.call(parseCookies(req.headers.cookie), SESSION_COOKIE);
}

/** The app's deep-link scheme + host for the end of a Google sign-in (Stage 51.3). */
const APP_AUTH_LINK = 'com.cardmajlis.app://auth';

/**
 * Stage 51.3 — the deep link the OAuth flow ends on in app mode:
 * `com.cardmajlis.app://auth?code=<one-time code>` or `…?error=<status>`.
 */
export function appRedirect(kind: 'code' | 'error', value: string): string {
  return `${APP_AUTH_LINK}?${kind}=${encodeURIComponent(value)}`;
}

/** A PKCE S256 challenge: 43 base64url chars (Stage 51.3). */
export const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
/** A PKCE code verifier (RFC 7636 §4.1): 43–128 unreserved chars. */
export const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

/** RFC 7636 S256: base64url(SHA-256(ASCII verifier)), no padding. */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

/** What applyAppLoginGuest needs (injected, so the decision is unit-testable without a DB). */
export interface AppLoginGuestDeps {
  getProfile(userId: string): Promise<{ isGuest: boolean } | null>;
  mergeGuestInto(guestUserId: string, targetUserId: string): Promise<unknown>;
}

/**
 * Stage 51.3 — the ONLY place an app sign-in touches the ticket's guest, called after the
 * verifier-bound code exchange succeeded (so it is the app that minted the ticket). A live
 * guest that differs from the account is MERGED into it (merge revokes the guest's
 * sessions); it is never promoted in place, so a guest bearer can never end up attached to
 * an account. Returns true when a merge was requested.
 */
export async function applyAppLoginGuest(
  deps: AppLoginGuestDeps, input: { accountId: string; guestUserId: string | null },
): Promise<boolean> {
  const { accountId, guestUserId } = input;
  if (!guestUserId || guestUserId === accountId) return false;
  const guest = await deps.getProfile(guestUserId);
  if (!guest || !guest.isGuest) return false;
  await deps.mergeGuestInto(guestUserId, accountId);
  return true;
}
