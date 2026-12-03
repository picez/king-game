// ---------------------------------------------------------------------------
// Stage 51.3 — single-use login secrets for the store app's Google sign-in.
//
// The app cannot receive the web session cookie (Google sign-in runs in the system
// browser, not in the app's WebView), so the hand-over is two short-lived secrets:
//   ticket — app → server → /auth/google/start?app=1 (carries the app's guest);
//   code   — OAuth callback → com.cardmajlis.app://auth?code=… → POST /api/app/session.
// Raw values are 256-bit random tokens; only their peppered hash is stored. Consuming
// is ONE atomic UPDATE … WHERE used_at IS NULL, so a value can never be used twice,
// even by two racing requests.
// ---------------------------------------------------------------------------

import type { Sql } from 'postgres';
import { getDb } from './client';
import { generateSessionToken, hashSessionToken } from '../sessionTokens';

export type LoginCodeKind = 'ticket' | 'code';

async function sql(): Promise<Sql> {
  const conn = await getDb();
  if (!conn) throw new Error('app login requires DATABASE_URL');
  return conn.sql as unknown as Sql;
}

/**
 * Mints a login secret valid for `ttlSec` seconds; returns the RAW value (stored hashed).
 * `challenge` = the app's S256 PKCE challenge, bound to the row (null = none).
 * `guestUserId` (code rows) = the ticket's guest, applied only after the verifier check.
 */
export async function issueLoginCode(
  kind: LoginCodeKind, userId: string | null, ttlSec: number,
  challenge: string | null = null, guestUserId: string | null = null,
): Promise<string> {
  const s = await sql();
  const raw = generateSessionToken();
  const expiresAt = new Date(Date.now() + Math.max(0, ttlSec) * 1000);
  // Housekeeping: rows are useless a moment after they expire; keep a day for forensics.
  await s`DELETE FROM app_login_codes WHERE expires_at < now() - interval '1 day'`;
  await s`
    INSERT INTO app_login_codes (kind, code_hash, user_id, expires_at, challenge, guest_user_id)
    VALUES (${kind}, ${hashSessionToken(raw)}, ${userId}, ${expiresAt.toISOString()}::timestamptz, ${challenge}, ${guestUserId})`;
  return raw;
}

export interface ConsumedLoginCode { userId: string | null; challenge: string | null; guestUserId: string | null }

/**
 * Consumes a login secret exactly once. Returns its user (null = none) and bound challenge,
 * or null when the value is unknown, of another kind, already used, or expired at `now`.
 *
 * With `requireChallenge`, the row is consumed ONLY if its stored challenge equals it — in
 * the same atomic UPDATE. A wrong verifier therefore consumes nothing and learns nothing
 * (the caller answers the same 400 as for an unknown code); an interceptor holding only
 * the code can never exchange it, and the real app still can.
 */
export async function consumeLoginCode(
  kind: LoginCodeKind, raw: string, now: Date, requireChallenge?: string,
): Promise<ConsumedLoginCode | null> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200) return null;
  const s = await sql();
  const hash = hashSessionToken(raw);
  // postgres.js cannot bind a JS Date into a tagged query here — pass ISO + cast.
  const at = now.toISOString();
  const rows = requireChallenge === undefined
    ? await s`
        UPDATE app_login_codes SET used_at = ${at}::timestamptz
        WHERE code_hash = ${hash} AND kind = ${kind}
          AND used_at IS NULL AND expires_at > ${at}::timestamptz
        RETURNING user_id, challenge, guest_user_id`
    : await s`
        UPDATE app_login_codes SET used_at = ${at}::timestamptz
        WHERE code_hash = ${hash} AND kind = ${kind}
          AND used_at IS NULL AND expires_at > ${at}::timestamptz
          AND challenge = ${requireChallenge}
        RETURNING user_id, challenge, guest_user_id`;
  if (rows.length === 0) return null;
  return {
    userId: (rows[0].user_id as string | null) ?? null,
    challenge: (rows[0].challenge as string | null) ?? null,
    guestUserId: (rows[0].guest_user_id as string | null) ?? null,
  };
}
