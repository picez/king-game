// ---------------------------------------------------------------------------
// Stage 53.2 — auto-resign of an absent player (owner decision 2026-12-11, option a).
//
// A seated human who drops out of an ACTIVE online 51 match and stays offline for
// ABSENT_RESIGN_MS (default 5 minutes) is treated exactly as if they had pressed
// 🏳 "Leave game": the durable technical loss, then the 51 resignation (the seat is
// out of the match; one seat left standing wins). The ordinary substitute bot still
// covers their turns while the clock runs, so the table never stalls meanwhile.
//
// Every disconnect (re)starts the countdown for that member; a reconnect needs no hook
// because the expiry re-checks `connected` on the LIVE room under the room lock. A
// restart schedules nothing (restored rooms have no disconnect event) — conservative:
// the orphan TTL already sweeps a table nobody came back to.
// ---------------------------------------------------------------------------

import { isRoomFinished, type ServerRoom } from '../src/net/serverCore';

export const ABSENT_RESIGN_MS = Number(process.env.ABSENT_RESIGN_MS ?? 5 * 60 * 1000);

/** Games where an absent player resigns. 51 first (its seat leaves the match). */
const RESIGN_GAMES = new Set(['fifty-one']);

/** May this member be resigned for absence right now? (authoritative room state only) */
export function absentResignEligible(room: ServerRoom | undefined, clientId: string): boolean {
  if (!room || !room.started || !room.gameState || !room.onlineMatch) return false;
  if (!RESIGN_GAMES.has(room.gameType ?? '')) return false;
  if (isRoomFinished(room)) return false;
  const m = room.members.get(clientId);
  return !!m && m.type === 'human' && m.role === 'player' && m.seatIndex != null && !m.connected;
}

export interface AbsentResignDeps {
  delayMs: number;
  /** Called once the countdown ran out; must re-check eligibility under the room lock. */
  expire: (code: string, clientId: string) => void;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (t: ReturnType<typeof setTimeout>) => void;
}

export function createAbsentResignScheduler(deps: AbsentResignDeps) {
  const set = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clear = deps.clearTimer ?? ((t) => clearTimeout(t));
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const key = (code: string, clientId: string) => `${code}\u0000${clientId}`;

  return {
    /** A member went offline: (re)start their countdown when they could be resigned. */
    onDisconnect(room: ServerRoom, clientId: string): void {
      const k = key(room.code, clientId);
      const old = timers.get(k);
      if (old) clear(old);
      timers.delete(k);
      if (!absentResignEligible(room, clientId)) return;
      const t = set(() => { timers.delete(k); deps.expire(room.code, clientId); }, deps.delayMs);
      (t as { unref?: () => void }).unref?.();
      timers.set(k, t);
    },
    pending(): number { return timers.size; },
  };
}
