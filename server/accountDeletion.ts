// ---------------------------------------------------------------------------
// Self-service account deletion (Stage 50) — required by Google Play and the App
// Store: a player can delete their own account from the app and from the web.
//
//   DELETE /api/me   body { confirm: 'DELETE' }
//
// Deletes the `users` row. The schema does the rest (migrations 0001–0018):
//   • ON DELETE CASCADE — sessions, auth accounts, settings, avatar, stats, friends,
//     levels/looks, poker wallet + ledger, inbox, solitaire results;
//   • ON DELETE SET NULL — rows that belong to OTHER players too (games, rounds,
//     online-match participants, feedback, admin audit) keep the event but lose the link.
// The same statement already backs the admin "delete user" action in prod.
//
// Refused while the player is seated in any live online room (lobby or game): the
// room would later record results for a user id that no longer exists, and the other
// players' game matters. A finished/abandoned room is swept within minutes.
// ---------------------------------------------------------------------------

import type { Sql } from 'postgres';
import type { AdminLiveRoom } from '../src/net/admin';

export const DELETE_CONFIRM_WORD = 'DELETE';

/** The code of a live room the user is seated in, or null when deletion may go ahead. */
export function blockingRoomFor(rooms: readonly AdminLiveRoom[], userId: string): string | null {
  for (const r of rooms) {
    if (r.players.some((p) => p.userId === userId)) return r.code;
  }
  return null;
}

/** Validates the request body: the client must send the explicit confirm word. */
export function isConfirmed(body: unknown): boolean {
  return typeof body === 'object' && body !== null
    && (body as { confirm?: unknown }).confirm === DELETE_CONFIRM_WORD;
}

/** Deletes the user row in one statement; returns false when there was no such user. */
export async function deleteOwnAccount(userId: string): Promise<boolean> {
  const { getDb } = await import('./db/client');
  const conn = await getDb();
  if (!conn) throw new Error('account deletion requires DATABASE_URL');
  const sql = conn.sql as unknown as Sql;
  const r = await sql`DELETE FROM users WHERE id = ${userId} RETURNING id`;
  return r.length > 0;
}
