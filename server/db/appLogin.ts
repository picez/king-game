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

/** Mints a login secret valid for `ttlSec` seconds; returns the RAW value (stored hashed). */
export async function issueLoginCode(kind: LoginCodeKind, userId: string | null, ttlSec: number): Promise<string> {
  const s = await sql();
  const raw = generateSessionToken();
  const expiresAt = new Date(Date.now() + Math.max(0, ttlSec) * 1000);
  // Housekeeping: rows are useless a moment after they expire; keep a day for forensics.
  await s`DELETE FROM app_login_codes WHERE expires_at < now() - interval '1 day'`;
  await s`
    INSERT INTO app_login_codes (kind, code_hash, user_id, expires_at)
    VALUES (${kind}, ${hashSessionToken(raw)}, ${userId}, ${expiresAt})`;
  return raw;
}

/**
 * Consumes a login secret exactly once. Returns its user (null = none) or null when the
 * value is unknown, of another kind, already used, or expired at `now`.
 */
export async function consumeLoginCode(kind: LoginCodeKind, raw: string, now: Date): Promise<{ userId: string | null } | null> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200) return null;
  const s = await sql();
  const rows = await s`
    UPDATE app_login_codes SET used_at = ${now}
    WHERE code_hash = ${hashSessionToken(raw)} AND kind = ${kind}
      AND used_at IS NULL AND expires_at > ${now}
    RETURNING user_id`;
  if (rows.length === 0) return null;
  return { userId: (rows[0].user_id as string | null) ?? null };
}
