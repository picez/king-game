// ---------------------------------------------------------------------------
// Admin watch (Stage 48): the full view of a live room for an admin who takes no part
// in it — the UNREDACTED state (every hand, the deck), the seats, who acts, and the
// room's moves since `afterSeq` (serverCore's in-memory watch log). Pure; index.ts
// registers it in the admin runtime, routes.ts refuses it to an account in the room.
// ---------------------------------------------------------------------------

import { actingMember, watchLogAfter, type ServerRoom } from '../../src/net/serverCore';
import type { AdminWatchRoom } from '../../src/net/admin';

export function buildWatchRoom(room: ServerRoom, afterSeq: number): { view: AdminWatchRoom; userIds: string[] } {
  const members = [...room.members.values()];
  return {
    // Every account in the room — players AND spectators — for the participation check.
    userIds: members.map((m) => m.userId).filter((u): u is string => !!u),
    view: {
      code: room.code,
      gameType: room.gameType,
      started: room.started,
      matchStartedAt: room.matchStartedAt ?? null,
      updatedAt: room.updatedAt ?? null,
      seats: members.filter((m) => m.role === 'player')
        .map((m) => ({
          seat: m.seatIndex ?? -1, name: m.name, type: m.type,
          connected: m.type === 'ai' ? true : m.connected, userId: m.userId ?? null,
        }))
        .sort((x, y) => x.seat - y.seat),
      spectators: members.filter((m) => m.role === 'spectator').length,
      actingSeat: actingMember(room)?.seatIndex ?? null,
      state: room.gameState ?? null,
      moves: watchLogAfter(room, afterSeq),
      seq: room.watchSeq ?? 0,
    },
  };
}
