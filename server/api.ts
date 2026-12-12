// ---------------------------------------------------------------------------
// Minimal HTTP API for profiles, settings, and guest sessions (Stage 4).
//
// Mounted on the SAME http.Server as /health, the static client, and the /ws
// WebSocket upgrade (server/index.ts) — one port, one service. This module owns
// only the /api/* and /auth/* surface; everything else is untouched.
//
// Hard guarantees that keep guest/local/online play working with NO database:
//   • When DATABASE_URL is unset (or the DB is unreachable) every /api/* route
//     returns a clean 503 `db_disabled` — the server, lobby, local mode, and
//     online guest rooms keep working exactly as before.
//   • The repositories (drizzle + pg driver) are imported DYNAMICALLY, only when
//     a DB IS configured, so a no-DB server never loads the driver.
//
// Auth model: opaque session token in an httpOnly cookie, hashed in the DB
// (revocable). CSRF = SameSite=Lax + an Origin check on mutations. No private
// game state is ever exposed here. See ARCHITECTURE_DB_AUTH.md §1.7/§5.
// ---------------------------------------------------------------------------

import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { isBelowMinVersion } from '../src/net/appVersion';
import { isDbEnabled, classifyDbError } from './db/client';
import {
  generateSessionToken, hashSessionToken, sessionTtlSeconds, hashIp,
} from './sessionTokens';
import {
  SESSION_COOKIE, parseCookies, serializeCookie, sessionCookieOptions,
  isMutatingMethod, isOriginAllowed, resolveCookieSecure,
} from '../src/net/cookies';
import { sanitizeGameSettings } from '../src/net/userSettings';
import { publicGameCatalog } from '../src/games/catalog';
import {
  MAX_AVATAR_UPLOAD_BYTES, multipartBoundary, parseSingleFileMultipart,
  avatarImageUrlPath, avatarPublicIdFromPath,
} from '../src/net/avatarImage';
import {
  googleConfig, buildAuthUrl, exchangeCode, decodeIdToken, validateIdClaims, isLinkableIdentity,
} from './googleOAuth';
import {
  makePkce, signState, verifyState, statesMatch, randomToken, type OAuthStatePayload,
} from './oauthState';
import { adminEmails, handleAdminRoutes, handlePlayerFeedbackRoutes, type RouteHelpers } from './admin/routes';
import { handleSolitaireRoutes } from './solitaire';
import { allowAppErrorReport, sanitizeAppErrorReport, APP_ERROR_BODY_MAX } from './appErrorReports';
import {
  bearerFrom, appVersionFrom, hasSessionCookie, isAppOrigin, appRedirect,
  pkceChallenge, CHALLENGE_RE, VERIFIER_RE, applyAppLoginGuest,
} from './appAuth';

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',').map((s) => s.trim()).filter(Boolean);

const KING = 'king';
const MAX_BODY_BYTES = 16 * 1024;
/** Short-lived signed cookie holding the OAuth state/PKCE/guest during login. */
const OAUTH_STATE_COOKIE = 'king_oauth';
const OAUTH_STATE_MAX_AGE = 600; // seconds (matches oauthState STATE_TTL_SEC)

// ── tiny response helpers ───────────────────────────────────────────────────

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

/**
 * Credentialed CORS: cookies require a specific Allow-Origin (never `*`). We
 * echo the request Origin only when it is allowed (production allowlist) or,
 * in LAN/dev (no allowlist), when it matches the request Host — so the Vite dev
 * client (localhost:5173 → server :3001) can call the API without opening the
 * API to arbitrary sites. Returns the header bag (empty if not echoed).
 * Exported for server/index.ts's early 429/500 answers (Stage 51.9).
 */
export function corsHeaders(req: IncomingMessage): Record<string, string> {
  const origin = req.headers.origin;
  if (!origin) return {};
  const host = req.headers.host;
  if (isOriginAllowed(origin, host, ALLOWED_ORIGINS)) {
    return {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      vary: 'Origin',
    };
  }
  // Stage 51.2: the store app's WebView origin. The app authenticates by bearer and
  // fetches with credentials omitted, so it gets NON-credentialed CORS only.
  if (isAppOrigin(origin)) return { 'access-control-allow-origin': origin, vary: 'Origin' };
  return {};
}

/** Reads + JSON-parses the request body (capped). Returns {} for empty/invalid. */
async function readJsonBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    let aborted = false;
    req.on('data', (c: Buffer) => {
      if (aborted) return;
      size += c.length;
      if (size > maxBytes) { aborted = true; resolve({}); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (aborted) return;
      if (chunks.length === 0) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {});
      } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

/**
 * Reads the raw request body up to `maxBytes` (for the multipart avatar upload —
 * the 16 KB JSON cap does NOT apply here). Aborts early past the cap, returning
 * null; returns the concatenated Buffer otherwise.
 */
type BodyRead = { ok: true; body: Buffer } | { ok: false; reason: 'too_large' | 'timeout' };

/** Body-read watchdog: a stalled/slowloris upload (headers + partial body, then silence)
 *  never reaches `end` and never exceeds the cap, so WITHOUT this the request would hang.
 *  Kept BELOW the client's 30 s so the client gets our 408, not its own AbortController
 *  timeout. Env-overridable (AVATAR_BODY_TIMEOUT_MS), default 12 s. */
function bodyTimeoutMs(): number {
  const v = Number(process.env.AVATAR_BODY_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? v : 12_000;
}
/** DB-write watchdog for the avatar upsert. Env AVATAR_DB_TIMEOUT_MS, default 8 s. */
function dbWriteTimeoutMs(): number {
  const v = Number(process.env.AVATAR_DB_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? v : 8_000;
}
/** Resolve to the promise's value, or the sentinel `'__timeout__'` after `ms` — used to
 *  bound a phase (DB write) that has no timeout of its own. Never leaves a pending await. */
const PHASE_TIMEOUT = '__timeout__' as const;
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | typeof PHASE_TIMEOUT> {
  return Promise.race([p, new Promise<typeof PHASE_TIMEOUT>((r) => setTimeout(() => r(PHASE_TIMEOUT), ms))]);
}
/** Safe phase-timing log for avatar upload — ONLY the phase name + a numeric/enum extra
 *  (never a filename, bytes, email, token, session id, or the full userId). */
function logAvatarPhase(phase: string, extra?: string | number): void {
  console.log(`[King] avatar ${phase}${extra != null ? ` ${extra}` : ''}`);
}

async function readRawBody(req: IncomingMessage, maxBytes: number): Promise<BodyRead> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    let settled = false;
    const done = (v: BodyRead) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    // Stop reading and let the handler answer 408 — do NOT req.destroy() here (destroying
    // the socket would prevent the 408 from reaching the client, causing its own timeout).
    const timer = setTimeout(() => done({ ok: false, reason: 'timeout' }), bodyTimeoutMs());
    req.on('data', (c: Buffer) => {
      if (settled) return;
      size += c.length;
      if (size > maxBytes) { done({ ok: false, reason: 'too_large' }); return; }
      chunks.push(c);
    });
    req.on('end', () => done({ ok: true, body: Buffer.concat(chunks) }));
    req.on('error', () => done({ ok: false, reason: 'timeout' }));
  });
}

/** Sends binary (an image) with explicit safe headers. */
function sendBinary(res: ServerResponse, status: number, body: Buffer, contentType: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, {
    'content-type': contentType,
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

// ── session helpers ─────────────────────────────────────────────────────────

function cookieSecure(): boolean {
  return resolveCookieSecure({ COOKIE_SECURE: process.env.COOKIE_SECURE, NODE_ENV: process.env.NODE_ENV });
}

function setSessionCookie(res: ServerResponse, token: string): void {
  const ttl = sessionTtlSeconds();
  res.setHeader('set-cookie', serializeCookie(
    SESSION_COOKIE, token, sessionCookieOptions({ secure: cookieSecure(), maxAgeSec: ttl }),
  ));
}

function clearSessionCookie(res: ServerResponse): void {
  res.setHeader('set-cookie', serializeCookie(
    SESSION_COOKIE, '', sessionCookieOptions({ secure: cookieSecure(), maxAgeSec: 0 }),
  ));
}

/**
 * Resolves the current user id from the session cookie, or null. Cookie first: a
 * request carrying the session cookie is judged by the cookie alone. Only a request
 * with NO session cookie may authenticate by a bearer token (the store app, Stage
 * 51.2) — same session table, so an expired/revoked/unknown bearer is simply null.
 */
async function resolveUserId(req: IncomingMessage): Promise<string | null> {
  const token = hasSessionCookie(req)
    ? parseCookies(req.headers.cookie)[SESSION_COOKIE]
    : bearerFrom(req);
  if (!token) return null;
  const { findValidSession } = await import('./db/sessions');
  const session = await findValidSession(hashSessionToken(token), new Date());
  return session?.userId ?? null;
}

/**
 * Sliding renewal (Stage 52.3), called from GET /api/me only: a live session with under
 * half its TTL left gets expires_at = now + ttl. Same token; a cookie session also
 * re-sends the cookie (same flags) with the fresh Max-Age. Never throws.
 */
async function renewSessionQuietly(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const cookie = hasSessionCookie(req);
    const token = cookie ? parseCookies(req.headers.cookie)[SESSION_COOKIE] : bearerFrom(req);
    if (!token) return;
    const { renewSessionIfDue } = await import('./db/sessions');
    if (await renewSessionIfDue(hashSessionToken(token), new Date(), sessionTtlSeconds()) && cookie) {
      setSessionCookie(res, token);
    }
  } catch (err) {
    logDbBrief('session renewal', err);
  }
}

/**
 * DB-gated, never-throwing session resolver for the WebSocket layer (Stage 5).
 * The server reads the session cookie that rides the WS upgrade to NAME the
 * player for stats — it never trusts a client-sent userId. Returns null when no
 * DB is configured, the session is missing/invalid, or a DB hiccup occurs, so a
 * no-DB/cross-origin/guest connection simply has no attributed identity.
 */
export async function resolveSessionUserId(req: IncomingMessage): Promise<string | null> {
  if (!isDbEnabled()) return null;
  try {
    return await resolveUserId(req);
  } catch {
    return null;
  }
}

/**
 * DB-gated, never-throwing resolver of a user's SAME-ORIGIN uploaded-avatar URL
 * (Stage 17.3), for the WS layer to stamp onto a seated member. Returns null when no
 * DB / no uploaded avatar / any hiccup — so the seat simply shows the emoji. The URL
 * is built by the server's own helper from the stored (id, version); no client value
 * is ever involved.
 */
export async function resolveAvatarImageUrl(userId: string | null): Promise<string | null> {
  if (!userId || !isDbEnabled()) return null;
  try {
    const { getAvatarForUser } = await import('./db/userAvatars');
    const ref = await getAvatarForUser(userId);
    return ref ? avatarImageUrlPath(ref.id, ref.version) : null;
  } catch {
    return null;
  }
}

// ── route handlers ──────────────────────────────────────────────────────────

/** Debug-safe DB error log: first line only, truncated — NEVER the driver's `params:`
 *  line (which can echo input values), the SQL, or the connection string. */
function logDbBrief(where: string, err: unknown): void {
  const brief = String((err as Error)?.message ?? err).split('\n')[0].slice(0, 200);
  console.error(`[King] DB error on ${where} → ${brief}`);
}

/**
 * Admin panel (Stage 44.0): records today's activity (DAU/WAU/MAU) and tells the menu
 * whether to show the /admin link. Never throws — every /api/admin route re-checks.
 */
async function adminFlagFor(userId: string, isGuest: boolean): Promise<boolean> {
  try {
    const adminStore = await import('./admin/store');
    void adminStore.touchActivity(userId).catch(() => { /* metrics only */ });
    return !isGuest && !!(await adminStore.isAdminUser(userId, adminEmails()));
  } catch { return false; }
}

/**
 * GET /api/me — "who am I?". Resilient by design: a TRANSIENT DB error (e.g. a Render
 * free-tier Postgres cold-start or a dropped pooled connection) must NOT hard-fail
 * identity. The safe answer is always "a guest", so on any DB error we degrade to
 * `200 { authenticated:false }` rather than a 503 that would trap the whole Profile in
 * an "unreachable" state. The client then shows Sign in and a later probe recovers the
 * real identity once the DB is back. The error is logged debug-safely and `/health`
 * (+ `/health/diagnostics`) still report `db:error` for ops visibility.
 */
async function handleMe(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const userId = await resolveUserId(req);
    if (!userId) return json(res, 200, { authenticated: false, user: null }, corsHeaders(req));
    await renewSessionQuietly(req, res);
    const { getProfile } = await import('./db/users');
    const profile = await getProfile(userId);
    if (!profile) return json(res, 200, { authenticated: false, user: null }, corsHeaders(req));
    // Linked provider (Google) + login-only basics, if any. Never expose the
    // provider_account_id, tokens, or session id.
    const { getAccountForUser } = await import('./db/authAccounts');
    const account = await getAccountForUser(userId);
    // Uploaded custom avatar (Stage 17.1), if any — a SAME-ORIGIN, versioned URL.
    // Distinct from `avatarUrl` (the OAuth provider picture) — never conflated.
    const { getAvatarForUser } = await import('./db/userAvatars');
    const uploaded = await getAvatarForUser(userId);
    const admin = await adminFlagFor(userId, profile.isGuest);
    json(res, 200, {
      authenticated: true,
      user: { ...publicUser(profile), avatar: profile.settings.avatar },
      provider: account?.provider ?? null,
      email: account?.email ?? null,
      avatarUrl: account?.picture ?? null,
      avatarImageUrl: uploaded ? avatarImageUrlPath(uploaded.id, uploaded.version) : null,
      settings: profile.settings,
      admin,
    }, corsHeaders(req));
  } catch (err) {
    logDbBrief('GET /api/me', err);
    // A SCHEMA drift (missing migration) must NOT be masked as a guest: OAuth would
    // succeed but the profile still couldn't be read. Surface a safe `migration_required`
    // so the UI tells the operator to run migrations. A TRANSIENT DB error still degrades
    // to a guest (Stage 24.3), so a Postgres blip never traps the UI.
    if (classifyDbError(err) === 'migration_required') {
      return json(res, 503, { error: 'migration_required', message: 'The server database needs a schema update (run migrations).' }, corsHeaders(req));
    }
    json(res, 200, { authenticated: false, user: null }, corsHeaders(req));
  }
}

// ── avatar upload / delete / serve (Stage 17.1; hidden backend, no UI wiring) ──

/** Maps a processing failure reason to a SAFE HTTP status + error code (no SQL/secrets).
 *  A body-read timeout → 408 upload_timeout (server didn't receive it in time → "smaller
 *  image"); ffmpeg/DB unavailable-or-timeout → 503 processing_unavailable. */
const AVATAR_ERR: Record<string, { status: number; code: string }> = {
  unsupported_type: { status: 415, code: 'unsupported_type' },
  invalid_image:    { status: 400, code: 'invalid_image' },
  too_large:        { status: 413, code: 'too_large' },
  unavailable:      { status: 503, code: 'processing_unavailable' },
  timeout:          { status: 503, code: 'processing_unavailable' }, // ffmpeg processing timed out
};
/** The diagnostic phase name to log for each processing-failure reason. */
const AVATAR_FAIL_PHASE: Record<string, string> = {
  unsupported_type: 'magic_check_fail', invalid_image: 'magic_check_fail',
  timeout: 'ffmpeg_timeout', unavailable: 'ffmpeg_unavailable', too_large: 'output_too_large',
};

async function handlePostAvatar(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  // Safe phase-timing trace so a production hang can be pinpointed WITHOUT logging any
  // filename, image bytes, email, token, session id, or the full userId. Every phase is
  // bounded (body read < ffmpeg < DB) and every exit path returns a safe JSON status, so
  // the request can never pend past the client's 30 s timeout.
  const t0 = Date.now();
  logAvatarPhase('upload_start');
  const { allowAvatarUpload } = await import('./avatarRateLimit');
  if (!allowAvatarUpload(userId)) {
    logAvatarPhase('rate_limited');
    return json(res, 429, { error: 'rate_limited', message: 'Too many uploads. Try again later.' }, corsHeaders(req));
  }
  // Guests may not upload (local-only avatar remains theirs). Signed-in only.
  const { getProfile } = await import('./db/users');
  const profile = await getProfile(userId);
  if (!profile || profile.isGuest) {
    return json(res, 403, { error: 'guest_forbidden', message: 'Sign in to sync a custom avatar.' }, corsHeaders(req));
  }
  logAvatarPhase('auth_ok');
  // Reject an obviously-oversized upload before reading a single byte of the body.
  const declaredLen = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLen)) logAvatarPhase('content_length', declaredLen);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_AVATAR_UPLOAD_BYTES + 4096) {
    return json(res, 413, { error: 'too_large', message: 'Image exceeds the 2 MB limit.' }, corsHeaders(req));
  }
  const boundary = multipartBoundary(req.headers['content-type']);
  if (!boundary) {
    logAvatarPhase('not_multipart');
    return json(res, 415, { error: 'unsupported_type', message: 'Send multipart/form-data with a single image file.' }, corsHeaders(req));
  }
  logAvatarPhase('body_read_start');
  const bodyRead = await readRawBody(req, MAX_AVATAR_UPLOAD_BYTES + 4096); // + small multipart overhead
  if (!bodyRead.ok) {
    if (bodyRead.reason === 'timeout') {
      logAvatarPhase('body_read_timeout');
      return json(res, 408, { error: 'upload_timeout', message: 'Server took too long to receive the image. Try a smaller image.' }, corsHeaders(req));
    }
    logAvatarPhase('body_too_large');
    return json(res, 413, { error: 'too_large', message: 'Image exceeds the 2 MB limit.' }, corsHeaders(req));
  }
  logAvatarPhase('body_read_ok', bodyRead.body.length);
  const file = parseSingleFileMultipart(bodyRead.body, boundary);
  if (!file || file.bytes.length === 0) {
    logAvatarPhase('no_file');
    return json(res, 400, { error: 'no_file', message: 'No image file found in the request.' }, corsHeaders(req));
  }
  if (file.bytes.length > MAX_AVATAR_UPLOAD_BYTES) {
    logAvatarPhase('file_too_large', file.bytes.length);
    return json(res, 413, { error: 'too_large', message: 'Image exceeds the 2 MB limit.' }, corsHeaders(req));
  }
  logAvatarPhase('ffmpeg_start', file.bytes.length);
  const { processAvatarToWebp } = await import('./avatarProcess');
  const processed = await processAvatarToWebp(Buffer.from(file.bytes));
  if (!processed.ok) {
    logAvatarPhase(AVATAR_FAIL_PHASE[processed.reason] ?? `fail_${processed.reason}`);
    const m = AVATAR_ERR[processed.reason] ?? { status: 500, code: 'upload_failed' };
    return json(res, m.status, { error: m.code }, corsHeaders(req));
  }
  logAvatarPhase('ffmpeg_ok', processed.byteSize);
  // Bound the DB write too — a slow/hung Postgres write must not outlast the client.
  const { upsertAvatar } = await import('./db/userAvatars');
  logAvatarPhase('db_write_start');
  try {
    const ref = await withTimeout(upsertAvatar(userId, {
      mimeType: processed.mimeType, bytes: processed.bytes, byteSize: processed.byteSize,
      width: processed.width, height: processed.height,
    }), dbWriteTimeoutMs());
    if (ref === PHASE_TIMEOUT) {
      logAvatarPhase('db_write_timeout');
      return json(res, 503, { error: 'processing_unavailable', message: 'Avatar storage timed out. Please try again.' }, corsHeaders(req));
    }
    logAvatarPhase('db_write_ok');
    json(res, 200, { avatarImageUrl: avatarImageUrlPath(ref.id, ref.version) }, corsHeaders(req));
    logAvatarPhase('response_sent', Date.now() - t0);
  } catch (err) {
    logAvatarPhase('db_write_error');
    logDbBrief('POST /api/me/avatar', err);
    json(res, 503, { error: 'processing_unavailable', message: 'Avatar storage is temporarily unavailable.' }, corsHeaders(req));
  }
}

async function handleDeleteAvatar(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { deleteAvatar } = await import('./db/userAvatars');
  await deleteAvatar(userId);
  json(res, 200, { avatarImageUrl: null }, corsHeaders(req));
}

/**
 * Public GET /api/avatar/<id>.webp — serves the processed bytes with safe, immutable
 * (version-stamped URL) caching. No session, no cookies echoed. A missing id / row →
 * a plain 404 so clients fall back to the emoji. Never JSON here.
 */
async function handleServeAvatar(req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  if (!isDbEnabled()) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); return; }
  const { getAvatarByPublicId } = await import('./db/userAvatars');
  const stored = await getAvatarByPublicId(id);
  if (!stored) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); return; }
  // Defense-in-depth: serve a KNOWN-SAFE image content type (never echo an arbitrary
  // stored value), paired with nosniff so a bad type can't be interpreted as anything
  // executable. The server only ever writes webp today; jpeg is the reserved fallback.
  const contentType = stored.mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  sendBinary(res, 200, stored.bytes, contentType, {
    'cache-control': 'public, max-age=31536000, immutable',
    'content-disposition': 'inline',
  });
}

/** Whitelist the user fields exposed to the client (no email/status/timestamps). */
function publicUser(p: { id: string; displayName: string | null; isGuest: boolean }): { id: string; displayName: string | null; isGuest: boolean } {
  return { id: p.id, displayName: p.displayName, isGuest: p.isGuest };
}

async function handleGuestSession(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req);
  // The guest device handle is a public lookup key from the client's
  // localStorage — NOT a credential. Generate one if the client has none yet.
  const guestKey = typeof body.guestKey === 'string' && body.guestKey.trim()
    ? body.guestKey.trim().slice(0, 64)
    : randomUUID();
  const { getOrCreateGuest, getProfile } = await import('./db/users');
  const user = await getOrCreateGuest(guestKey);
  // A banned device handle gets no new session (Stage 44.0).
  // Fail OPEN on a DB hiccup / a database not yet migrated to 0015: sign-in must never break.
  const { isBanned } = await import('./admin/store');
  if (await isBanned(user.id).catch(() => false)) return json(res, 403, { error: 'banned' }, corsHeaders(req));

  const token = generateSessionToken();
  const { createSession } = await import('./db/sessions');
  const ttl = sessionTtlSeconds();
  await createSession({
    userId: user.id,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + ttl * 1000),
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 256) : null,
    ipHash: hashIp(clientIp(req)),
  });
  // Stage 51.2: the store app (X-App-Version) gets the token in the body and NO cookie;
  // the website keeps the httpOnly cookie and never sees the token.
  const appMode = appVersionFrom(req) !== null;
  if (!appMode) setSessionCookie(res, token);
  const profile = await getProfile(user.id);
  json(res, 200, {
    authenticated: true,
    guestKey,
    user: publicUser(user),
    settings: profile?.settings ?? null,
    ...(appMode ? { token } : {}),
  }, corsHeaders(req));
}

async function handleLogout(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Stage 51.2: the app logs out the session named by its bearer; no cookie involved.
  const appMode = appVersionFrom(req) !== null;
  const token = appMode ? bearerFrom(req) : parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) {
    const { revokeSession } = await import('./db/sessions');
    await revokeSession(hashSessionToken(token), new Date());
    // Stage 52.7: this device's push tokens (registered under this bearer session) go too,
    // so a signed-out phone never gets the account's notifications.
    if (appMode) {
      try {
        const { deletePushTokensForSession } = await import('./db/pushTokens');
        await deletePushTokensForSession(hashSessionToken(token));
      } catch (err) {
        logDbBrief('logout push cleanup', err); // never fail a logout over this
      }
    }
  }
  if (!appMode) clearSessionCookie(res);
  json(res, 200, { ok: true }, corsHeaders(req));
}

/**
 * POST / DELETE /api/app/push-token { token } (Stage 52.7) — the store app stores or removes
 * this device's FCM token. App requests only (X-App-Version + bearer); the token is tied to
 * the bearer session so logout drops it. DELETE only removes the caller's own token.
 */
async function handlePushToken(req: IncomingMessage, res: ServerResponse, userId: string, method: 'POST' | 'DELETE'): Promise<void> {
  const { isValidPushToken, upsertPushToken, deletePushToken } = await import('./db/pushTokens');
  const body = await readJsonBody(req, 4 * 1024);
  if (!isValidPushToken(body.token)) return json(res, 400, { error: 'invalid_token' }, corsHeaders(req));
  if (method === 'DELETE') {
    await deletePushToken(body.token, userId);
    return json(res, 200, { ok: true }, corsHeaders(req));
  }
  const bearer = bearerFrom(req);
  await upsertPushToken(body.token, userId, bearer ? hashSessionToken(bearer) : null);
  json(res, 200, { ok: true }, corsHeaders(req));
}

/**
 * DELETE /api/me (Stage 50) — the player deletes their OWN account (store requirement).
 * Body `{ confirm: 'DELETE' }`. Refused (409 `in_game`) while they are seated in a live
 * online room (lobby or game). On success the session cookie is cleared and their live sockets closed.
 */
async function handleDeleteMe(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { isConfirmed, blockingRoomFor, deleteOwnAccount } = await import('./accountDeletion');
  const { adminRuntime } = await import('./admin/runtime');
  const body = await readJsonBody(req);
  if (!isConfirmed(body)) return json(res, 400, { error: 'confirm_required' }, corsHeaders(req));
  const rt = adminRuntime();
  const room = blockingRoomFor(rt.liveRooms(), userId);
  if (room) return json(res, 409, { error: 'in_game', room }, corsHeaders(req));
  const deleted = await deleteOwnAccount(userId);
  rt.kickUser(userId);
  clearSessionCookie(res);
  if (deleted) console.log('[King] a player deleted their account');
  json(res, 200, { ok: true }, corsHeaders(req));
}

async function handleGetSettings(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getProfile } = await import('./db/users');
  const profile = await getProfile(userId);
  if (!profile) return json(res, 404, { error: 'not_found' }, corsHeaders(req));
  json(res, 200, { settings: profile.settings }, corsHeaders(req));
}

async function handlePatchSettings(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const body = await readJsonBody(req);
  const { upsertGlobalSettings } = await import('./db/users');
  // upsertGlobalSettings validates/sanitises every field (bad lang/avatar dropped).
  const patch: Record<string, unknown> = {};
  if ('lang' in body) patch.lang = body.lang;
  if ('avatar' in body) patch.avatar = body.avatar;
  if ('cardStyle' in body) patch.cardStyle = body.cardStyle;
  if ('animationPreference' in body) patch.animationPreference = body.animationPreference;
  if ('favoriteGame' in body) patch.favoriteGame = body.favoriteGame;
  if ('cardFaceTheme' in body) patch.cardFaceTheme = body.cardFaceTheme;
  const settings = await upsertGlobalSettings(userId, patch);
  json(res, 200, { settings }, corsHeaders(req));
}

async function handlePatchProfile(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const body = await readJsonBody(req);
  const { updateDisplayName, getProfile } = await import('./db/users');
  const displayName = await updateDisplayName(userId, body.displayName);
  const profile = await getProfile(userId);
  json(res, 200, { user: profile ? publicUser(profile) : { id: userId, displayName, isGuest: true } }, corsHeaders(req));
}

async function handleGetGameSettings(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getGameSettings } = await import('./db/users');
  json(res, 200, { gameType: KING, settings: await getGameSettings(userId, KING) }, corsHeaders(req));
}

async function handlePatchGameSettings(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const body = await readJsonBody(req);
  // Validate up front so an invalid timer is rejected with a clear 400 rather
  // than silently coerced — the repository also sanitises defensively.
  const clean = sanitizeGameSettings(KING, body);
  const { upsertGameSettings } = await import('./db/users');
  const settings = await upsertGameSettings(userId, KING, clean);
  json(res, 200, { gameType: KING, settings }, corsHeaders(req));
}

async function handleGetKingStats(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getUserStats } = await import('./db/stats');
  json(res, 200, { gameType: KING, stats: await getUserStats(userId, KING) }, corsHeaders(req));
}

async function handleGetDurakStats(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getDurakStats } = await import('./db/durakStats');
  json(res, 200, { gameType: 'durak', stats: await getDurakStats(userId) }, corsHeaders(req));
}

async function handleGetDebercStats(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getDebercStats } = await import('./db/debercStats');
  json(res, 200, { gameType: 'deberc', stats: await getDebercStats(userId) }, corsHeaders(req));
}

/** Tarneeb variant from `?variant=solo` (default pairs) — for solo stats/leaderboard. */
function tarneebVariantParam(req: IncomingMessage): 'pairs' | 'solo' {
  const q = (req.url ?? '').split('?')[1] ?? '';
  return /(^|&)variant=solo(&|$)/.test(q) ? 'solo' : 'pairs';
}

async function handleGetTarneebStats(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getTarneebStats } = await import('./db/tarneebStats');
  const variant = tarneebVariantParam(req);
  json(res, 200, { gameType: 'tarneeb', variant, stats: await getTarneebStats(userId, variant) }, corsHeaders(req));
}

async function handleGetPreferansStats(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getPreferansStats } = await import('./db/preferansStats');
  json(res, 200, { gameType: 'preferans', stats: await getPreferansStats(userId) }, corsHeaders(req));
}

async function handleGetFiftyOneStats(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getFiftyOneStats } = await import('./db/fiftyOneStats');
  json(res, 200, { gameType: 'fifty-one', stats: await getFiftyOneStats(userId) }, corsHeaders(req));
}

async function handleGetHeartsStats(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getHeartsStats } = await import('./db/heartsStats');
  json(res, 200, { gameType: 'hearts', stats: await getHeartsStats(userId) }, corsHeaders(req));
}

async function handleGetPokerStats(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getPokerStats } = await import('./db/pokerStats');
  json(res, 200, { gameType: 'poker', stats: await getPokerStats(userId) }, corsHeaders(req));
}

/**
 * GET /api/me/poker-wallet — the caller's chip balance + daily-claim eligibility.
 * Non-guest session required (bankroll is tied to a durable account). Uses the
 * SERVER clock for the UTC-date eligibility, so a client clock cannot spoof it.
 */
async function handleGetPokerWallet(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getWalletView } = await import('./db/pokerWallet');
  json(res, 200, { wallet: await getWalletView(userId, new Date()) }, corsHeaders(req));
}

/**
 * POST /api/me/poker-wallet/daily-claim — grant 1,000,000 chips, at most once per
 * UTC day. Atomic + idempotent server-side (a concurrent double-POST yields exactly
 * one grant; a repeat the same day returns the balance + next eligibility, granted:false).
 */
async function handlePostPokerDailyClaim(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { dailyClaim } = await import('./db/pokerWallet');
  json(res, 200, { wallet: await dailyClaim(userId, new Date()) }, corsHeaders(req));
}

/**
 * GET /api/me/online-tracker — the caller's OWN online participation matrix
 * (Stage 38.0.6): overall + per tracked game, each split into `human_only` and
 * `with_bots`.
 *
 * The account comes from the SERVER session only — there is no query/body parameter to
 * read, so one account can never ask for another's numbers. The response carries nothing
 * but counters: no user id, no match id, no room code, no opponent identity and no raw
 * database row. Local play is absent by construction (it never creates a match record)
 * and Poker is excluded at this stage (0014 does not record it).
 */
async function handleGetOnlineTracker(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getOnlineParticipationCounters } = await import('./db/onlineMatches');
  const { buildOnlineTracker } = await import('../src/net/onlineTracker');
  json(res, 200, { tracker: buildOnlineTracker(await getOnlineParticipationCounters(userId)) }, corsHeaders(req));
}

/**
 * Public per-game leaderboard (no session required — only public, score-level
 * fields). If a session cookie is present we resolve it ONLY to mark the
 * caller's own row (`self`) for highlighting; the user id itself is never
 * returned. A session-resolution hiccup never fails the public read.
 */
async function handleGetKingLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getLeaderboard } = await import('./db/stats');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  json(res, 200, { gameType: KING, leaderboard: await getLeaderboard(KING, 20, selfUserId) }, corsHeaders(req));
}

/** Stage 55: the monthly season table (public; a session only marks the caller's row). */
async function handleGetSeason(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getSeasonBoard } = await import('./db/seasons');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  json(res, 200, await getSeasonBoard(selfUserId), corsHeaders(req));
}

async function handleGetDurakLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getDurakLeaderboard } = await import('./db/durakStats');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  json(res, 200, { gameType: 'durak', leaderboard: await getDurakLeaderboard(20, selfUserId) }, corsHeaders(req));
}

async function handleGetDebercLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getDebercLeaderboard } = await import('./db/debercStats');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  json(res, 200, { gameType: 'deberc', leaderboard: await getDebercLeaderboard(20, selfUserId) }, corsHeaders(req));
}

async function handleGetTarneebLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getTarneebLeaderboard } = await import('./db/tarneebStats');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  const variant = tarneebVariantParam(req);
  json(res, 200, { gameType: 'tarneeb', variant, leaderboard: await getTarneebLeaderboard(20, selfUserId, variant) }, corsHeaders(req));
}

async function handleGetPreferansLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getPreferansLeaderboard } = await import('./db/preferansStats');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  json(res, 200, { gameType: 'preferans', leaderboard: await getPreferansLeaderboard(20, selfUserId) }, corsHeaders(req));
}

async function handleGetFiftyOneLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getFiftyOneLeaderboard } = await import('./db/fiftyOneStats');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  json(res, 200, { gameType: 'fifty-one', leaderboard: await getFiftyOneLeaderboard(20, selfUserId) }, corsHeaders(req));
}

async function handleGetHeartsLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getHeartsLeaderboard } = await import('./db/heartsStats');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  json(res, 200, { gameType: 'hearts', leaderboard: await getHeartsLeaderboard(20, selfUserId) }, corsHeaders(req));
}

async function handleGetPokerLeaderboard(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { getPokerLeaderboard } = await import('./db/pokerStats');
  let selfUserId: string | null = null;
  try { selfUserId = await resolveUserId(req); } catch { selfUserId = null; }
  json(res, 200, { gameType: 'poker', leaderboard: await getPokerLeaderboard(20, selfUserId) }, corsHeaders(req));
}

// ── store app sign-in (Stage 51.3) ──────────────────────────────────────────
// Google sign-in for the Capacitor app runs in the SYSTEM browser, which cannot hand
// the app a cookie. The hand-over is two single-use secrets (server/db/appLogin.ts):
//   1. POST /api/app/login-ticket { codeChallenge } → { ticket } (120 s; carries the
//      app's guest + its PKCE-style S256 challenge);
//   2. GET /auth/google/start?app=1&ticket=… → Google → callback → 302
//      com.cardmajlis.app://auth?code=… (60 s);
//   3. POST /api/app/session { code, verifier } → { token } (a normal session, used as a
//      bearer). The code only works with the verifier behind the ticket's challenge, so a
//      deep link intercepted by another app (custom schemes are not exclusive) is useless.

/**
 * POST /api/app/login-ticket — mints the ticket the app opens the browser with. Only a
 * cookie-less bearer can name the guest to merge, and only if that user IS a guest; a
 * signed-in account (or no bearer) yields a ticket with no guest. `codeChallenge` (43-char
 * base64url S256 of the app's secret verifier) is required → else 400 invalid_challenge.
 */
async function handleAppLoginTicket(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req);
  const codeChallenge = typeof body.codeChallenge === 'string' ? body.codeChallenge : '';
  if (!CHALLENGE_RE.test(codeChallenge)) return json(res, 400, { error: 'invalid_challenge' }, corsHeaders(req));
  let guestUserId: string | null = null;
  if (!hasSessionCookie(req) && bearerFrom(req) !== null) {
    const sessionUserId = await resolveUserId(req);
    if (sessionUserId) {
      const { getProfile } = await import('./db/users');
      const profile = await getProfile(sessionUserId);
      if (profile?.isGuest) guestUserId = sessionUserId;
    }
  }
  const { issueLoginCode } = await import('./db/appLogin');
  const ticket = await issueLoginCode('ticket', guestUserId, 120, codeChallenge);
  json(res, 200, { ticket }, corsHeaders(req));
}

/**
 * POST /api/app/session { code, verifier } — exchanges the one-time code from the deep link
 * for a session token, returned in the body (the app sends it as a bearer; no cookie is set).
 * The code is consumed only when pkceChallenge(verifier) equals the challenge bound to it (in
 * the same atomic UPDATE), so a wrong verifier burns nothing. Unknown / used / expired /
 * wrong verifier → the same 400 invalid_code; a ban landed since the callback → 403.
 */
async function handleAppSession(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req);
  const code = typeof body.code === 'string' ? body.code : '';
  const verifier = typeof body.verifier === 'string' ? body.verifier : '';
  if (!code || !VERIFIER_RE.test(verifier)) return json(res, 400, { error: 'invalid_code' }, corsHeaders(req));
  const { consumeLoginCode } = await import('./db/appLogin');
  const consumed = await consumeLoginCode('code', code, new Date(), pkceChallenge(verifier));
  if (!consumed || !consumed.userId) return json(res, 400, { error: 'invalid_code' }, corsHeaders(req));
  const userId = consumed.userId;
  const { isBanned } = await import('./admin/store');
  if (await isBanned(userId).catch(() => false)) return json(res, 403, { error: 'banned' }, corsHeaders(req));

  // Only now — the verifier proved this is the app that minted the ticket — fold its guest
  // into the account. A failed merge costs the guest's progress, never the sign-in.
  if (consumed.guestUserId) {
    try {
      const { getProfile } = await import('./db/users');
      const { mergeGuestInto } = await import('./db/merge');
      await applyAppLoginGuest({ getProfile, mergeGuestInto }, { accountId: userId, guestUserId: consumed.guestUserId });
    } catch (e) {
      console.error('[King] app sign-in guest merge failed:', String((e as Error)?.message ?? e).split('\n')[0].slice(0, 200));
    }
  }

  const token = generateSessionToken();
  const { createSession } = await import('./db/sessions');
  await createSession({
    userId, tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + sessionTtlSeconds() * 1000),
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 256) : null,
    ipHash: hashIp(clientIp(req)),
  });
  json(res, 200, { token }, corsHeaders(req));
}

// ── Google OAuth (Stage 6) ──────────────────────────────────────────────────

function nowSec(): number { return Math.floor(Date.now() / 1000); }
function statePepper(): string { return process.env.SESSION_SECRET ?? ''; }

/** App origin used for post-login redirects (env override, else the request). */
function appBaseFrom(req: IncomingMessage): string {
  const env = process.env.APP_ORIGIN?.trim();
  if (env) return env.replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim()
    || ((req.socket as { encrypted?: boolean })?.encrypted ? 'https' : 'http');
  const host = req.headers.host ?? 'localhost';
  return `${proto}://${host}`;
}

function setStateCookie(res: ServerResponse, value: string): void {
  res.setHeader('set-cookie', serializeCookie(OAUTH_STATE_COOKIE, value, {
    httpOnly: true, secure: cookieSecure(), sameSite: 'Lax', path: '/', maxAgeSec: OAUTH_STATE_MAX_AGE,
  }));
}

/** The expired state cookie (sent on every callback outcome). */
function clearStateCookie(): string {
  return serializeCookie(OAUTH_STATE_COOKIE, '', { httpOnly: true, secure: cookieSecure(), sameSite: 'Lax', path: '/', maxAgeSec: 0 });
}

/** The verified OAuth state of this request (signed cookie), or null. Never throws. */
function oauthStateFrom(req: IncomingMessage): OAuthStatePayload | null {
  return verifyState(parseCookies(req.headers.cookie)[OAUTH_STATE_COOKIE], statePepper(), nowSec());
}

/** Stage 51.3: 302 to the app's deep link (`appRedirect`). Never cached. */
function redirectApp(res: ServerResponse, location: string, cookies: string[] = []): void {
  const headers: Record<string, string | string[]> = { location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(302, headers);
  res.end();
}

/** Redirects to the app root with a `?login=success|error|banned` flag. */
function redirectLogin(req: IncomingMessage, res: ServerResponse, status: 'success' | 'error' | 'banned', cookies: string[] = []): void {
  const headers: Record<string, string | string[]> = { location: `${appBaseFrom(req)}/?login=${status}` };
  if (cookies.length) headers['set-cookie'] = cookies;
  res.writeHead(302, headers);
  res.end();
}

/**
 * GET /auth/google/start — begins the Authorization-Code+PKCE flow. Captures the
 * current guest (if any) into a signed, short-lived state cookie so the callback
 * can merge it. Returns 503 `oauth_disabled` (no crash) when env is unset.
 */
async function handleGoogleStart(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Stage 51.3: `?app=1` = started by the store app (ends on its deep link, not a cookie).
  const url = new URL(req.url ?? '', 'http://localhost');
  const appMode = url.searchParams.get('app') === '1';
  const cfg = googleConfig();
  if (!cfg) {
    return appMode ? redirectApp(res, appRedirect('error', 'error'))
      : json(res, 503, { error: 'oauth_disabled', message: 'Google sign-in is not configured. Set GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI.' }, corsHeaders(req));
  }
  if (!isDbEnabled()) {
    return appMode ? redirectApp(res, appRedirect('error', 'error'))
      : json(res, 503, { error: 'db_disabled', message: 'Sign-in requires a database.' }, corsHeaders(req));
  }
  let guestUserId: string | null = null;
  let appChallenge: string | null = null;
  if (appMode) {
    // The guest comes ONLY from the app's single-use ticket; this browser's own session
    // cookie (a different person's, possibly) is ignored. No valid ticket → no sign-in.
    const { consumeLoginCode } = await import('./db/appLogin');
    const consumed = await consumeLoginCode('ticket', url.searchParams.get('ticket') ?? '', new Date());
    if (!consumed || !consumed.challenge) return redirectApp(res, appRedirect('error', 'error'));
    guestUserId = consumed.userId;
    appChallenge = consumed.challenge;
  } else {
    try { guestUserId = await resolveUserId(req); } catch { guestUserId = null; }
  }

  const state = randomToken();
  const { verifier, challenge } = makePkce();
  const nonce = randomToken(16);
  const cookie = signState({
    state, codeVerifier: verifier, nonce, guestUserId, iat: nowSec(),
    ...(appMode && appChallenge ? { app: true, appChallenge } : {}),
  }, statePepper());
  setStateCookie(res, cookie);
  res.writeHead(302, { location: buildAuthUrl(cfg, { state, codeChallenge: challenge, nonce }) });
  res.end();
}

/**
 * GET /auth/google/callback — verifies state, exchanges the code, validates the
 * id_token, then links the Google account: promotes a guest in place (new
 * account), or merges the guest into the existing account (returning user). Sets
 * a fresh session cookie and redirects to `/?login=success`. Any failure clears
 * the state cookie and redirects to `/?login=error` (never crashes).
 */
async function handleGoogleCallback(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const cfg = googleConfig();
  const clearState = clearStateCookie();
  // The signed state cookie says whether the store app started this flow (Stage 51.3):
  // then every outcome ends on the app's deep link and NO session cookie is ever set.
  const payload = oauthStateFrom(req);
  const appMode = payload?.app === true;
  const fail = (status: 'error' | 'banned'): void => (appMode
    ? redirectApp(res, appRedirect('error', status), [clearState])
    : redirectLogin(req, res, status, [clearState]));
  if (!cfg || !isDbEnabled()) return fail('error');

  const url = new URL(req.url ?? '', 'http://localhost');
  const code = url.searchParams.get('code');
  const stateParam = url.searchParams.get('state');
  if (url.searchParams.get('error') || !code) return fail('error');

  if (!payload || !statesMatch(payload.state, stateParam)) return fail('error');

  const tokens = await exchangeCode(cfg, code, payload.codeVerifier);
  const identity = validateIdClaims(decodeIdToken(tokens?.id_token), cfg.clientId, nowSec(), payload.nonce);
  if (!identity) return fail('error');
  // БЕЗ-5: refuse to link a Google account whose email Google has not verified.
  if (!isLinkableIdentity(identity)) {
    console.warn('[King] Google sign-in rejected: email not verified');
    return fail('error');
  }

  const { findUserByProviderAccount, linkProviderAccount } = await import('./db/authAccounts');
  const { promoteGuestToAccount, createAccountUser, getProfile } = await import('./db/users');
  const profile = { email: identity.email, name: identity.name, emailVerified: identity.emailVerified };

  const existing = await findUserByProviderAccount('google', identity.sub);
  let userId: string;
  if (appMode) {
    // Stage 51.3: the account comes from the Google identity ALONE. The ticket's guest is
    // neither promoted nor merged here — anyone can mint a ticket for their own guest and
    // hand the start URL to someone else. It rides the code row and is merged only at the
    // verifier-proven exchange (POST /api/app/session → applyAppLoginGuest).
    userId = existing ?? await createAccountUser(profile);
  } else if (existing) {
    userId = existing;
    if (payload.guestUserId && payload.guestUserId !== existing) {
      const { mergeGuestInto } = await import('./db/merge');
      await mergeGuestInto(payload.guestUserId, existing); // self-guards: only folds a live guest
    }
  } else {
    const guest = payload.guestUserId ? await getProfile(payload.guestUserId) : null;
    if (guest && guest.isGuest) {
      userId = payload.guestUserId as string;
      await promoteGuestToAccount(userId, profile);
    } else {
      userId = await createAccountUser(profile);
    }
  }
  await linkProviderAccount(userId, {
    provider: 'google', providerAccountId: identity.sub,
    email: identity.email, name: identity.name, picture: identity.picture,
  });
  // A banned account is linked (so the ban keeps matching it) but gets NO session.
  const { isBanned } = await import('./admin/store');
  if (await isBanned(userId).catch(() => false)) return fail('banned');

  if (appMode) {
    // Stage 51.3: hand the app a 60 s single-use code via its deep link; the app trades
    // it for a token at POST /api/app/session. No session is created here.
    // The ticket's challenge rides the signed state onto the code (no challenge → no code).
    if (!payload.appChallenge) return fail('error');
    const { issueLoginCode } = await import('./db/appLogin');
    const raw = await issueLoginCode('code', userId, 60, payload.appChallenge, payload.guestUserId);
    return redirectApp(res, appRedirect('code', raw), [clearState]);
  }

  // Issue a fresh session for the resolved user.
  const token = generateSessionToken();
  const { createSession } = await import('./db/sessions');
  await createSession({
    userId, tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + sessionTtlSeconds() * 1000),
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 256) : null,
    ipHash: hashIp(clientIp(req)),
  });
  const sessionCookie = serializeCookie(SESSION_COOKIE, token, sessionCookieOptions({ secure: cookieSecure(), maxAgeSec: sessionTtlSeconds() }));
  redirectLogin(req, res, 'success', [clearState, sessionCookie]);
}

/**
 * POST /api/app/error (Stage 52.5) — the store app reports a crash into the admin error
 * list. App requests only (X-App-Version); per-IP limited; 8 KB body; stored in
 * server_errors as `app:<screen>@<version>` with a server-side fingerprint.
 */
async function handleAppError(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const version = appVersionFrom(req);
  if (version === null) return json(res, 404, { error: 'not_found' }, corsHeaders(req));
  const len = Number(req.headers['content-length']);
  if (Number.isFinite(len) && len > APP_ERROR_BODY_MAX) {
    return json(res, 413, { error: 'payload_too_large' }, corsHeaders(req));
  }
  if (!allowAppErrorReport(trustedClientIp(req))) {
    return json(res, 429, { error: 'rate_limited', message: 'Too many reports.' }, corsHeaders(req));
  }
  const item = sanitizeAppErrorReport(await readJsonBody(req, APP_ERROR_BODY_MAX), version);
  if (!item) return json(res, 400, { error: 'invalid_report' }, corsHeaders(req));
  const { upsertErrors } = await import('./admin/store');
  await upsertErrors([item]);
  json(res, 200, { ok: true }, corsHeaders(req));
}

/** TRUST_PROXY-aware peer IP (mirrors server/index.ts extractClientIp): XFF only behind a trusted proxy. */
function trustedClientIp(req: IncomingMessage): string {
  const t = (process.env.TRUST_PROXY ?? '').toLowerCase();
  if (t === '1' || t === 'true' || t === 'yes') {
    const xff = req.headers['x-forwarded-for'];
    const first = (Array.isArray(xff) ? xff[0] : xff)?.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

function clientIp(req: IncomingMessage): string | null {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress ?? null;
}

// ── friends (Stage 25.1) ──────────────────────────────────────────────────────
// All friend routes are SIGNED-IN (non-guest) only and never expose an email. The
// caller has already passed requireAccount() (session + not-guest); DB errors bubble
// to the dispatcher's classifier (db_disabled / db_error / migration_required).

/** GET /api/friends — the friend code + accepted friends (with live presence) +
 *  incoming/outgoing pending requests. No email in any item. */
async function handleGetFriends(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { getOrCreateFriendCode, listFriends } = await import('./db/friends');
  const { isOnline } = await import('./friendsPresence');
  const friendCode = await getOrCreateFriendCode(userId);
  const lists = await listFriends(userId);
  json(res, 200, {
    friendCode,
    friends: lists.friends.map((f) => ({ ...f, online: isOnline(f.userId) })),
    incoming: lists.incoming,
    outgoing: lists.outgoing,
  }, corsHeaders(req));
}

const FRIEND_REQUEST_STATUS: Record<string, { status: number; body: Record<string, string> }> = {
  created:         { status: 200, body: { status: 'created' } },
  auto_accepted:   { status: 200, body: { status: 'accepted' } },
  self:            { status: 400, body: { error: 'self' } },
  invalid_code:    { status: 404, body: { error: 'invalid_code' } },
  already_friends: { status: 409, body: { error: 'already_friends' } },
  pending_exists:  { status: 409, body: { error: 'pending_exists' } },
  blocked:         { status: 403, body: { error: 'forbidden' } },
};

/** POST /api/friends/request { friendCode } — send a request by CODE (never email). */
// ── clubs «Меджліси» (Stage 58) ──────────────────────────────────────────────

const CLUB_STATUS: Record<string, number> = {
  bad_name: 400, bad_code: 400, name_taken: 409, already_in_club: 409, full: 409, not_found: 404, not_owner: 403, unavailable: 503,
};
async function clubDeps() {
  const { isOnline } = await import('./friendsPresence');
  const { currentSeasonPoints } = await import('./db/seasons');
  return { isOnline, seasonPoints: () => currentSeasonPoints() };
}
/** Runs a club write, then answers with the caller's club (or a typed error). */
async function handleClub(req: IncomingMessage, res: ServerResponse, userId: string, op: 'me' | 'board' | 'create' | 'join' | 'leave' | 'remove'): Promise<void> {
  const clubs = await import('./db/clubs');
  try {
    if (op === 'board') return json(res, 200, { board: await clubs.clubBoard(userId, await clubDeps()) }, corsHeaders(req));
    if (op !== 'me') {
      const { allowFriendRequest } = await import('./friendsRateLimit');
      if (!allowFriendRequest(userId)) return json(res, 429, { error: 'rate_limited' }, corsHeaders(req));
      const body = await readJsonBody(req, 4 * 1024);
      if (op === 'create') await clubs.createClub(userId, body.name, body.emblem);
      if (op === 'join') await clubs.joinClub(userId, body.code);
      if (op === 'leave') await clubs.leaveClub(userId);
      if (op === 'remove') await clubs.removeMember(userId, body.userId);
    }
    json(res, 200, { club: await clubs.getMyClub(userId, await clubDeps()) }, corsHeaders(req));
  } catch (e) {
    if (e instanceof clubs.ClubFailure) return json(res, CLUB_STATUS[e.code] ?? 400, { error: e.code }, corsHeaders(req));
    throw e;
  }
}

// ── tournaments (Stage 59) ────────────────────────────────────────────────────

const TOURNAMENT_STATUS: Record<string, number> = {
  bad_request: 400, not_found: 404, full: 409, not_open: 409, not_owner: 403, club_only: 403, no_club: 409, too_many: 409, unavailable: 503,
};
async function handleTournament(req: IncomingMessage, res: ServerResponse, userId: string, op: 'list' | 'view' | 'create' | 'join' | 'leave' | 'start', query: URLSearchParams): Promise<void> {
  const repo = await import('./db/tournaments');
  const rt = await import('./tournaments');
  try {
    if (op === 'list') return json(res, 200, { tournaments: await repo.listTournaments(userId) }, corsHeaders(req));
    let code: string | null = query.get('code');
    if (op !== 'view') {
      const { allowFriendRequest } = await import('./friendsRateLimit');
      if (!allowFriendRequest(userId)) return json(res, 429, { error: 'rate_limited' }, corsHeaders(req));
      const body = await readJsonBody(req, 4 * 1024);
      if (op === 'create') code = await repo.createTournament(userId, body.game, body.size, body.visibility);
      if (op === 'join') code = await repo.joinTournament(userId, body.code);
      if (op === 'leave') code = await repo.leaveTournament(userId, body.code);
      if (op === 'start') { const started = await repo.startTournament(userId, body.code); rt.adoptStarted(started); code = started.code; }
    }
    json(res, 200, { tournament: await repo.viewTournament(code, userId, rt.liveBracket) }, corsHeaders(req));
  } catch (e) {
    if (e instanceof repo.TournamentFailure) return json(res, TOURNAMENT_STATUS[e.code] ?? 400, { error: e.code }, corsHeaders(req));
    throw e;
  }
}

async function handlePostFriendRequest(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const { allowFriendRequest } = await import('./friendsRateLimit');
  if (!allowFriendRequest(userId)) {
    return json(res, 429, { error: 'rate_limited', message: 'Too many friend requests. Try again later.' }, corsHeaders(req));
  }
  const body = await readJsonBody(req);
  const friendCode = typeof body.friendCode === 'string' ? body.friendCode : '';
  const { sendFriendRequest } = await import('./db/friends');
  const { result } = await sendFriendRequest(userId, friendCode);
  const m = FRIEND_REQUEST_STATUS[result] ?? { status: 400, body: { error: 'invalid_code' } };
  json(res, m.status, m.body, corsHeaders(req));
}

/** Reads a target user id from a JSON body field (safe: a plain string, capped). */
function bodyUserId(body: Record<string, unknown>): string | null {
  const v = body.userId;
  return typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null;
}

/** POST /api/friends/accept { userId } — accept a request addressed to me. */
async function handlePostFriendAccept(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const other = bodyUserId(await readJsonBody(req));
  if (!other) return json(res, 400, { error: 'invalid_request' }, corsHeaders(req));
  const { acceptFriendRequest } = await import('./db/friends');
  const ok = await acceptFriendRequest(userId, other);
  json(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found' }, corsHeaders(req));
}

/** POST /api/friends/decline { userId } — decline a request addressed to me. */
async function handlePostFriendDecline(req: IncomingMessage, res: ServerResponse, userId: string): Promise<void> {
  const other = bodyUserId(await readJsonBody(req));
  if (!other) return json(res, 400, { error: 'invalid_request' }, corsHeaders(req));
  const { declineFriendRequest } = await import('./db/friends');
  const ok = await declineFriendRequest(userId, other);
  json(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found' }, corsHeaders(req));
}

/** DELETE /api/friends/:userId — remove an accepted friend. */
async function handleDeleteFriend(req: IncomingMessage, res: ServerResponse, userId: string, otherUserId: string): Promise<void> {
  const { removeFriend } = await import('./db/friends');
  const ok = await removeFriend(userId, otherUserId);
  json(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'not_found' }, corsHeaders(req));
}

// ── dispatcher ──────────────────────────────────────────────────────────────

/**
 * Routes one /api/* or /auth/* request. Always responds (never throws to the
 * caller). The server delegates here only for those path prefixes; /health,
 * static files, the SPA fallback, and the WS upgrade never reach this function.
 */
export async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = (req.url ?? '').split('?')[0];
  const method = (req.method ?? 'GET').toUpperCase();

  // CORS preflight — answer before any auth/DB work.
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      ...corsHeaders(req),
      'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization, x-app-version',
      'access-control-max-age': '600',
    });
    res.end();
    return;
  }

  // Stage 51.6: refuse app builds older than MIN_APP_VERSION (read per request; unset = no
  // gate). Only requests that carry an app version are gated — the website never is.
  const appVersion = appVersionFrom(req);
  if (appVersion !== null && isBelowMinVersion(appVersion, process.env.MIN_APP_VERSION ?? '')) {
    return json(res, 426, { error: 'update_required', message: 'Please update the app.' }, corsHeaders(req));
  }

  // Google OAuth (Stage 6). GET-only redirects; never throw to the caller — a
  // failure 503s (start) or redirects to ?login=error (callback). When env is
  // unset, handleGoogleStart returns 503 oauth_disabled and the server is fine.
  if (path === '/auth/google/start' && method === 'GET') {
    return handleGoogleStart(req, res).catch((e) => {
      console.error('[King] oauth start failed:', String((e as Error)?.message ?? e).split('\n')[0].slice(0, 200));
      if (res.headersSent) return;
      if (new URL(req.url ?? '', 'http://localhost').searchParams.get('app') === '1') redirectApp(res, appRedirect('error', 'error'));
      else json(res, 503, { error: 'oauth_error', message: 'Sign-in is temporarily unavailable.' }, corsHeaders(req));
    });
  }
  if (path === '/auth/google/callback' && method === 'GET') {
    return handleGoogleCallback(req, res).catch((e) => {
      console.error('[King] oauth callback failed:', String((e as Error)?.message ?? e).split('\n')[0].slice(0, 200));
      if (res.headersSent) return;
      if (oauthStateFrom(req)?.app === true) redirectApp(res, appRedirect('error', 'error'), [clearStateCookie()]);
      else redirectLogin(req, res, 'error');
    });
  }

  // Public, STATIC game catalog (Stage 8.3). No DB / session / mutation — must
  // work even when DATABASE_URL is unset, so it sits BEFORE the db-disabled gate.
  // Only public fields (catalog mapper omits anything internal like rulesDoc).
  if (path === '/api/games' && method === 'GET') {
    return json(res, 200, { games: publicGameCatalog() }, corsHeaders(req));
  }

  // Public avatar image (Stage 17.1). A same-origin, versioned, cacheable read that
  // must serve even mid-gate; with no DB there is simply nothing to serve (404). The
  // id is a strict UUID (avatarPublicIdFromPath) so no path traversal is possible.
  if (method === 'GET') {
    const avatarId = avatarPublicIdFromPath(path);
    if (avatarId) {
      return handleServeAvatar(req, res, avatarId).catch(() => {
        if (!res.headersSent) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); }
      });
    }
  }

  // No database → the whole API is gracefully disabled (gameplay unaffected).
  if (!isDbEnabled()) {
    return json(res, 503, {
      error: 'db_disabled',
      message: 'Profiles/settings require a database. Set DATABASE_URL to enable. Play is unaffected.',
    }, corsHeaders(req));
  }

  // CSRF: cookie-authenticated mutations must carry an allowed Origin. Stage 51.2: a
  // request with NO session cookie that authenticates by bearer (or is the app asking for
  // its first token, X-App-Version) carries no ambient credential → no CSRF surface. A
  // request WITH the cookie is always Origin-checked, whatever Authorization it forges.
  const cookielessApp = !hasSessionCookie(req) && (bearerFrom(req) !== null || appVersionFrom(req) !== null);
  if (isMutatingMethod(method) && !cookielessApp && !isOriginAllowed(req.headers.origin, req.headers.host, ALLOWED_ORIGINS)) {
    return json(res, 403, { error: 'bad_origin', message: 'Origin not allowed for a state-changing request.' }, corsHeaders(req));
  }

  try {
    // Admin panel + player feedback/inbox/announcement (Stage 44.0).
    if (path === '/api/admin' || path.startsWith('/api/admin/') || path === '/api/announcement'
      || path === '/api/feedback' || path === '/api/me/feedback' || path.startsWith('/api/me/inbox')
      || path.startsWith('/api/solitaire/')) {
      const h: RouteHelpers = {
        req, res, path, method,
        query: new URL(req.url ?? '/', 'http://localhost').searchParams,
        json: (status, body, headers = {}) => json(res, status, body, { ...corsHeaders(req), ...headers }),
        readBody: (maxBytes?: number) => readJsonBody(req, maxBytes),
        resolveUserId: () => resolveUserId(req),
        cors: () => corsHeaders(req),
      };
      if (path.startsWith('/api/admin')) return await handleAdminRoutes(h);
      if (await handleSolitaireRoutes(h)) return;
      if (await handlePlayerFeedbackRoutes(h)) return;
    }

    // Public (session-optional) routes.
    if (path === '/api/me' && method === 'GET') return await handleMe(req, res);
    if (path === '/api/guest-session' && method === 'POST') return await handleGuestSession(req, res);
    if (path === '/api/logout' && method === 'POST') return await handleLogout(req, res);
    // Store app Google sign-in (Stage 51.3): bearer optional / the code is the credential.
    if (path === '/api/app/login-ticket' && method === 'POST') return await handleAppLoginTicket(req, res);
    if (path === '/api/app/session' && method === 'POST') return await handleAppSession(req, res);
    if (path === '/api/app/error' && method === 'POST') return await handleAppError(req, res);
    if (path === '/api/seasons/current' && method === 'GET') return await handleGetSeason(req, res);
    if (path === '/api/games/king/leaderboard' && method === 'GET') return await handleGetKingLeaderboard(req, res);
    if (path === '/api/games/durak/leaderboard' && method === 'GET') return await handleGetDurakLeaderboard(req, res);
    if (path === '/api/games/deberc/leaderboard' && method === 'GET') return await handleGetDebercLeaderboard(req, res);
    if (path === '/api/games/tarneeb/leaderboard' && method === 'GET') return await handleGetTarneebLeaderboard(req, res);
    if (path === '/api/games/preferans/leaderboard' && method === 'GET') return await handleGetPreferansLeaderboard(req, res);
    if (path === '/api/games/fifty-one/leaderboard' && method === 'GET') return await handleGetFiftyOneLeaderboard(req, res);
    if (path === '/api/games/poker/leaderboard' && method === 'GET') return await handleGetPokerLeaderboard(req, res);
    if (path === '/api/games/hearts/leaderboard' && method === 'GET') return await handleGetHeartsLeaderboard(req, res);

    // Session-required routes.
    const requireUser = async (): Promise<string | null> => {
      const userId = await resolveUserId(req);
      if (!userId) { json(res, 401, { error: 'unauthenticated', message: 'No active session.' }, corsHeaders(req)); return null; }
      return userId;
    };
    // Signed-in NON-GUEST only (friends). A guest session → 403 (local play unaffected).
    const requireAccount = async (): Promise<string | null> => {
      const userId = await requireUser();
      if (!userId) return null;
      const { getProfile } = await import('./db/users');
      const profile = await getProfile(userId);
      if (!profile || profile.isGuest) {
        json(res, 403, { error: 'guest_forbidden', message: 'Sign in to use friends.' }, corsHeaders(req));
        return null;
      }
      return userId;
    };

    // Tournaments (Stage 59) — signed-in accounts only.
    if (path === '/api/tournaments' && method === 'GET') { const u = await requireAccount(); if (!u) return; return await handleTournament(req, res, u, 'list', new URLSearchParams()); }
    if (path === '/api/tournaments/view' && method === 'GET') {
      const u = await requireAccount(); if (!u) return;
      return await handleTournament(req, res, u, 'view', new URL(req.url ?? '/', 'http://x').searchParams);
    }
    for (const op of ['create', 'join', 'leave', 'start'] as const) {
      if (path === `/api/tournaments/${op}` && method === 'POST') { const u = await requireAccount(); if (!u) return; return await handleTournament(req, res, u, op, new URLSearchParams()); }
    }

    // Clubs (Stage 58) — signed-in accounts only, like friends.
    if (path === '/api/clubs/me' && method === 'GET') { const u = await requireAccount(); if (!u) return; return await handleClub(req, res, u, 'me'); }
    if (path === '/api/clubs/board' && method === 'GET') { const u = await requireAccount(); if (!u) return; return await handleClub(req, res, u, 'board'); }
    for (const op of ['create', 'join', 'leave', 'remove'] as const) {
      if (path === `/api/clubs/${op}` && method === 'POST') { const u = await requireAccount(); if (!u) return; return await handleClub(req, res, u, op); }
    }

    // Friends (Stage 25.1) — signed-in only; add-by-code, no email exposure.
    if (path === '/api/friends' && method === 'GET') {
      const u = await requireAccount(); if (!u) return; return await handleGetFriends(req, res, u);
    }
    if (path === '/api/friends/request' && method === 'POST') {
      const u = await requireAccount(); if (!u) return; return await handlePostFriendRequest(req, res, u);
    }
    if (path === '/api/friends/accept' && method === 'POST') {
      const u = await requireAccount(); if (!u) return; return await handlePostFriendAccept(req, res, u);
    }
    if (path === '/api/friends/decline' && method === 'POST') {
      const u = await requireAccount(); if (!u) return; return await handlePostFriendDecline(req, res, u);
    }
    if (path.startsWith('/api/friends/') && method === 'DELETE') {
      const other = decodeURIComponent(path.slice('/api/friends/'.length));
      if (!other || other.includes('/')) return json(res, 400, { error: 'invalid_request' }, corsHeaders(req));
      const u = await requireAccount(); if (!u) return; return await handleDeleteFriend(req, res, u, other);
    }

    // Store-app push token (Stage 52.7): app requests only; guests allowed (turn pushes).
    if (path === '/api/app/push-token' && (method === 'POST' || method === 'DELETE')) {
      if (appVersionFrom(req) === null || hasSessionCookie(req)) return json(res, 404, { error: 'not_found' }, corsHeaders(req));
      const u = await requireUser(); if (!u) return; return await handlePushToken(req, res, u, method);
    }

    if (path === '/api/profile' && method === 'PATCH') {
      const u = await requireUser(); if (!u) return; return await handlePatchProfile(req, res, u);
    }
    if (path === '/api/me' && method === 'DELETE') {
      const u = await requireUser(); if (!u) return; return await handleDeleteMe(req, res, u);
    }
    if (path === '/api/me/avatar' && method === 'POST') {
      const u = await requireUser(); if (!u) return; return await handlePostAvatar(req, res, u);
    }
    if (path === '/api/me/avatar' && method === 'DELETE') {
      const u = await requireUser(); if (!u) return; return await handleDeleteAvatar(req, res, u);
    }
    if (path === '/api/settings' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetSettings(req, res, u);
    }
    if (path === '/api/settings' && method === 'PATCH') {
      const u = await requireUser(); if (!u) return; return await handlePatchSettings(req, res, u);
    }
    if (path === '/api/games/king/settings' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetGameSettings(req, res, u);
    }
    if (path === '/api/games/king/settings' && method === 'PATCH') {
      const u = await requireUser(); if (!u) return; return await handlePatchGameSettings(req, res, u);
    }
    if (path === '/api/games/king/stats' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetKingStats(req, res, u);
    }
    if (path === '/api/games/durak/stats' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetDurakStats(req, res, u);
    }
    if (path === '/api/games/deberc/stats' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetDebercStats(req, res, u);
    }
    if (path === '/api/games/tarneeb/stats' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetTarneebStats(req, res, u);
    }
    if (path === '/api/games/preferans/stats' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetPreferansStats(req, res, u);
    }
    if (path === '/api/games/fifty-one/stats' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetFiftyOneStats(req, res, u);
    }
    if (path === '/api/games/poker/stats' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetPokerStats(req, res, u);
    }
    if (path === '/api/games/hearts/stats' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetHeartsStats(req, res, u);
    }

    // ONLINE participation tracker (Stage 38.0.6) — the caller's OWN counters only.
    // Availability is already consistent without a local check: a server with no
    // DATABASE_URL never reaches this switch (the API-wide gate above answers 503
    // `db_disabled`), and a transient Postgres failure falls into the shared catch
    // below as 503 `db_error` — so the client never sees an empty matrix that would
    // falsely claim "you have played nothing online".
    if (path === '/api/me/online-tracker' && method === 'GET') {
      const u = await requireUser(); if (!u) return; return await handleGetOnlineTracker(req, res, u);
    }

    // Profile level (Stage 45) — the caller's own XP, level and look.
    if (path === '/api/me/level' && method === 'GET') {
      const u = await requireUser(); if (!u) return;
      const { getMyLevel } = await import('./db/levels');
      return json(res, 200, { level: await getMyLevel(u) }, corsHeaders(req));
    }
    if (path === '/api/me/looks' && method === 'PATCH') {
      const u = await requireUser(); if (!u) return;
      const { saveLooks } = await import('./db/levels');
      return json(res, 200, { looks: await saveLooks(u, await readJsonBody(req)) }, corsHeaders(req));
    }

    // Poker chip wallet (Stage 37.7) — non-guest account only; needs Postgres. Local
    // free-play Poker never calls these, so a no-DB server just reports it unavailable.
    if (path === '/api/me/poker-wallet' && method === 'GET') {
      if (!isDbEnabled()) return json(res, 503, { error: 'economy_unavailable' }, corsHeaders(req));
      const u = await requireAccount(); if (!u) return; return await handleGetPokerWallet(req, res, u);
    }
    if (path === '/api/me/poker-wallet/daily-claim' && method === 'POST') {
      if (!isDbEnabled()) return json(res, 503, { error: 'economy_unavailable' }, corsHeaders(req));
      const u = await requireAccount(); if (!u) return; return await handlePostPokerDailyClaim(req, res, u);
    }

    json(res, 404, { error: 'not_found' }, corsHeaders(req));
  } catch (err) {
    // A DB hiccup (e.g. unreachable Postgres) must not crash the process or leak
    // details. `/api/me` degrades to a guest above; the remaining (session-required)
    // routes return a SAFE code (no SQL / params / credentials): `migration_required`
    // for a schema drift (run migrations), else `db_error` ("temporarily unavailable").
    logDbBrief(`${method} ${path}`, err);
    const code = classifyDbError(err);
    const message = code === 'migration_required'
      ? 'The server database needs a schema update (run migrations).'
      : 'The profile service is temporarily unavailable.';
    json(res, 503, { error: code, message }, corsHeaders(req));
  }
}
