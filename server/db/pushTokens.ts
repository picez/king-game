// ---------------------------------------------------------------------------
// Stage 52.7 — push token repository (migration 0020_push_tokens.sql).
//
// A row = one device's FCM registration token. Upsert moves a token to whoever
// registered it last. Rows go away when: the player turns notifications off (DELETE
// /api/app/push-token), logs out (their session's tokens), deletes the account
// (ON DELETE CASCADE), or FCM reports the token dead (notify.ts).
// ---------------------------------------------------------------------------

import type { Sql } from 'postgres';
import { getDb } from './client';

/** At most this many devices per player; the least recently seen are dropped. */
export const MAX_TOKENS_PER_USER = 10;

async function sql(): Promise<Sql> {
  const conn = await getDb();
  if (!conn) throw new Error('push tokens require DATABASE_URL');
  return conn.sql as unknown as Sql;
}

/** FCM tokens are long base64url-ish strings with a ':' separator. */
export function isValidPushToken(t: unknown): t is string {
  return typeof t === 'string' && /^[A-Za-z0-9_:\-]{20,1024}$/.test(t);
}

/**
 * Stores (or re-owns) a device token for `userId`. `sessionTokenHash` names the bearer
 * session that registered it (null = none), so logout can drop it.
 */
export async function upsertPushToken(token: string, userId: string, sessionTokenHash: string | null, now = new Date()): Promise<void> {
  const s = await sql();
  const at = now.toISOString();
  await s`
    INSERT INTO push_tokens (token, user_id, session_id, platform, created_at, last_seen_at)
    VALUES (${token}, ${userId},
      (SELECT id FROM sessions WHERE token_hash = ${sessionTokenHash} LIMIT 1),
      'android', ${at}::timestamptz, ${at}::timestamptz)
    ON CONFLICT (token) DO UPDATE SET
      user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id, last_seen_at = EXCLUDED.last_seen_at`;
  await s`
    DELETE FROM push_tokens WHERE user_id = ${userId} AND token IN (
      SELECT token FROM push_tokens WHERE user_id = ${userId}
      ORDER BY last_seen_at DESC OFFSET ${MAX_TOKENS_PER_USER})`;
}

/** The player turned notifications off on this device. Only their own token. */
export async function deletePushToken(token: string, userId: string): Promise<boolean> {
  const s = await sql();
  const rows = await s`DELETE FROM push_tokens WHERE token = ${token} AND user_id = ${userId} RETURNING token`;
  return rows.length > 0;
}

/** FCM said the token is dead — whoever owns it. */
export async function deleteDeadPushToken(token: string): Promise<void> {
  const s = await sql();
  await s`DELETE FROM push_tokens WHERE token = ${token}`;
}

/** Logout: the tokens registered by this bearer session. Returns how many went. */
export async function deletePushTokensForSession(sessionTokenHash: string): Promise<number> {
  const s = await sql();
  const rows = await s`
    DELETE FROM push_tokens WHERE session_id IN (SELECT id FROM sessions WHERE token_hash = ${sessionTokenHash})
    RETURNING token`;
  return rows.length;
}

export async function listPushTokens(userId: string): Promise<string[]> {
  const s = await sql();
  const rows = await s`SELECT token FROM push_tokens WHERE user_id = ${userId} ORDER BY last_seen_at DESC`;
  return rows.map((r) => r.token as string);
}

/** The player's saved UI language, if they have a settings row. */
export async function userLang(userId: string): Promise<string | null> {
  const s = await sql();
  const rows = await s`SELECT lang FROM user_settings WHERE user_id = ${userId} LIMIT 1`;
  return rows.length ? (rows[0].lang as string) : null;
}
