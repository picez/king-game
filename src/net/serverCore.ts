/**
 * Server-authoritative room core (pure, framework-free, unit-testable).
 *
 * The SERVER owns the GameState: it builds the initial deal, applies the same
 * `gameReducer` to every ACTION_REQUEST, authorises the sender, and produces a
 * per-viewer redacted state. The WebSocket layer (`server/index.ts`) only does
 * I/O and delegates every game decision here.
 *
 * No Node or browser APIs are used, so this runs in Vitest and (via tsx) in
 * Node, and is tree-shaken out of the client bundle.
 */

import { normalizeBotLevel, type BotLevel } from '../games/botSearch';
import type { GameModeId, GameState } from '../models/types';
import type { GameAction } from '../core/gameEngine';
import { gameReducer } from '../core/gameEngine';
import { sanitizeAvatar } from '../core/avatars';
import { isSafeAvatarImageUrl } from './avatarImage';
import { parsePublicLevel, type PublicLevel } from '../progress/levels';
import { nextBotIdentity } from '../games/botIdentities';
import { makeRng, randomSeed, hashString } from '../core/rng';
import { DEFAULT_GAME_TYPE, getGameCatalogEntry, isGameType, type GameType } from '../games/catalog';
import { getGameDefinition } from '../games/registry';
import type { AnyGameState, AnyGameAction } from '../games/anyGame';
import type { DurakVariant } from '../games/durak/types';
import type { DebercMatchSize, DebercState } from '../games/deberc/types';
import type { TarneebVariant } from '../games/tarneeb/types';
import type { TarneebState } from '../games/tarneeb/types';
import { normalizeTargetScore } from '../games/tarneeb/rules';
import { normalizeEliminationScore } from '../games/fiftyOne/rules';
import type { PreferansState } from '../games/preferans/types';
import type { FiftyOneState } from '../games/fiftyOne/types';
import type { PokerState } from '../games/poker/types';
import { isPokerAction } from '../games/poker/rules';
import type { HeartsState } from '../games/hearts/types';
import { isHeartsAction, normalizeHeartsTargetScore } from '../games/hearts/rules';
import type { ErrorCode, RoomSnapshot, RoomSummary, RoomTimerInfo, SeatRole } from './messages';
import { authorizeAction, seatToPlayerId } from './online';
import { normalizePreferansRules, type PreferansRuleOptions } from '../games/preferans/variants';
import { normalizeTarneebRules, type TarneebRuleOptions } from '../games/tarneeb/variants';
import {
  buildOnlineMatchMeta, deserializeOnlineMatch, serializeOnlineMatch,
  type OnlineMatchMeta, type OnlineMatchSeat,
} from './onlineMatch';
// botAction now lives in ./botAction (Stage 8.5 — breaks the registry import
// cycle). Re-exported here so existing importers keep working unchanged.
export { botAction } from './botAction';

export type ServerMode = 'server_authoritative';

/**
 * Private, server-side audit record of one deal. Lives in ServerRoom only —
 * NEVER sent to clients (it could reveal the full deck). `seed` reproduces the
 * deal: re-run the reducer for that round with `makeRng(seed)`. `deckHash` is a
 * fingerprint of the dealt hands for quick integrity comparison in a dispute.
 */
export interface DealRecord {
  roundIndex: number;
  dealerIndex: number;
  dealerId: string;
  modeId: GameModeId | null; // null until chosen (Dealer's Choice)
  seed: number;
  deckHash: string;
  timestamp: number;
}

/** Optional per-deal context (seed/timestamp injected by the I/O layer). */
export interface DealContext {
  seed?: number;
  now?: number;
}

export interface ServerMember {
  clientId: string;
  /**
   * Reconnect credential AT REST — a one-way hash of the plaintext token, not the
   * token itself (БЕЗ-4; the server hashes before storing, see
   * server/reconnectToken.ts). The plaintext is sent to the client once (WELCOME)
   * and never kept here. `reconnectMember` compares the hashed presented token.
   */
  reconnectToken: string;
  name: string;
  role: SeatRole;
  seatIndex: number | null;
  isHost: boolean;
  connected: boolean;
  /** 'ai' for a server-side bot (no socket, never reconnects); else 'human'. */
  type: 'human' | 'ai';
  /** Whitelisted emoji avatar id (sanitized on entry; never free text). */
  avatar: string;
  /**
   * Resolved account id for a logged-in/guest human (Stage 5), set by the I/O
   * layer from the session cookie on the WS upgrade — NEVER from a client-sent
   * value. Null for bots, anonymous players, and any no-DB/cross-origin session.
   * Used only to attribute finished-game stats; seat/reconnect authority still
   * flows through clientId + reconnectToken (auth only NAMES the player).
   */
  userId?: string | null;
  /**
   * Uploaded server avatar URL (Stage 17.3) — a SAME-ORIGIN, versioned
   * `/api/avatar/<id>.webp?v=<n>`, stamped by the I/O layer from the authenticated
   * user's avatar row (never a client-sent value, never encoded bytes / a remote URL /
   * the OAuth picture / the local-only image). Undefined/null for bots, guests, anyone with
   * no uploaded avatar → seats fall back to the emoji. A public URL only, so it is
   * safe to include in snapshots + persistence.
   */
  avatarImageUrl?: string | null;
  /** Public level + worn look (Stage 45), stamped by the I/O layer — never client-sent. */
  level?: PublicLevel | null;
}

/** One debited seat in a bankroll poker match (for payout/refund reconciliation). */
export interface PokerEscrowSeat {
  seat: number;
  userId: string;
  amount: number;
}

/**
 * Escrow lifecycle for an ONLINE bankroll poker match (§16 F/G). Undefined on any
 * non-bankroll room. Persisted in the room JSON so a restart can settle/refund
 * without duplicating a debit. `status`:
 *  - 'pending'   → START_GAME accepted, debit transaction in flight (re-entrancy guard);
 *  - 'funded'    → every seat debited; the match is live;
 *  - 'settling'  → payout transaction in flight;
 *  - 'settled'   → final stacks credited (mutually exclusive with 'cancelled');
 *  - 'cancelled' → buy-ins refunded on orphan/teardown (mutually exclusive with 'settled').
 */
/**
 * SERVER-ONLY anti-dumping decision, stamped on an escrow at debit time (Stage 38.0.8).
 * Never in a RoomSnapshot/RoomSummary/message/log — the ONLY public fact derived from it
 * is the boolean `RoomSnapshot.pokerStatsEligible`. It carries no opponent identifier:
 * `rosterDigest` is a one-way hash used solely to reject a confirmation replayed against
 * a different roster. An escrow WITHOUT this field is a legacy (pre-policy) match and
 * keeps the old behaviour: uncapped rebuys, ranked stats.
 */
export interface PokerAntiDumpPolicy {
  version: 1;
  /** Whether this paid match may feed Poker stats/leaderboard/achievements. */
  statsEligible: boolean;
  /** When the decision was taken (ms epoch), for audit only. */
  decidedAt: number;
  /** Order-independent hash of the paying roster this decision belongs to. */
  rosterDigest: string;
}

export interface PokerEscrow {
  matchId: string;
  buyIn: number;
  status: 'pending' | 'funded' | 'settling' | 'settled' | 'cancelled';
  seats: PokerEscrowSeat[];
  /** Stage 38.0.8 anti-dumping marker; absent on legacy (pre-policy) matches. */
  antiDumpPolicy?: PokerAntiDumpPolicy;
}

/** One applied move, as an admin watcher sees it (Stage 48). `seat` null = the server (a deal). */
export interface WatchEntry { seq: number; at: number; seat: number | null; by: 'human' | 'ai' | 'server'; action: unknown; }
export const WATCH_LOG_MAX = 600;

/** Append to the admin watch log (ring buffer). */
export function logWatch(room: ServerRoom, seat: number | null, by: WatchEntry['by'], action: unknown, now = Date.now()): void {
  const seq = (room.watchSeq ?? 0) + 1;
  room.watchSeq = seq;
  const log = room.watchLog ?? (room.watchLog = []);
  log.push({ seq, at: now, seat, by, action });
  if (log.length > WATCH_LOG_MAX) log.splice(0, log.length - WATCH_LOG_MAX);
}

/** The watch-log entries after `afterSeq` (all when 0). */
export function watchLogAfter(room: ServerRoom, afterSeq = 0): WatchEntry[] {
  return (room.watchLog ?? []).filter((e) => e.seq > afterSeq);
}

export interface ServerRoom {
  code: string;
  mode: ServerMode;
  /**
   * Which game this room runs (Stage 8.5). 'king' today; the server resolves a
   * GameDefinition from it (registry). Legacy rooms persisted before this field
   * existed deserialize as 'king' (DEFAULT_GAME_TYPE), so behaviour is unchanged.
   */
  gameType: GameType;
  /** Durak variant ('simple' | 'transfer'); undefined for King. */
  variant?: DurakVariant;
  /** Deberc match target ('small' | 'big'); undefined for King/Durak. */
  matchSize?: DebercMatchSize;
  /** Tarneeb variant ('pairs' | 'solo'); undefined (→ pairs) for other games. */
  tarneebVariant?: TarneebVariant;
  /** Tarneeb match target score (Stage 29.8); undefined (→ 41) for other games / legacy rooms. */
  tarneebTargetScore?: number;
  /** Preferans optional rules (Stage 41.4): misère / распасы; undefined (→ both off) for other games / legacy rooms. */
  preferansRules?: PreferansRuleOptions;
  /** Tarneeb optional rules (Stage 41.5): Kaboot table / No-Trump; undefined (→ both off) for other games / legacy rooms. */
  tarneebRules?: TarneebRuleOptions;
  /** 51 elimination score (Stage 30.15); undefined (→ 510) for other games / legacy rooms. */
  fiftyOneEliminationScore?: number;
  /** Hearts match target (50 | 100); undefined (→ 100) for other games / legacy rooms. */
  heartsTargetScore?: number;
  /** Bot difficulty (Stage 46.0) for every game; undefined (→ 'normal') for legacy rooms. */
  botLevel?: BotLevel;
  /** When the current match was dealt (server ms) — the in-game «time played» clock (47.1). */
  matchStartedAt?: number;
  /**
   * (Stage 48) SERVER-ONLY, in memory: the moves of this room for an admin who WATCHES it
   * (GET /api/admin/live/:code/watch). Never persisted, never in a snapshot / summary.
   */
  watchLog?: WatchEntry[];
  watchSeq?: number;
  /** Poker online bankroll config (§16): host-chosen base blinds, server-derived buy-in
   *  (100 BB), and blind growth (0 = off). Undefined for local/other games/legacy. */
  pokerSmallBlind?: number;
  pokerBigBlind?: number;
  pokerBuyIn?: number;
  pokerBlindGrowth?: number;
  /** Bankroll escrow lifecycle (§16 F/G); undefined until START_GAME debits buy-ins. */
  pokerEscrow?: PokerEscrow;
  /** Stage 37.7.2 (FAIL 5): the persisted escrow was present but MALFORMED. The escrow is
   *  dropped (undefined) but this flag blocks room deletion + drives DB reconciliation, so a
   *  corrupt record never silently loses chips. Cleared once the DB confirms nothing is owed. */
  pokerEscrowCorrupt?: boolean;
  /**
   * (38.0.8.1) SERVER-ONLY: the persisted anti-dumping marker was PRESENT but malformed.
   * The escrow's financial fields are intact, so payout/refund/conservation are unaffected —
   * but the policy fails CLOSED: no new rebuys, stats are treated as unranked, and no new
   * paid match may be funded until this escrow reaches a proven terminal outcome. Never in a
   * RoomSnapshot/RoomSummary/message/log, and it never holds the malformed value itself.
   */
  pokerAntiDumpCorrupt?: boolean;
  /** Stage 37.7.3 (FAIL 5): the bankroll MATCH was terminally CANCELLED on recovery (its
   *  buy-ins were refunded), so the old game state must not continue for real chips. The room
   *  returns to a clean lobby (gameState cleared). */
  pokerMatchCancelled?: boolean;
  /** Stage 37.7.3 (FAIL 5): a room with a CORRUPT durable match that can't be safely settled
   *  is FROZEN — no gameplay/advance/start — and kept for operator review (never partially settled). */
  pokerFrozen?: boolean;
  /** Stage 37.7.12 (FAIL 1): the escrow GENERATION that actually produced `gameState`. Set ONLY after
   *  a successful debit + successful start/restart, cleared whenever the game state is dropped. Every
   *  economy finish path (payout / stats / payout-pending / bootstrap / teardown / orphan protection)
   *  requires `pokerGameMatchId === pokerEscrow.matchId`, so a fresh rematch debit can never be paid
   *  out — or recorded — against the PREVIOUS match's finished state after a crash. SERVER-ONLY:
   *  persisted in the room JSON, never in a snapshot/summary/message, never logged. */
  pokerGameMatchId?: string;
  /** Stage 37.7.9 (FAIL 2): a bankroll match was PAID (money is out) but its stats write then failed
   *  TRANSIENTLY. Persisted + restart-surviving: the settlement sweep retries the STATS write (never
   *  re-pays), and a new paid rematch is blocked until it resolves. Cleared once stats are recorded
   *  (or the durable row already exists / no stats are owed). */
  pokerStatsPending?: boolean;
  /**
   * §17 (Stage 38.0.3C) — the ONLINE between-hands rebuy window. An ABSOLUTE server
   * deadline (epoch ms) minted exactly once when a new `rebuy_window` opens, plus a
   * monotonic revision and the identity it belongs to (matchId + handNumber). Persisted,
   * so a reload/reconnect/rebroadcast cannot extend it and a restart restores the SAME
   * instant. SERVER-ONLY except the deadline, which the client needs for the countdown —
   * `matchId` never leaves the server. Kept SEPARATE from the Stage 37.5 turn timer.
   */
  pokerRebuyDeadlineAt?: number;
  pokerRebuyRevision?: number;
  pokerRebuyMatchId?: string;
  pokerRebuyHand?: number;
  /** Seats with a rebuy debit IN FLIGHT (never persisted). A timeout close, the orphan
   *  scan and teardown must not run past one of these. */
  pokerRebuyInFlight?: Set<number>;
  /**
   * Stage 38.0.5 — the FROZEN identity + starting roster of the online match this
   * room is currently running (non-Poker only). Created ONCE per START_GAME /
   * rematch restart and never recomputed: it is what makes an AI seat takeover
   * after a permanent leave safe (the finish still knows the match started
   * `human_only` and who its starting humans were). SERVER-ONLY: it carries
   * account ids + a match id, so it is persisted in the room JSON but NEVER
   * appears in a RoomSnapshot / RoomSummary / any wire message, and is never logged.
   */
  onlineMatch?: OnlineMatchMeta;
  /** Stage 59 — this room is a tournament table. SERVER-ONLY (persisted, never broadcast). */
  tournament?: RoomTournament;
  members: Map<string, ServerMember>; // keyed by clientId, insertion-ordered
  /** Seat target. King is 3|4; Durak allows 2. */
  playerCount: 2 | 3 | 4 | 5 | 6;
  modeSelectionType: 'fixed' | 'dealer_choice';
  /** Per-turn timer in seconds (0 = off). Host-set in the lobby. */
  turnTimerSec: number;
  started: boolean;
  /**
   * Authoritative, UNREDACTED game state for THIS room's game (King or Durak —
   * Stage 9.5). Never sent to clients as-is; redacted per viewer via the game's
   * definition. King-specific helpers below narrow it by `gameType`.
   */
  gameState: AnyGameState | null;
  /** Private deal audit log (server-only; never broadcast). King-only today. */
  dealLog: DealRecord[];
  /**
   * Server-only join secret. We never store the plaintext password — only a
   * salted hash. Both fields stay out of every snapshot/log. (MVP-strength: see
   * ONLINE_ARCHITECTURE.md — not a substitute for TLS/WSS + auth.)
   */
  passwordSalt: string | null;
  passwordHash: string | null;
  /**
   * Authoritative turn-timer (Stage 37.5). The room owns ONE deadline per timed
   * human turn — the client never runs an independent clock.
   *  - `turnTimerRevision` bumps on each real gameplay transition to a new turn
   *    (never on a connection event / rebroadcast); it is the client's turn identity.
   *  - `turnDeadlineAt` is the epoch-ms room-timer deadline for the current human
   *    turn (null when the room timer is off or no human is on the clock). STABLE
   *    across reconnect/disconnect/rebroadcast — it is minted only when a new turn
   *    begins. Client-visible via RoomTimerInfo.
   *  - `substituteDeadlineAt` is the SERVER-ONLY deadline for auto-substituting a
   *    DISCONNECTED acting human when the room timer is off (epoch ms) or null. Never
   *    sent to clients. All three persist so a restart honours the remaining time.
   */
  turnTimerRevision: number;
  turnDeadlineAt: number | null;
  substituteDeadlineAt: number | null;
  /** Epoch ms; set on create, bumped on each persisted change. */
  createdAt: number;
  updatedAt: number;
  /**
   * Epoch ms when the room became an "orphan" (no connected human members —
   * only bots and/or offline humans), or null while at least one human is
   * connected. An orphan room is auto-deleted after ORPHAN_ROOM_TTL_MS so an
   * abandoned table (lobby OR active game) never lingers. Reset to null the
   * moment a human reconnects/joins. Persisted so restarts honour the timer.
   */
  orphanSince: number | null;
  /**
   * Rematch readiness (Stage 25.9) — the clientIds of seated humans who pressed "Play again"
   * after the game finished. In-memory only (never persisted / snapshotted); cleared on restart,
   * leave, or a fresh game start. Undefined when no rematch is pending.
   */
  rematchReady?: Set<string>;
}

export interface OpResult {
  ok: boolean;
  error?: ErrorCode;
}

const MAX_PLAYERS = 6;

// ---------------------------------------------------------------------------
// Join-secret hashing (salted; plaintext is never stored)
// ---------------------------------------------------------------------------

/**
 * Pluggable join-password hasher (БЕЗ-3). serverCore must stay client-bundle-safe
 * — it is reachable from the browser via the game registry — so it cannot import
 * `node:crypto`. The strong KDF (scrypt) therefore lives server-side in
 * server/roomPassword.ts and is injected into createRoom/addMember/verifyPassword.
 * The default below is the legacy lightweight hash: it keeps pure unit tests (and
 * any client-side call) working, and the scrypt hasher delegates to it when
 * verifying rooms created before the upgrade (tagged-hash routing).
 */
export interface PasswordHasher {
  /** Produce the stored hash for a password under a room salt. */
  hash(salt: string, password: string): string;
  /** Constant-time check of an attempt against a stored hash. */
  verify(salt: string, password: string, storedHash: string): boolean;
}

/** Constant-time string equality — no early-out on first mismatch. Pure JS. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Legacy salted, lightly-stretched hash. MVP strength; kept for back-compat. */
function legacyHashSecret(salt: string, password: string): string {
  let h = `${salt}|${password}`;
  for (let i = 0; i < 1000; i++) h = hashString(`${h}|${salt}`);
  return h;
}

/** Client-safe default hasher (legacy KDF, constant-time compare). */
export const DEFAULT_PASSWORD_HASHER: PasswordHasher = {
  hash: legacyHashSecret,
  verify: (salt, password, storedHash) =>
    constantTimeEqual(legacyHashSecret(salt, password), storedHash),
};

export function roomHasPassword(room: ServerRoom): boolean {
  return room.passwordHash !== null;
}

/** True if the room is open, or the attempt matches the stored hash. */
export function verifyPassword(
  room: ServerRoom, attempt: string | undefined, hasher: PasswordHasher = DEFAULT_PASSWORD_HASHER,
): boolean {
  if (room.passwordHash === null || room.passwordSalt === null) return true; // open room
  if (!attempt) return false;
  return hasher.verify(room.passwordSalt, attempt, room.passwordHash);
}

// ---------------------------------------------------------------------------
// Room lifecycle
// ---------------------------------------------------------------------------

export function createRoom(opts: {
  code: string;
  playerCount: 2 | 3 | 4 | 5 | 6;
  modeSelectionType: 'fixed' | 'dealer_choice';
  host: { clientId: string; reconnectToken: string; name: string; avatar?: string; userId?: string | null };
  /** Which game to host (default King). */
  gameType?: GameType;
  /** Durak variant; ignored for King. */
  variant?: DurakVariant;
  /** Deberc match target ('small' | 'big'); ignored for King/Durak. */
  matchSize?: DebercMatchSize;
  /** Tarneeb variant ('pairs' | 'solo'); ignored for other games. */
  tarneebVariant?: TarneebVariant;
  /** Tarneeb match target score (Stage 29.8); ignored for other games. */
  tarneebTargetScore?: number;
  /** Preferans optional rules (Stage 41.4); ignored for other games. */
  preferansRules?: PreferansRuleOptions;
  /** Tarneeb optional rules (Stage 41.5); ignored for other games. */
  tarneebRules?: TarneebRuleOptions;
  /** 51 elimination score (Stage 30.15); ignored for other games. */
  fiftyOneEliminationScore?: number;
  /** Hearts match target (50 | 100); ignored for other games. */
  heartsTargetScore?: number;
  /** Bot difficulty (Stage 46.0); missing → normal. */
  botLevel?: BotLevel;
  /** Poker online bankroll (§16): base blinds + server-derived buy-in + growth. The
   *  caller (wsHandlers) validates the stakes preset + growth and derives the buy-in. */
  pokerSmallBlind?: number;
  pokerBigBlind?: number;
  pokerBuyIn?: number;
  pokerBlindGrowth?: number;
  /** Optional join password; when set, `salt` must be supplied by the caller. */
  password?: string;
  salt?: string;
  /** Password KDF (default legacy; the server injects scrypt — БЕЗ-3). */
  hasher?: PasswordHasher;
  /** Per-turn timer in seconds (0 = off). */
  turnTimerSec?: number;
  /** Epoch ms for createdAt/updatedAt (injected by the I/O layer). */
  now?: number;
}): ServerRoom {
  const hasPw = typeof opts.password === 'string' && opts.password.length > 0;
  const salt = opts.salt ?? '';
  const hasher = opts.hasher ?? DEFAULT_PASSWORD_HASHER;
  const now = opts.now ?? 0;
  const room: ServerRoom = {
    code: opts.code,
    mode: 'server_authoritative',
    gameType: opts.gameType ?? DEFAULT_GAME_TYPE,
    variant: opts.variant,
    matchSize: opts.matchSize,
    tarneebVariant: opts.tarneebVariant,
    tarneebTargetScore: opts.tarneebTargetScore,
    preferansRules: opts.preferansRules,
    tarneebRules: opts.tarneebRules,
    fiftyOneEliminationScore: opts.fiftyOneEliminationScore,
    ...(opts.heartsTargetScore != null ? { heartsTargetScore: opts.heartsTargetScore } : {}),
    ...(opts.botLevel && opts.botLevel !== 'normal' ? { botLevel: opts.botLevel } : {}),
    pokerSmallBlind: opts.pokerSmallBlind,
    pokerBigBlind: opts.pokerBigBlind,
    pokerBuyIn: opts.pokerBuyIn,
    pokerBlindGrowth: opts.pokerBlindGrowth,
    members: new Map(),
    playerCount: opts.playerCount,
    modeSelectionType: opts.modeSelectionType,
    turnTimerSec: normalizeTimer(opts.turnTimerSec),
    started: false,
    gameState: null,
    dealLog: [],
    passwordSalt: hasPw ? salt : null,
    passwordHash: hasPw ? hasher.hash(salt, opts.password!) : null,
    turnTimerRevision: 0,
    turnDeadlineAt: null,
    substituteDeadlineAt: null,
    createdAt: now,
    updatedAt: now,
    orphanSince: null, // the host is connected at creation → not an orphan
  };
  room.members.set(opts.host.clientId, {
    clientId: opts.host.clientId,
    reconnectToken: opts.host.reconnectToken,
    name: opts.host.name,
    role: 'player',
    seatIndex: null,
    isHost: true,
    connected: true,
    type: 'human',
    avatar: sanitizeAvatar(opts.host.avatar, opts.host.name),
    // Stage 37.7.3 (FAIL 7): the host's authoritative account id is stamped ATOMICALLY at
    // room creation when supplied (bankroll Poker), never relying on a later attachIdentity.
    userId: opts.host.userId ?? null,
  });
  assignSeats(room);
  return room;
}

export function activePlayers(room: ServerRoom): ServerMember[] {
  return [...room.members.values()].filter((m) => m.role === 'player');
}

/** Max player seats for the room — the game's catalog maxPlayers, capped (Stage 9.10). */
export function roomCapacity(room: ServerRoom): number {
  const max = getGameCatalogEntry(room.gameType ?? DEFAULT_GAME_TYPE)?.maxPlayers ?? room.playerCount;
  return Math.min(max, MAX_PLAYERS);
}

/** Re-numbers player seats by insertion order (spectators get null). */
export function assignSeats(room: ServerRoom): void {
  let seat = 0;
  for (const m of room.members.values()) {
    m.seatIndex = m.role === 'player' ? seat++ : null;
  }
}

/** Allowed per-turn timer values (seconds); anything else falls back to 0 (off). */
export function normalizeTimer(sec: unknown): number {
  return sec === 30 || sec === 60 || sec === 90 ? sec : 0;
}

/** Host-only: set the per-turn timer before the game starts. */
export function setTimer(room: ServerRoom, hostClientId: string, turnTimerSec: number): OpResult {
  if (!room.members.get(hostClientId)?.isHost) return { ok: false, error: 'NOT_HOST' };
  if (room.started) return { ok: false, error: 'GAME_ALREADY_STARTED' };
  room.turnTimerSec = normalizeTimer(turnTimerSec);
  return { ok: true };
}

export function addMember(
  room: ServerRoom,
  member: { clientId: string; reconnectToken: string; name: string; role?: SeatRole; password?: string; avatar?: string; userId?: string | null },
  hasher: PasswordHasher = DEFAULT_PASSWORD_HASHER,
): OpResult {
  // Protected rooms require the correct password before anything else.
  if (!verifyPassword(room, member.password, hasher)) {
    return { ok: false, error: 'BAD_PASSWORD' };
  }
  // New players can't join a game in progress (existing members RECONNECT).
  if (room.started) {
    return { ok: false, error: 'GAME_ALREADY_STARTED' };
  }
  const role: SeatRole = member.role === 'spectator' ? 'spectator' : 'player';
  // Bankroll poker (§16, 37.7.2 FAIL 2): a PLAYER seat requires a resolved non-guest
  // account (the caller passes the authoritative userId; guests/anon → null), and one
  // account can hold at most one player seat. Guests may still SPECTATE (no private cards).
  const isBankroll = room.gameType === 'poker' && typeof room.pokerBuyIn === 'number' && room.pokerBuyIn > 0;
  if (isBankroll && role === 'player') {
    if (!member.userId) return { ok: false, error: 'NOT_SIGNED_IN' };
    if ([...room.members.values()].some((m) => m.role === 'player' && m.userId === member.userId)) {
      return { ok: false, error: 'NOT_SIGNED_IN' }; // this account already holds a player seat
    }
  }
  // A room is full at the game's catalog maxPlayers (Stage 9.10), capped by MAX_PLAYERS.
  if (role === 'player' && activePlayers(room).length >= roomCapacity(room)) {
    return { ok: false, error: 'ROOM_FULL' };
  }
  if ([...room.members.values()].some((m) => m.name === member.name)) {
    return { ok: false, error: 'NAME_TAKEN' };
  }
  room.members.set(member.clientId, {
    clientId: member.clientId,
    reconnectToken: member.reconnectToken,
    name: member.name,
    role,
    seatIndex: null,
    isHost: false,
    connected: true,
    type: 'human',
    avatar: sanitizeAvatar(member.avatar, member.name),
    // Stage 37.7.2: the authoritative account id is stamped ATOMICALLY at join for a
    // bankroll seat (not via a later attachIdentity), so the escrow identity is fixed.
    userId: member.userId ?? null,
  });
  assignSeats(room);
  return { ok: true };
}

/**
 * Host-only: add a server-side AI bot to a free player seat BEFORE the game
 * starts. The bot occupies a seat like a normal player (assigned in order) but
 * has no socket and is marked `type: 'ai'`. Its `reconnectToken` is never sent
 * to any client (bots receive no WELCOME), so it cannot be hijacked. The caller
 * supplies a fresh clientId/reconnectToken (the pure core has no UUID source).
 */
export function addBot(
  room: ServerRoom,
  hostClientId: string,
  ids: { clientId: string; reconnectToken: string },
): OpResult & { bot?: ServerMember } {
  if (!room.members.get(hostClientId)?.isHost) return { ok: false, error: 'NOT_HOST' };
  if (room.started) return { ok: false, error: 'GAME_ALREADY_STARTED' };
  if (activePlayers(room).length >= roomCapacity(room)) {
    return { ok: false, error: 'ROOM_FULL' };
  }
  // A deterministic, varied identity (name + avatar), deduped against the current
  // members so a room never shows two identical bot names/avatars while the pools
  // allow. Assigned ONCE and stored on the member → reconnect/restore never rerolls
  // it (Stage 13.6). The seed is stable per (room, gameType); the index is the
  // bot's ordinal. Bots stay explicitly AI via the " AI" name suffix + lobby badge.
  const members = [...room.members.values()];
  const takenNames = new Set(members.map((m) => m.name));
  const takenAvatars = new Set(members.map((m) => m.avatar));
  const botOrdinal = members.filter((m) => m.type === 'ai').length;
  const seed = `${room.code}:${room.gameType ?? DEFAULT_GAME_TYPE}`;
  const identity = nextBotIdentity(seed, botOrdinal, takenNames, takenAvatars);
  const bot: ServerMember = {
    clientId: ids.clientId,
    reconnectToken: ids.reconnectToken,
    name: identity.name,
    role: 'player',
    seatIndex: null,
    isHost: false,
    connected: true, // bots are always "present"
    type: 'ai',
    avatar: identity.avatar,
    userId: null, // bots have no account → never written to user_stats
  };
  room.members.set(bot.clientId, bot);
  assignSeats(room);
  return { ok: true, bot };
}

/**
 * Resume a seat by its stored reconnect credential. `ServerMember.reconnectToken`
 * holds the value AT REST — the server persists a one-way hash (БЕЗ-4), so the
 * caller passes the hashed presented token (see server/reconnectToken.ts); the
 * plaintext never lives on the member. Compared in constant time to avoid a
 * timing oracle on the stored hash.
 */
export function reconnectMember(room: ServerRoom, reconnectToken: string): ServerMember | null {
  const member = [...room.members.values()].find((m) => constantTimeEqual(m.reconnectToken, reconnectToken));
  if (!member) return null;
  if (member.type === 'ai') return null; // bots have no client and never reconnect
  member.connected = true;
  return member;
}

export function markDisconnected(room: ServerRoom, clientId: string): void {
  const m = room.members.get(clientId);
  if (m) m.connected = false;
}

/**
 * Stage 36.0 — server-authoritative cross-device reclaim. Finds the HUMAN member
 * whose account matches `userId` (resolved server-side from the session cookie —
 * NEVER a client-supplied value), so a signed-in player can resume their OWN seat
 * from a different device even without the original reconnect token. A blank /
 * null userId never matches (guests can't reclaim each other's seats), and bots are
 * never reclaimable. Marks the member connected and returns it; the caller mints a
 * fresh reconnect token for the new device (invalidating the old one).
 */
export function reclaimMemberByUserId(room: ServerRoom, userId: string | null | undefined): ServerMember | null {
  if (!userId) return null;
  const member = [...room.members.values()].find((m) => m.type === 'human' && m.userId === userId);
  if (!member) return null;
  member.connected = true;
  return member;
}

/** A privacy-safe pointer to a room the caller has a seat in — enough to render a
 *  "resume your game?" card (code, game, lobby/in-game, seat COUNT, last activity),
 *  but NEVER any hand, game state, reconnect token, or another player's identity. */
export interface UserRoomRef {
  code: string;
  gameType: GameType;
  started: boolean;
  /** Number of seated members (humans + bots) — a count only, no names/identities. */
  players: number;
  /** Room's last-activity epoch ms (for a relative "updated Ns ago" label). */
  updatedAt: number;
}

/**
 * Stage 36.0 — the rooms where `userId` holds a human seat, for cross-device
 * discovery ("you have a game in progress, rejoin?"). Privacy-safe: only the code
 * + game type + started flag, never tokens, hands, or other players' identities.
 * A blank / null userId returns []. Server-side only; matched on the authoritative
 * userId, never on any client-claimed identity.
 */
export function findUserRoomCodes(
  rooms: Iterable<ServerRoom>, userId: string | null | undefined,
): UserRoomRef[] {
  if (!userId) return [];
  const out: UserRoomRef[] = [];
  for (const room of rooms) {
    if ([...room.members.values()].some((m) => m.type === 'human' && m.userId === userId)) {
      out.push({
        code: room.code,
        gameType: room.gameType ?? DEFAULT_GAME_TYPE,
        started: room.started,
        players: room.members.size,
        updatedAt: room.updatedAt,
      });
    }
  }
  return out;
}

/** True when at least one HUMAN member currently has a live connection. */
export function hasConnectedHuman(room: ServerRoom): boolean {
  return [...room.members.values()].some((m) => m.type === 'human' && m.connected);
}

/**
 * Updates the room's orphan timer after any membership/connection change.
 * Sets `orphanSince` to `now` the moment the last connected human leaves, keeps
 * the original timestamp while it stays orphaned, and clears it when a human
 * (re)connects. Call after join/reconnect/disconnect/remove and on restore.
 */
export function recomputeOrphan(room: ServerRoom, now: number): void {
  if (hasConnectedHuman(room)) {
    room.orphanSince = null;
  } else if (room.orphanSince == null) {
    room.orphanSince = now;
  }
}

/**
 * The auto-action delay (ms) for the CURRENT acting member, or null to wait
 * indefinitely. Encodes the precedence rule (ONLINE_ARCHITECTURE.md):
 *   • bot / public screens → handled elsewhere (returns null here);
 *   • connected human + room timer on → the room timer;
 *   • connected human, no timer → null (wait for them);
 *   • DISCONNECTED human → substitute after `substituteMs`, or the room timer if
 *     it is enabled AND shorter (players agreed to that timer).
 * Pure: the caller supplies `substituteMs`.
 */
export function substituteDelayMs(
  member: ServerMember | null,
  room: ServerRoom,
  substituteMs: number,
): number | null {
  if (!member || member.type !== 'human') return null;
  const timerMs = room.turnTimerSec > 0 ? room.turnTimerSec * 1000 : null;
  if (!member.connected) {
    return timerMs != null ? Math.min(timerMs, substituteMs) : substituteMs;
  }
  return timerMs; // connected: the room timer, or null (wait)
}

/**
 * The client-visible authoritative timer info (Stage 37.5). Exposes ONLY the room
 * turn-timer deadline + its revision + the server clock (for skew correction) — never
 * the server-only substitute deadline, and never any card/token/user data. `serverNow`
 * is supplied by the I/O layer (so this stays pure/testable).
 */
export function roomTimerInfo(room: ServerRoom, serverNow: number): RoomTimerInfo {
  return {
    deadlineAt: room.turnDeadlineAt ?? null,
    revision: room.turnTimerRevision ?? 0,
    serverNow,
  };
}

/**
 * Mint a FRESH authoritative deadline for the turn that just began (Stage 37.5). Called
 * ONLY after a real gameplay transition — bumps the turn revision, clears any pending
 * substitute, and sets `turnDeadlineAt` when a HUMAN is on a timer-enabled table (else
 * null: timer off / bot / public screen). Mutates the room; `now` is injected so it is
 * deterministic. Connection events must NOT call this (that is what keeps the deadline
 * stable across reload/reconnect).
 */
export function beginTurnDeadline(room: ServerRoom, now: number): void {
  room.turnTimerRevision = (room.turnTimerRevision ?? 0) + 1;
  room.substituteDeadlineAt = null;
  const acting = actingMember(room);
  room.turnDeadlineAt = acting && acting.type === 'human' && room.turnTimerSec > 0
    ? now + room.turnTimerSec * 1000
    : null;
}

/**
 * The ABSOLUTE epoch-ms time the current HUMAN turn should auto-resolve, or null (no
 * auto-action — not a human turn, or a connected human with the timer off). Applies the
 * precedence rule and manages the SERVER-ONLY substitute deadline:
 *   • room timer on  → the stored room deadline (governs; substitute cleared);
 *   • timer off + connected → null (wait for them; substitute cleared);
 *   • timer off + disconnected → a substitute deadline that STARTS on the first call
 *     after the disconnect and stays STABLE across later calls (a rebroadcast never
 *     restarts it); a reconnect (connected again) cancels it.
 * Mutates `room.substituteDeadlineAt`. `substituteMs` is injected for determinism.
 */
export function resolveHumanFireAt(room: ServerRoom, now: number, substituteMs: number): number | null {
  const acting = actingMember(room);
  if (!acting || acting.type !== 'human') { room.substituteDeadlineAt = null; return null; }
  if (room.turnDeadlineAt != null) { room.substituteDeadlineAt = null; return room.turnDeadlineAt; }
  if (acting.connected) { room.substituteDeadlineAt = null; return null; }
  if (room.substituteDeadlineAt == null) room.substituteDeadlineAt = now + substituteMs;
  return room.substituteDeadlineAt;
}

/**
 * Host-only kick of another member BEFORE the game starts. Validates the
 * request (host, lobby-only, real target, not self) and removes the target,
 * which re-numbers seats. The removed member's reconnectToken leaves with it, so
 * a kicked client can no longer RECONNECT. Returns the removed member on success.
 */
export function kickMember(
  room: ServerRoom,
  hostClientId: string,
  targetClientId: string,
): OpResult & { removed?: ServerMember } {
  const host = room.members.get(hostClientId);
  if (!host?.isHost) return { ok: false, error: 'NOT_HOST' };
  if (room.started) return { ok: false, error: 'ILLEGAL_ACTION' };       // lobby only
  if (targetClientId === hostClientId) return { ok: false, error: 'ILLEGAL_ACTION' }; // use Leave for self
  const target = room.members.get(targetClientId);
  if (!target) return { ok: false, error: 'BAD_MESSAGE' };               // unknown target
  removeMember(room, targetClientId);                                    // re-numbers seats
  return { ok: true, removed: target };
}

/** Removes a member; promotes a new host if needed. Returns true if the room is now empty. */
export function removeMember(room: ServerRoom, clientId: string): { empty: boolean } {
  const wasHost = room.members.get(clientId)?.isHost ?? false;
  room.members.delete(clientId);
  if (room.members.size === 0) return { empty: true };
  if (wasHost) {
    const next = room.members.values().next().value;
    if (next) next.isHost = true;
  }
  assignSeats(room);
  return { empty: false };
}

// ---------------------------------------------------------------------------
// Frozen online-match identity + irreversible seat takeover (Stage 38.0.5)
// ---------------------------------------------------------------------------

/**
 * Freeze the identity + starting roster of the match that just started. Called by
 * the I/O layer immediately after a SUCCESSFUL `startGame` / `restartGame` for an
 * ONLINE non-Poker room (a rematch is a NEW match and gets a NEW id). Poker is out
 * of scope — its economy already owns a durable match record (`pokerEscrow.matchId`).
 *
 * Pure: the caller supplies the id (no UUID source here) and the clock. Returns the
 * frozen metadata, or null when this room is not eligible.
 */
export function freezeOnlineMatch(room: ServerRoom, matchId: string, now: number): OnlineMatchMeta | null {
  if (room.gameType === 'poker') return null;
  if (!room.started || !room.gameState) return null;
  const seats: OnlineMatchSeat[] = [];
  for (const m of room.members.values()) {
    if (m.role !== 'player' || m.seatIndex == null) continue;
    seats.push({
      seat: m.seatIndex,
      type: m.type,
      // A bot NEVER carries an account, whatever the member happens to hold.
      userId: m.type === 'human' ? (m.userId ?? null) : null,
    });
  }
  if (seats.length < 2) return null;
  room.onlineMatch = buildOnlineMatchMeta({
    matchId, gameType: room.gameType ?? DEFAULT_GAME_TYPE, roomCode: room.code, startedAt: now, seats,
  });
  return room.onlineMatch;
}

/** Why a permanent leave cannot be accepted for this connection/room. */
export type PermanentLeaveRefusal =
  | 'not_started'          // lobby — use the lobby leave (no loss, no bot)
  | 'unsupported_game'     // Poker is deliberately out of scope
  | 'not_a_member'         // stale/duplicate request: this clientId is gone
  | 'not_seated'           // spectator — no seat to take over, no result to forfeit
  | 'not_human'            // a bot seat can never "leave"
  | 'already_finished';    // the match is over — its result is already decided

export interface PermanentLeavePlan {
  ok: boolean;
  refusal?: PermanentLeaveRefusal;
  member?: ServerMember;
  seatIndex?: number;
  /** The seat's authoritative account id (null for a guest) — from the MEMBER, never a client value. */
  userId?: string | null;
}

/**
 * Validate a permanent-leave intent against the authoritative room. Everything is
 * DERIVED here (seat, account, member) — the wire message carries no payload at all.
 * Pure + side-effect free, so the orchestrator can check it twice (before and after
 * awaiting the durable write) without any risk of a partial transition.
 */
export function planPermanentLeave(room: ServerRoom, clientId: string): PermanentLeavePlan {
  if ((room.gameType ?? DEFAULT_GAME_TYPE) === 'poker') return { ok: false, refusal: 'unsupported_game' };
  if (!room.started || !room.gameState) return { ok: false, refusal: 'not_started' };
  const member = room.members.get(clientId);
  if (!member) return { ok: false, refusal: 'not_a_member' };
  if (member.type !== 'human') return { ok: false, refusal: 'not_human' };
  if (member.role !== 'player' || member.seatIndex == null) return { ok: false, refusal: 'not_seated' };
  // A FINISHED match already has its result. Forfeiting now would either be a no-op or a
  // second outcome for the same seat, and taking the seat over would be pointless — the
  // rematch/leave paths own a finished table. (The durable gate refuses it too, but the
  // room-level check keeps a finish racing a leave from producing a needless AI seat.)
  if (isRoomFinished(room)) return { ok: false, refusal: 'already_finished' };
  return { ok: true, member, seatIndex: member.seatIndex, userId: member.userId ?? null };
}

/** True when at least one HUMAN member other than `clientId` still holds a seat or spectates. */
export function hasOtherHuman(room: ServerRoom, clientId: string): boolean {
  return [...room.members.values()].some((m) => m.type === 'human' && m.clientId !== clientId);
}

/**
 * Why a POST-COMMIT identity teardown cannot proceed (Stage 38.0.5.1).
 *
 * These are deliberately NOT the `PermanentLeaveRefusal` values: once the durable
 * forfeit is committed, the *gameplay* preconditions (started / not finished) are no
 * longer relevant — only the IDENTITY has to still be the one we forfeited.
 *  - `not_a_member` is a SUCCESS in disguise: the identity is already gone, so there is
 *    nothing left to annul;
 *  - every other value means this clientId now points at somebody else's seat, so the
 *    teardown fails CLOSED rather than destroying an innocent member.
 */
export type PermanentLeaveTakeoverRefusal =
  | 'not_a_member'
  | 'not_human'
  | 'not_seated'
  | 'seat_changed'
  | 'account_changed';

export interface PermanentLeaveTakeoverPlan {
  ok: boolean;
  refusal?: PermanentLeaveTakeoverRefusal;
  member?: ServerMember;
  seatIndex?: number;
}

/**
 * Validate a POST-COMMIT seat teardown (Stage 38.0.5.1). Pure.
 *
 * The pre-commit `planPermanentLeave` requires an ACTIVE match, because nothing may be
 * charged against a table that is already decided. AFTER the durable loss is committed
 * that check must NOT be repeated: a finish landing in the DB-await window would
 * otherwise leave a live member, a live reconnect token and a reclaimable seat behind
 * an ACK that promised the exact opposite. So this variant checks IDENTITY only —
 * the same clientId, still human, still seated, still on the SAME seat and the SAME
 * account we just forfeited.
 */
export function planPermanentLeaveTakeover(
  room: ServerRoom,
  clientId: string,
  expected: { seatIndex: number; userId: string | null },
): PermanentLeaveTakeoverPlan {
  const member = room.members.get(clientId);
  if (!member) return { ok: false, refusal: 'not_a_member' };
  if (member.type !== 'human') return { ok: false, refusal: 'not_human' };
  if (member.role !== 'player' || member.seatIndex == null) return { ok: false, refusal: 'not_seated' };
  if (member.seatIndex !== expected.seatIndex) return { ok: false, refusal: 'seat_changed' };
  if ((member.userId ?? null) !== (expected.userId ?? null)) return { ok: false, refusal: 'account_changed' };
  return { ok: true, member, seatIndex: member.seatIndex };
}

export interface SeatTakeoverResult {
  ok: boolean;
  refusal?: PermanentLeaveRefusal | PermanentLeaveTakeoverRefusal;
  bot?: ServerMember;
  seatIndex?: number;
  /** True when the host badge moved to another HUMAN member (never to a bot). */
  hostTransferred?: boolean;
}

/**
 * IRREVERSIBLY replace a seated human with a server-side AI on the SAME seat.
 *
 * This is deliberately NOT `removeMember` + `assignSeats`: re-numbering seats would
 * repoint every remaining member at a different `player-<n>` than the live game state
 * uses, silently corrupting turn order, dealer, teams and contracts mid-match. Instead
 * the member entry is REPLACED IN PLACE (same map position, same `seatIndex`), so:
 *  - no seat is re-numbered and no `playerId` changes;
 *  - the authoritative `gameState` is not touched at all (no restart, no re-deal);
 *  - the departing member — and therefore its reconnect-token hash and its `userId` —
 *    is GONE, so its old token can no longer `RECONNECT`, its account can no longer
 *    `RECLAIM_ROOM`, and `FIND_MY_ROOMS` no longer lists this room for it;
 *  - the replacement bot gets a FRESH server-generated clientId + token hash, an
 *    obviously-AI name/avatar, `userId: null` (it can never inherit the account, so
 *    no post-leave telemetry/achievement can attribute to the departed human).
 *
 * Host continuity: if the leaver was the host, the badge moves to the first remaining
 * HUMAN member — never to a bot. Pure: the caller supplies the fresh ids.
 */
export function takeoverSeatWithAi(
  room: ServerRoom,
  clientId: string,
  ids: { clientId: string; reconnectToken: string },
): SeatTakeoverResult {
  const plan = planPermanentLeave(room, clientId);
  if (!plan.ok || !plan.member || plan.seatIndex == null) return { ok: false, refusal: plan.refusal };
  return applySeatTakeover(room, clientId, plan.member, plan.seatIndex, ids);
}

/**
 * The POST-COMMIT twin of `takeoverSeatWithAi` (Stage 38.0.5.1): the SAME irreversible
 * in-place replacement, gated on IDENTITY only (`planPermanentLeaveTakeover`) instead of
 * on active gameplay. Used after the durable forfeit committed, so a match that finished
 * during the DB await can no longer strand a live member + reconnect token.
 */
export function takeoverSeatAfterForfeit(
  room: ServerRoom,
  clientId: string,
  ids: { clientId: string; reconnectToken: string },
  expected: { seatIndex: number; userId: string | null },
): SeatTakeoverResult {
  const plan = planPermanentLeaveTakeover(room, clientId, expected);
  if (!plan.ok || !plan.member || plan.seatIndex == null) return { ok: false, refusal: plan.refusal };
  return applySeatTakeover(room, clientId, plan.member, plan.seatIndex, ids);
}

/**
 * (Stage 53) After a committed permanent leave, games that support it take the seat
 * OUT of the match instead of letting the replacement bot play it on. Today only 51:
 * the seat is eliminated, and with one seat left standing the match is won. The
 * placeholder bot keeps the seat number (no re-numbering) but is never on the clock.
 * `turnMoved` = the departed seat was the one to act, so the next seat starts a new turn.
 */
export function resignForfeitedSeat(room: ServerRoom, seatIndex: number): { applied: boolean; turnMoved: boolean } {
  if (room.gameType !== 'fifty-one' || !room.gameState) return { applied: false, turnMoved: false };
  const def = getGameDefinition('fifty-one');
  if (!def) return { applied: false, turnMoved: false };
  const state = room.gameState as FiftyOneState;
  const next = def.reducer(state, { type: 'RESIGN', seat: seatIndex }) as FiftyOneState | null;
  if (!next || next === state) return { applied: false, turnMoved: false };
  room.gameState = next;
  return { applied: true, turnMoved: next.phase === 'playing' && next.currentSeat !== state.currentSeat };
}

/** The shared, already-validated replacement. Never re-validates — both callers did. */
function applySeatTakeover(
  room: ServerRoom,
  clientId: string,
  leaver: ServerMember,
  seatIndex: number,
  ids: { clientId: string; reconnectToken: string },
): SeatTakeoverResult {
  // A deterministic, obviously-AI identity, deduped against everyone who STAYS (the
  // departing member's own name/avatar is therefore free to be reused).
  const staying = [...room.members.values()].filter((m) => m.clientId !== clientId);
  const takenNames = new Set(staying.map((m) => m.name));
  const takenAvatars = new Set(staying.map((m) => m.avatar));
  const botOrdinal = staying.filter((m) => m.type === 'ai').length;
  const seed = `${room.code}:${room.gameType ?? DEFAULT_GAME_TYPE}`;
  const identity = nextBotIdentity(seed, botOrdinal, takenNames, takenAvatars);

  const bot: ServerMember = {
    clientId: ids.clientId,
    reconnectToken: ids.reconnectToken,
    name: identity.name,
    role: 'player',
    seatIndex,                   // the SAME seat — never re-numbered
    isHost: false,               // a bot is never the host
    connected: true,             // bots are always "present"
    type: 'ai',
    avatar: identity.avatar,
    userId: null,                // never inherits the departed account
  };

  // Replace at the SAME map position so insertion order (and anything derived from
  // it, such as host promotion order) is unchanged.
  const entries = [...room.members.entries()];
  const at = entries.findIndex(([key]) => key === clientId);
  if (at < 0) return { ok: false, refusal: 'not_a_member' };
  entries[at] = [bot.clientId, bot];
  room.members = new Map(entries);

  let hostTransferred = false;
  if (leaver.isHost) {
    const nextHuman = [...room.members.values()].find((m) => m.type === 'human');
    if (nextHuman) { nextHuman.isHost = true; hostTransferred = true; }
  }
  // Rematch readiness is per-clientId; the departed consent must not linger.
  removeRematchReady(room, clientId);
  return { ok: true, bot, seatIndex, hostTransferred };
}

// ---------------------------------------------------------------------------
// Game lifecycle (server owns the reducer + the deal)
// ---------------------------------------------------------------------------

/**
 * Host-triggered start: the server builds the initial deal via the reducer
 * using a server-generated seed, then records the deal metadata.
 */
export function startGame(room: ServerRoom, deal: DealContext = {}): OpResult {
  if (room.started) return { ok: false, error: 'ILLEGAL_ACTION' };
  // Start once the seated players are within the game's catalog range (Stage 9.10).
  // King: 3–4, Durak: 2–6. The room caps at maxPlayers; the host may start early.
  const entry = getGameCatalogEntry(room.gameType ?? DEFAULT_GAME_TYPE);
  const count = activePlayers(room).length;
  if (!entry || count < entry.minPlayers || count > entry.maxPlayers) {
    return { ok: false, error: 'ILLEGAL_ACTION' };
  }
  // Resolve the game's definition (Stage 8.5). Unknown game → fail gracefully.
  // For King this is `gameReducer`/`buildStartAction`, so behaviour is identical.
  const def = getGameDefinition(room.gameType ?? DEFAULT_GAME_TYPE);
  if (!def) return { ok: false, error: 'ILLEGAL_ACTION' };
  // The deal (shuffle + first-dealer pick) happens here, server-side, under a
  // recorded seed so the round is reproducible/auditable.
  const seed = deal.seed ?? randomSeed();
  room.gameState = def.reducer(null, def.buildStartAction(snapshot(room)), { rng: makeRng(seed) });
  room.started = true;
  room.matchStartedAt = deal.now ?? Date.now(); // the «time played» clock (47.1)
  recordDeal(room, seed, deal.now ?? 0);
  logWatch(room, null, 'server', { type: 'DEAL' }, deal.now ?? Date.now());
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Rematch / "Play again" for an online room (Stage 25.9)
//
// After a game finishes, seated humans can restart the SAME game (same gameType/options/
// members/seats) in the SAME room. All state is in-memory on the room; nothing is persisted.
// ---------------------------------------------------------------------------

/** Is the room's game over (so a rematch may be offered)? Routes through the game definition. */
export function isRoomFinished(room: ServerRoom): boolean {
  if (!room.started || !room.gameState) return false;
  const def = getGameDefinition(room.gameType ?? DEFAULT_GAME_TYPE);
  return !!def && def.isFinished(room.gameState as never);
}

/** Connected human players — the members whose consent a rematch needs (bots are always ready). */
export function rematchHumans(room: ServerRoom): ServerMember[] {
  return activePlayers(room).filter((m) => m.type === 'human' && m.connected);
}

/** Mark a member ready for a rematch (only seated players; ignored otherwise). */
export function markRematchReady(room: ServerRoom, clientId: string): void {
  const m = room.members.get(clientId);
  if (!m || m.role !== 'player' || m.type !== 'human') return;
  (room.rematchReady ??= new Set()).add(clientId);
}

/** Drop a member's rematch readiness (on leave/decline). */
export function removeRematchReady(room: ServerRoom, clientId: string): void {
  room.rematchReady?.delete(clientId);
}

/** Forget any pending rematch (on restart / new game / reset). */
export function clearRematch(room: ServerRoom): void {
  room.rematchReady = undefined;
}

/** Public rematch snapshot for REMATCH_STATE — ready clientIds (still-connected humans) + needed. */
export function rematchStateOf(room: ServerRoom): { ready: string[]; needed: number } {
  const humanIds = new Set(rematchHumans(room).map((m) => m.clientId));
  const ready = [...(room.rematchReady ?? [])].filter((id) => humanIds.has(id));
  return { ready, needed: humanIds.size };
}

/** True once every connected human has pressed ready (and there is at least one). */
export function allHumansReady(room: ServerRoom): boolean {
  const { ready, needed } = rematchStateOf(room);
  return needed > 0 && ready.length >= needed;
}

/**
 * Restart the SAME game in the SAME room after it finished: reset to a fresh deal keeping the
 * members/seats/gameType/options. Fails unless the current game is actually finished.
 */
export function restartGame(room: ServerRoom, deal: DealContext = {}): OpResult {
  if (!isRoomFinished(room)) return { ok: false, error: 'ILLEGAL_ACTION' };
  clearRematch(room);
  room.started = false;
  room.gameState = null;
  return startGame(room, deal);
}

/**
 * Applies a client's ACTION_REQUEST. Authorises the sender (right actor for the
 * action), then runs the reducer. The reducer returns the SAME reference for an
 * illegal move, which we detect and reject without mutating.
 *
 * `deal.seed` is threaded into the reducer ONLY when supplied — it is optional and
 * backward-compatible, so the existing WS call (no seed) runs the reducer exactly
 * as before for every released game (King/Durak/Deberc/Tarneeb/Preferans player
 * actions consume no rng, so their online path is byte-identical). The seam exists
 * for a game whose player action can invoke the rng mid-turn — 51's DRAW_FROM_DECK
 * reshuffles the discard when the draw pile empties (§5); passing a server seed
 * keeps that reshuffle reproducible/auditable instead of falling back to
 * Math.random. 51 is not yet hostable online (CREATE_ROOM rejects it), so this is
 * exercised by serverCore readiness tests only (Stage 30.4).
 */
export function applyActionRequest(
  room: ServerRoom,
  clientId: string,
  action: AnyGameAction,
  deal: DealContext = {},
): OpResult {
  const state = room.gameState;
  if (!state) return { ok: false, error: 'ILLEGAL_ACTION' };
  const gameType = room.gameType ?? DEFAULT_GAME_TYPE;
  const def = getGameDefinition(gameType);
  if (!def) return { ok: false, error: 'ILLEGAL_ACTION' };
  const seat = room.members.get(clientId)?.seatIndex ?? null;

  // Poker: the action is UNTRUSTED WebSocket JSON — validate its shape at the boundary
  // BEFORE reading any field, so a null / string / array / malformed payload can never
  // dereference or throw. Anything not a well-formed PokerAction is rejected safely.
  if (gameType === 'poker' && !isPokerAction(action)) {
    return { ok: false, error: 'ILLEGAL_ACTION' };
  }
  // Hearts: the same boundary check — only a well-formed PASS_CARDS / PLAY_CARD gets in.
  if (gameType === 'hearts' && !isHeartsAction(action)) {
    return { ok: false, error: 'ILLEGAL_ACTION' };
  }

  // Lifecycle actions (match creation / between-hands advance) are SERVER-driven only
  // (startGame / autoAdvance) — a client ACTION_REQUEST must NEVER trigger them, even
  // from the acting seat, or an actor could reset/replace a live authoritative state.
  // Poker's lifecycle actions are START_GAME / START_NEXT_HAND; no released game routes
  // either through a client action, so rejecting them here is safe for every game. The
  // read is null-safe so a malformed non-poker payload also cannot throw here.
  const actionType = (action && typeof action === 'object') ? (action as { type?: string }).type : undefined;
  // (Stage 53) 51's RESIGN is driven by the permanent-leave flow only — a client could
  // otherwise knock any seat out of the match.
  if (actionType === 'START_GAME' || actionType === 'START_NEXT_HAND' || actionType === 'RESIGN') {
    return { ok: false, error: 'ILLEGAL_ACTION' };
  }

  // Authorise the sender. King keeps its EXACT rule (1:1); any other game allows
  // only the player whose turn it is (the reducer enforces the rest of legality).
  const authorized = gameType === 'king'
    ? authorizeAction(state as GameState, action as GameAction, seat)
    : seat != null && def.getActingPlayerId(state) === seatToPlayerId(seat);
  if (!authorized) return { ok: false, error: 'NOT_YOUR_TURN' };

  // Only pass a reducer context when a seed was supplied, so the no-seed WS path
  // stays identical to `def.reducer(state, action)` for the released games.
  const next = deal.seed != null
    ? def.reducer(state, action, { rng: makeRng(deal.seed) })
    : def.reducer(state, action);
  if (next === state) return { ok: false, error: 'ILLEGAL_ACTION' };
  room.gameState = next;
  logWatch(room, seat, room.members.get(clientId)?.type === 'ai' ? 'ai' : 'human', action);

  // King-only: backfill the chosen mode onto the current round's deal record (DC).
  if (gameType === 'king' && (action as GameAction).type === 'CHOOSE_MODE' && next) {
    const ks = next as GameState;
    const last = room.dealLog[room.dealLog.length - 1];
    if (last && last.roundIndex === ks.currentRoundIdx) last.modeId = ks.currentRound.mode.id;
  }
  return { ok: true };
}

/**
 * Server-driven progression of public screens (trick_complete / round_scoring).
 * The WebSocket layer calls this on a timer so all clients stay in sync; clients
 * never send NEXT_TRICK / NEXT_ROUND. Returns true if the state advanced.
 */
export function autoAdvance(room: ServerRoom, deal: DealContext = {}): boolean {
  if (!room.gameState) return false;
  const gameType = room.gameType ?? DEFAULT_GAME_TYPE;

  if (gameType === 'king') {
    const state = room.gameState as GameState;
    if (state.status === 'trick_complete') {
      room.gameState = gameReducer(state, { type: 'NEXT_TRICK' });
      return true;
    }
    if (state.status === 'round_scoring') {
      // NEXT_ROUND deals a new round → seed it and record the deal metadata.
      const seed = deal.seed ?? randomSeed();
      const next = gameReducer(state, { type: 'NEXT_ROUND' }, { rng: makeRng(seed) });
      room.gameState = next;
      if (next && next.status !== 'game_finished') recordDeal(room, seed, deal.now ?? 0);
      return true;
    }
    return false;
  }

  if (gameType === 'deberc') {
    // Deberc's public screens are server-advanced (getActingDebercPlayerId → null):
    // trick_complete → NEXT_TRICK; hand_scoring → NEXT_HAND, which RE-DEALS and so
    // must be threaded with a server seed — otherwise the engine falls back to
    // Math.random and the deal is non-reproducible / not server-authoritative.
    const def = getGameDefinition('deberc');
    if (!def) return false;
    const state = room.gameState as DebercState;
    if (state.phase === 'trick_complete') {
      room.gameState = def.reducer(state, { type: 'NEXT_TRICK' });
      return true;
    }
    if (state.phase === 'hand_scoring') {
      const seed = deal.seed ?? randomSeed();
      room.gameState = def.reducer(state, { type: 'NEXT_HAND' }, { rng: makeRng(seed) });
      return true;
    }
    return false;
  }

  if (gameType === 'tarneeb') {
    // Tarneeb's only server-advanced public screen is `hand_complete` (no seat
    // acts there: getActingTarneebSeat → null). START_NEXT_HAND RE-DEALS, so it
    // must be threaded with a server seed — otherwise the redeal falls back to
    // Math.random and stops being reproducible / server-authoritative. There is
    // NO trick_complete phase (the 4th card resolves the trick inside PLAY_CARD),
    // and `game_finished` is terminal, so neither auto-advances.
    const def = getGameDefinition('tarneeb');
    if (!def) return false;
    const state = room.gameState as TarneebState;
    if (state.phase === 'hand_complete') {
      const seed = deal.seed ?? randomSeed();
      room.gameState = def.reducer(state, { type: 'START_NEXT_HAND' }, { rng: makeRng(seed) });
      return true;
    }
    return false;
  }

  if (gameType === 'preferans') {
    // Preferans mirrors Tarneeb: the only server-advanced public screen is
    // `hand_complete` (no seat acts there: getActingPreferansSeat → null).
    // START_NEXT_HAND RE-DEALS, so it must be threaded with a server seed to stay
    // reproducible. The trick resolves inside PLAY_CARD (no trick_complete screen)
    // and `game_finished` is terminal. NOTE: Preferans is NOT hostable online yet
    // (GAME_CATALOG.preferans.supportsOnline = false → wsHandlers rejects
    // CREATE_ROOM), so this branch only runs in internal serverCore readiness tests.
    const def = getGameDefinition('preferans');
    if (!def) return false;
    const state = room.gameState as PreferansState;
    if (state.phase === 'hand_complete') {
      const seed = deal.seed ?? randomSeed();
      room.gameState = def.reducer(state, { type: 'START_NEXT_HAND' }, { rng: makeRng(seed) });
      return true;
    }
    return false;
  }

  if (gameType === 'fifty-one') {
    // 51's only server-advanced public screen is `round_complete` (no seat acts
    // there: getActingFiftyOneSeat → null). START_NEXT_ROUND RE-DEALS the next
    // round, so it must be threaded with a server seed — otherwise the redeal
    // falls back to Math.random and stops being reproducible / server-authoritative.
    // The round resolves inside DISCARD (empty hand → scoreRound, no trick_complete
    // screen) and `game_finished` is terminal. NOTE: 51 is NOT hostable online yet
    // (GAME_CATALOG['fifty-one'].supportsOnline = false → wsHandlers rejects
    // CREATE_ROOM), so this branch only runs in internal serverCore readiness tests
    // (Stage 30.4), exactly like the Preferans branch was before its release.
    const def = getGameDefinition('fifty-one');
    if (!def) return false;
    const state = room.gameState as FiftyOneState;
    if (state.phase === 'round_complete') {
      const seed = deal.seed ?? randomSeed();
      room.gameState = def.reducer(state, { type: 'START_NEXT_ROUND' }, { rng: makeRng(seed) });
      return true;
    }
    return false;
  }

  if (gameType === 'poker') {
    // Poker's only server-advanced public screen is `hand_complete` (no seat acts
    // there: getActingPokerSeat → null). START_NEXT_HAND RE-DEALS the next hand, so
    // it must be threaded with a server seed — otherwise the redeal falls back to
    // Math.random and stops being reproducible / server-authoritative. The hand
    // resolves inside the betting action that closes the river / a fold-out (no
    // trick_complete screen) and `game_finished` is terminal.
    const def = getGameDefinition('poker');
    if (!def) return false;
    const state = room.gameState as PokerState;
    // §17 (Stage 38.0.3C) — a `rebuy_window` on a BANKROLL table is owned by the online
    // rebuy lifecycle in server/index.ts: it mints an absolute 20s deadline, takes the
    // wallet debits and closes the window under the room lock once every eligible seat
    // answered, the deadline passed, or a crash-recovered debit was reconciled. This
    // generic advance must NEVER close that one — it would eliminate a seat whose chips
    // are in flight. A NON-bankroll poker room has no economy at all, so there is nobody
    // to charge and nothing to wait for: close it immediately and play on.
    if (state.phase === 'rebuy_window') {
      const bankroll = typeof room.pokerBuyIn === 'number' && room.pokerBuyIn > 0;
      if (bankroll) return false;
      const closed = def.reducer(state, { type: 'CLOSE_REBUY_WINDOW' });
      if (closed && closed !== state) { room.gameState = closed; return true; }
      return false;
    }
    if (state.phase === 'hand_complete') {
      const seed = deal.seed ?? randomSeed();
      const next = def.reducer(state, { type: 'START_NEXT_HAND' }, { rng: makeRng(seed) });
      room.gameState = next;
      // Record the re-deal's seed so EVERY hand (not just the first) has audit metadata.
      // Skip when the advance ends the match (no new deal happened).
      if (next && (next as PokerState).phase !== 'game_finished') recordDeal(room, seed, deal.now ?? 0);
      return true;
    }
    return false;
  }

  if (gameType === 'hearts') {
    // Hearts' only server-advanced public screen is `hand_complete` (no seat acts there:
    // getActingHeartsSeat → null). START_NEXT_HAND RE-DEALS, so it is threaded with a
    // server seed and the re-deal is recorded in the audit log. Passing is a normal
    // sequential seat action and the 4th card resolves a trick inside PLAY_CARD, so
    // neither needs an advance; `game_finished` is terminal.
    const def = getGameDefinition('hearts');
    if (!def) return false;
    const state = room.gameState as HeartsState;
    if (state.phase === 'hand_complete') {
      const seed = deal.seed ?? randomSeed();
      const next = def.reducer(state, { type: 'START_NEXT_HAND' }, { rng: makeRng(seed) });
      room.gameState = next;
      if (next && (next as HeartsState).phase !== 'game_finished') recordDeal(room, seed, deal.now ?? 0);
      return true;
    }
    return false;
  }

  // Durak: no server-advanced public screens (bouts resolve inside the reducer).
  return false;
}

/**
 * The public (system-advanced) screen the room is on, normalised across games so
 * the I/O layer can choose an advance delay without knowing each game's state
 * shape. King → trick_complete / round_scoring; Deberc → trick_complete and
 * hand_scoring (mapped to 'round_scoring', the between-hands pause); Durak → none.
 * Returns null when a player must act (or there is no game yet).
 */
export type PublicScreen = 'trick_complete' | 'round_scoring' | null;
export function publicScreenOf(room: ServerRoom): PublicScreen {
  const s = room.gameState;
  if (!s) return null;
  const gt = room.gameType ?? DEFAULT_GAME_TYPE;
  if (gt === 'king') {
    const st = (s as GameState).status;
    return st === 'trick_complete' ? 'trick_complete' : st === 'round_scoring' ? 'round_scoring' : null;
  }
  if (gt === 'deberc') {
    const ph = (s as DebercState).phase;
    return ph === 'trick_complete' ? 'trick_complete' : ph === 'hand_scoring' ? 'round_scoring' : null;
  }
  if (gt === 'tarneeb') {
    // Tarneeb has one public between-hands screen (`hand_complete`), mapped to the
    // generic 'round_scoring' pause. No trick_complete screen (see autoAdvance).
    return (s as TarneebState).phase === 'hand_complete' ? 'round_scoring' : null;
  }
  if (gt === 'preferans') {
    // Like Tarneeb: `hand_complete` is the single public between-hands pause.
    // (Internal-only until Preferans online lands — see autoAdvance note.)
    return (s as PreferansState).phase === 'hand_complete' ? 'round_scoring' : null;
  }
  if (gt === 'fifty-one') {
    // 51's single public between-rounds pause is `round_complete`, mapped to the
    // generic 'round_scoring'. Internal-only until 51 online lands (Stage 30.5).
    return (s as FiftyOneState).phase === 'round_complete' ? 'round_scoring' : null;
  }
  if (gt === 'poker') {
    // Poker's single public between-hands pause is `hand_complete`, mapped to the
    // generic 'round_scoring' (a showdown / next-hand pause).
    return (s as PokerState).phase === 'hand_complete' ? 'round_scoring' : null;
  }
  if (gt === 'hearts') {
    // Hearts' single public between-hands pause is `hand_complete` → 'round_scoring'.
    return (s as HeartsState).phase === 'hand_complete' ? 'round_scoring' : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Server-side bots (AI seats with no socket)
// ---------------------------------------------------------------------------

/** The seat index encoded in an engine player id (`player-N`). */
function playerIdToSeat(playerId: string): number {
  return Number(playerId.split('-')[1]);
}

/**
 * If the player who must act right now is a bot, return that member; else null.
 * Returns null on public/no-actor screens (handled by the advance timer).
 */
/** The member (human or bot) who must act right now, or null on a public screen. */
export function actingMember(room: ServerRoom): ServerMember | null {
  const s = room.gameState;
  if (!s) return null;
  const def = getGameDefinition(room.gameType ?? DEFAULT_GAME_TYPE);
  if (!def) return null;
  const actingId = def.getActingPlayerId(s); // King or Durak; both use 'player-N' ids
  if (!actingId) return null;
  const seat = playerIdToSeat(actingId);
  return [...room.members.values()].find((m) => m.role === 'player' && m.seatIndex === seat) ?? null;
}

export function botMemberToAct(room: ServerRoom): ServerMember | null {
  const m = actingMember(room);
  return m && m.type === 'ai' ? m : null;
}

/**
 * Turn-timer expiry: play an automatic move for the current actor (human or
 * bot) using the shared AI heuristics, through the same authorised reducer path.
 * Returns whether an action was applied. Used by the server when a turn timer
 * runs out so a slow/absent player never stalls the table.
 */
export function applyTimeoutAction(room: ServerRoom): { acted: boolean } {
  const m = actingMember(room);
  if (!m || !room.gameState) return { acted: false };
  const def = getGameDefinition(room.gameType ?? DEFAULT_GAME_TYPE);
  if (!def) return { acted: false }; // unknown game → fail gracefully (no auto-action)
  const action = def.botAction(room.gameState);
  if (!action) return { acted: false };
  return { acted: applyActionRequest(room, m.clientId, action).ok };
}

/**
 * If it is a bot's turn, compute its action and apply it through the SAME
 * authorised reducer path as a human (so all legality — follow-suit, forced
 * ruff, legal discards, turn order — is enforced, never bypassed). Returns
 * whether a bot acted.
 */
export function applyBotTurn(room: ServerRoom): { acted: boolean } {
  const bot = botMemberToAct(room);
  if (!bot || !room.gameState) return { acted: false };
  const def = getGameDefinition(room.gameType ?? DEFAULT_GAME_TYPE);
  if (!def) return { acted: false }; // unknown game → fail gracefully (bot can't act)
  // (Stage 46.0) The room's bot difficulty; a timed-out HUMAN (applyTimeoutAction) keeps 'normal'.
  const action = def.botAction(room.gameState, normalizeBotLevel(room.botLevel));
  if (!action) return { acted: false };
  const res = applyActionRequest(room, bot.clientId, action);
  return { acted: res.ok };
}

// ---------------------------------------------------------------------------
// Deal audit (private; server-only)
// ---------------------------------------------------------------------------

/** Fingerprint of the dealt hands + kitty for the current round. */
function dealFingerprint(state: GameState): string {
  const hands = state.players.map((p) => p.hand.map((c) => `${c.rank}${c.suit[0]}`).join(','));
  const kitty = state.currentRound.kitty.map((c) => `${c.rank}${c.suit[0]}`).join(',');
  return hashString(JSON.stringify({ r: state.currentRoundIdx, d: state.dealerIndex, hands, kitty }));
}

/** Appends a DealRecord for the room's current round (King-only deal audit). */
function recordDeal(room: ServerRoom, seed: number, timestamp: number): void {
  // Poker keeps a per-HAND deal audit log too (Stage 37.4 hardening): every
  // server-authoritative shuffle seed is recorded so the whole match is reproducible,
  // not just the first hand. The fingerprint is derived from PUBLIC deal metadata only
  // (hand index + button + seed) — never any card / deck / hole data.
  if (room.gameType === 'poker') {
    const p = room.gameState as PokerState | null;
    if (!p) return;
    room.dealLog.push({
      roundIndex: p.handNumber,
      dealerIndex: p.buttonSeat,
      dealerId: p.players[p.buttonSeat]?.id ?? `player-${p.buttonSeat}`,
      modeId: null,
      seed,
      deckHash: hashString(`poker|${p.handNumber}|${p.buttonSeat}|${seed}`),
      timestamp,
    });
    return;
  }
  // Hearts keeps a per-hand audit log the same way: PUBLIC metadata only (hand number,
  // dealer seat, seed) — never a card, hand or pass pick.
  if (room.gameType === 'hearts') {
    const h = room.gameState as HeartsState | null;
    if (!h) return;
    room.dealLog.push({
      roundIndex: h.handNumber,
      dealerIndex: h.dealerSeat,
      dealerId: h.players[h.dealerSeat]?.id ?? `player-${h.dealerSeat}`,
      modeId: null,
      seed,
      deckHash: hashString(`hearts|${h.handNumber}|${h.dealerSeat}|${seed}`),
      timestamp,
    });
    return;
  }
  if (room.gameType !== 'king') return; // only King (and poker/hearts above) keep a deal audit log
  const s = room.gameState as GameState | null;
  if (!s) return;
  room.dealLog.push({
    roundIndex: s.currentRoundIdx,
    dealerIndex: s.dealerIndex,
    dealerId: s.currentRound.dealerId,
    // In fixed mode the mode is known at deal time; in Dealer's Choice it is
    // backfilled by applyActionRequest when the dealer picks.
    modeId: room.modeSelectionType === 'dealer_choice' ? null : s.currentRound.mode.id,
    seed,
    deckHash: dealFingerprint(s),
    timestamp,
  });
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export function snapshot(room: ServerRoom): RoomSnapshot {
  return {
    code: room.code,
    members: [...room.members.values()].map((m) => ({
      clientId: m.clientId,
      name: m.name,
      role: m.role,
      seatIndex: m.seatIndex,
      isHost: m.isHost,
      connected: m.connected,
      type: m.type,
      avatar: m.avatar,
      // Public same-origin URL only; emitted when a valid one is stamped (else omitted
      // so legacy/guest/bot members are unchanged and the client shows the emoji).
      ...(isSafeAvatarImageUrl(m.avatarImageUrl) ? { avatarImageUrl: m.avatarImageUrl } : {}),
      ...(m.level ? { level: m.level } : {}),
    })),
    gameType: room.gameType ?? DEFAULT_GAME_TYPE,
    variant: room.variant,
    matchSize: room.matchSize,
    tarneebVariant: room.tarneebVariant,
    tarneebTargetScore: room.tarneebTargetScore,
    preferansRules: room.preferansRules,
    tarneebRules: room.tarneebRules,
    fiftyOneEliminationScore: room.fiftyOneEliminationScore,
    ...(room.heartsTargetScore ? { heartsTargetScore: room.heartsTargetScore } : {}),
    ...(room.botLevel ? { botLevel: room.botLevel } : {}),
    ...(room.started && room.matchStartedAt ? { matchStartedAt: room.matchStartedAt } : {}),
    // Poker bankroll stakes (§16): PUBLIC blinds/buy-in/growth only — never escrow
    // internals (match id, seat→user map, wallet balances).
    ...(room.pokerSmallBlind ? { pokerSmallBlind: room.pokerSmallBlind } : {}),
    ...(room.pokerBigBlind ? { pokerBigBlind: room.pokerBigBlind } : {}),
    ...(room.pokerBuyIn ? { pokerBuyIn: room.pokerBuyIn } : {}),
    // §17: the client needs the ABSOLUTE deadline to render a countdown; the match id,
    // the hand and every economy identifier stay server-side.
    ...(room.pokerRebuyDeadlineAt ? { pokerRebuyDeadlineAt: room.pokerRebuyDeadlineAt } : {}),
    ...(typeof room.pokerBlindGrowth === 'number' ? { pokerBlindGrowth: room.pokerBlindGrowth } : {}),
    // Minimal PUBLIC recovery status (§16, 37.7.4/37.7.6/37.7.7) — no economy internals.
    // Precedence: frozen (corrupt/operator) > payout_pending (a FINISHED game whose payout is
    // not yet confirmed: funded/settling escrow + finished state) > settlement_pending (a FUNDED
    // escrow with NO live game = a failed-start/refund pending) > cancelled (resolved, start fresh).
    // A LIVE match (funded escrow + UNFINISHED game) yields NO recovery status.
    ...(room.pokerFrozen ? { pokerRecovery: 'frozen' as const }
      : (room.gameType === 'poker'
          && (room.pokerEscrow?.status === 'funded' || room.pokerEscrow?.status === 'settling')
          && (room.gameState as { phase?: string } | null)?.phase === 'game_finished')
        ? { pokerRecovery: 'payout_pending' as const }
      // (37.7.13) An UNRESOLVED transient escrow (`pending`/`settling`: the durable outcome is not
      // yet known) is publicly the SAME opaque "still settling, will retry" status — it must never
      // look like a normal playable table, and it leaks no economy internals either way.
      : (room.gameType === 'poker'
          && ((room.pokerEscrow?.status === 'funded' && !room.gameState)
            || room.pokerEscrow?.status === 'pending' || room.pokerEscrow?.status === 'settling'
            // (37.7.17) A room that CLAIMS a match with no escrow is publicly the same opaque
            // "still settling" state — never a normal playable table.
            || (!room.pokerEscrow && !!room.pokerBuyIn && (!!room.gameState || !!room.pokerGameMatchId || !!room.pokerStatsPending))))
        ? { pokerRecovery: 'settlement_pending' as const }
      // stats_pending (37.7.9): the match was PAID but its stats write is still owed — money is out,
      // so it is NOT payout_pending. Blocks a new paid rematch; carries no economy internals.
      : (room.gameType === 'poker' && room.pokerStatsPending) ? { pokerRecovery: 'stats_pending' as const }
        : room.pokerMatchCancelled ? { pokerRecovery: 'cancelled' as const } : {}),
    // (38.0.8) The ONLY public fact the anti-dumping policy exposes: does THIS funded match
    // count towards Poker stats? Every seat sees the same boolean so the table can show
    // "Ranked"/"Unranked". Never a reason, a threshold, a count, a history or an opponent —
    // and never the server-only `pokerEscrow.antiDumpPolicy` itself. Absent until a match is
    // funded, and absent for local/other games.
    // (38.0.8.1) A CORRUPT policy marker publishes `false`: the table is treated as unranked,
    // and the badge must say so. Still just a boolean — no reason, no marker, no history.
    ...(room.gameType === 'poker' && room.pokerEscrow
      ? { pokerStatsEligible: room.pokerAntiDumpCorrupt === true ? false : (room.pokerEscrow.antiDumpPolicy?.statsEligible ?? true) }
      : {}),
    playerCount: room.playerCount,
    modeSelectionType: room.modeSelectionType,
    turnTimerSec: room.turnTimerSec,
    started: room.started,
    // Expose only WHETHER a password is required — never the secret/hash/salt.
    hasPassword: roomHasPassword(room),
  };
}

/**
 * Public, privacy-safe summary for the room discovery list. Exposes ONLY
 * non-sensitive fields — never tokens, password hash/salt, gameState, hands,
 * dealLog or seeds.
 */
export function roomSummary(room: ServerRoom): RoomSummary {
  const players = activePlayers(room);
  const occupiedSeats = players.length;
  const status: RoomSummary['status'] = room.started
    ? 'in_game'
    : occupiedSeats >= room.playerCount ? 'full' : 'lobby';
  // The host is always a player; look across all members so we still surface the
  // host's avatar/connection even in edge cases.
  const host = [...room.members.values()].find((m) => m.isHost);
  return {
    code: room.code,
    hostName: host?.name ?? '—',
    // Re-sanitize: the summary is public, so guarantee a whitelisted emoji id
    // (never free text) regardless of how the member was stored.
    hostAvatar: sanitizeAvatar(host?.avatar, host?.name ?? room.code),
    hostConnected: host?.connected ?? false,
    // Emitted from the room (Stage 8.5) so future games extend without a protocol
    // change. King today; legacy rooms without the field default to King.
    gameType: room.gameType ?? DEFAULT_GAME_TYPE,
    // Only present for games with a variant (Durak) → King summaries are unchanged.
    ...(room.variant ? { variant: room.variant } : {}),
    // Only present for Deberc (match size) → King/Durak summaries are unchanged.
    ...(room.matchSize ? { matchSize: room.matchSize } : {}),
    // Only present for Tarneeb → other games' summaries are unchanged.
    ...(room.tarneebVariant ? { tarneebVariant: room.tarneebVariant } : {}),
    ...(room.tarneebTargetScore ? { tarneebTargetScore: room.tarneebTargetScore } : {}),
    // Only present for Preferans → other games' summaries are unchanged.
    ...(room.preferansRules ? { preferansRules: room.preferansRules } : {}),
    ...(room.tarneebRules ? { tarneebRules: room.tarneebRules } : {}),
    // Only present for 51 → other games' summaries are unchanged.
    ...(room.fiftyOneEliminationScore ? { fiftyOneEliminationScore: room.fiftyOneEliminationScore } : {}),
    // Only present for Hearts → other games' summaries are unchanged.
    ...(room.heartsTargetScore ? { heartsTargetScore: room.heartsTargetScore } : {}),
    ...(room.botLevel ? { botLevel: room.botLevel } : {}),
    // Poker bankroll: PUBLIC stakes only (blinds/buy-in/growth) — never escrow/wallet data.
    ...(room.pokerSmallBlind ? { pokerSmallBlind: room.pokerSmallBlind } : {}),
    ...(room.pokerBigBlind ? { pokerBigBlind: room.pokerBigBlind } : {}),
    ...(room.pokerBuyIn ? { pokerBuyIn: room.pokerBuyIn } : {}),
    // §17: the client needs the ABSOLUTE deadline to render a countdown; the match id,
    // the hand and every economy identifier stay server-side.
    ...(room.pokerRebuyDeadlineAt ? { pokerRebuyDeadlineAt: room.pokerRebuyDeadlineAt } : {}),
    ...(typeof room.pokerBlindGrowth === 'number' ? { pokerBlindGrowth: room.pokerBlindGrowth } : {}),
    playerCount: room.playerCount,
    occupiedSeats,
    hasPassword: roomHasPassword(room),
    status,
    updatedAt: room.updatedAt,
  };
}

/** Summaries for a set of rooms, newest first. */
export function listRoomSummaries(rooms: Iterable<ServerRoom>): RoomSummary[] {
  // Only advertise rooms with at least one CONNECTED human. A room whose humans
  // all closed their tab is an orphan: it lingers briefly so a reload can
  // reconnect (deleted by the orphan sweep after ORPHAN_ROOM_TTL_MS), but it must
  // NOT show in the join list — nobody is there to join (FIX-1).
  return [...rooms]
    .filter(hasConnectedHuman)
    .map(roomSummary)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Codes of rooms that should be auto-cleaned. A room idle longer than `ttlMs`
 * is removed; but a room with at least one connected player is kept until a
 * longer `hardTtlMs` passes (so an active table is never yanked).
 */
export function roomsToExpire(
  rooms: Iterable<ServerRoom>,
  now: number,
  ttlMs: number,
  hardTtlMs: number,
  orphanTtlMs: number = Infinity,
): string[] {
  const expired: string[] = [];
  for (const room of rooms) {
    const idle = now - room.updatedAt;
    if (hasConnectedHuman(room)) {
      // An active table (a connected human) survives until the long hard-TTL.
      if (idle > hardTtlMs) expired.push(room.code);
    } else {
      // Orphan (only bots / offline humans): delete after the SHORT orphan TTL
      // from when it became orphaned — or the legacy idle TTL as a backstop.
      // `orphanSince` defaults to updatedAt for rooms restored without it.
      const since = room.orphanSince ?? room.updatedAt;
      if (now - since >= orphanTtlMs || idle > ttlMs) expired.push(room.code);
    }
  }
  return expired;
}

/** The state a given client is allowed to see (own hand only) — game-aware. */
export function sanitizedStateFor(room: ServerRoom, clientId: string): AnyGameState | null {
  if (!room.gameState) return null;
  const def = getGameDefinition(room.gameType ?? DEFAULT_GAME_TYPE);
  if (!def) return null;
  const member = room.members.get(clientId);
  return def.redactStateFor(room.gameState, member?.seatIndex ?? null);
}

// ---------------------------------------------------------------------------
// Persistence (pure serialize/deserialize + a storage interface)
// ---------------------------------------------------------------------------

/** Bumps updatedAt; call before persisting a changed room. */
export function touchRoom(room: ServerRoom, now: number): void {
  room.updatedAt = now;
}

/**
 * JSON-safe form of a room. The Map of members becomes an array; transient
 * socket refs are NOT part of ServerRoom so nothing live is captured. The
 * salted password hash IS persisted (it is not plaintext); the deal audit log
 * IS persisted (server-only — it is never put in a snapshot).
 */
export interface PersistedRoom {
  v: 1;
  code: string;
  mode: ServerMode;
  /** Which game (Stage 8.5). Older saves lack it → restored as King. */
  gameType?: GameType;
  /** Durak variant; undefined for King. */
  variant?: DurakVariant;
  /** Deberc match target ('small' | 'big'); undefined for King/Durak. */
  matchSize?: DebercMatchSize;
  /** Tarneeb variant ('pairs' | 'solo'); undefined (→ pairs) for other games. */
  tarneebVariant?: TarneebVariant;
  /** Tarneeb match target score (Stage 29.8); undefined (→ 41) for other games / legacy rooms. */
  tarneebTargetScore?: number;
  /** Preferans optional rules (Stage 41.4): misère / распасы; undefined (→ both off) for other games / legacy rooms. */
  preferansRules?: PreferansRuleOptions;
  /** Tarneeb optional rules (Stage 41.5): Kaboot table / No-Trump; undefined (→ both off) for other games / legacy rooms. */
  tarneebRules?: TarneebRuleOptions;
  /** 51 elimination score (Stage 30.15); undefined (→ 510) for other games / legacy rooms. */
  fiftyOneEliminationScore?: number;
  /** Hearts match target (50 | 100); undefined (→ 100) for other games / legacy rooms. */
  heartsTargetScore?: number;
  /** Bot difficulty (Stage 46.0) for every game; undefined (→ 'normal') for legacy rooms. */
  botLevel?: BotLevel;
  /** When the current match was dealt (server ms) — the in-game «time played» clock (47.1). */
  matchStartedAt?: number;
  /** Poker bankroll config + escrow (§16). Legacy/local/other-game saves lack these. */
  pokerSmallBlind?: number;
  pokerBigBlind?: number;
  pokerBuyIn?: number;
  pokerBlindGrowth?: number;
  pokerEscrow?: PokerEscrow;
  /** Persist the corrupt-escrow marker so a restart keeps failing closed (§16, 37.7.2). */
  pokerEscrowCorrupt?: boolean;
  /** (38.0.8.1) Canonical corrupt-policy marker. The malformed value itself is NEVER persisted. */
  pokerAntiDumpCorrupt?: boolean;
  /** Persist the terminal-cancel / frozen recovery markers (§16, 37.7.3). */
  pokerMatchCancelled?: boolean;
  pokerFrozen?: boolean;
  /** Persist the stats-pending marker so a paid finish's owed stats survive a restart (§16, 37.7.9). */
  pokerStatsPending?: boolean;
  /** Persist the state↔escrow generation binding (§16, 37.7.12) — SERVER-ONLY, never public. */
  pokerGameMatchId?: string;
  /** §17 — the persisted rebuy window (absolute deadline + identity). */
  pokerRebuyDeadlineAt?: number;
  pokerRebuyRevision?: number;
  pokerRebuyMatchId?: string;
  pokerRebuyHand?: number;
  /** Stage 38.0.5 — the frozen online-match identity/roster/forfeits. SERVER-ONLY
   *  (account ids + match id): persisted, never snapshotted, never broadcast. */
  onlineMatch?: OnlineMatchMeta;
  tournament?: RoomTournament;
  members: ServerMember[];
  playerCount: 2 | 3 | 4 | 5 | 6;
  modeSelectionType: 'fixed' | 'dealer_choice';
  turnTimerSec: number;
  started: boolean;
  gameState: AnyGameState | null;
  dealLog: DealRecord[];
  passwordSalt: string | null;
  passwordHash: string | null;
  createdAt: number;
  updatedAt: number;
  /** Orphan timer (epoch ms) or null. Older saves lack it → treated as null. */
  orphanSince?: number | null;
  /** Authoritative turn-timer metadata (Stage 37.5). Legacy saves lack these →
   *  restored as revision 0 / no deadline (conservative). No cards/tokens. */
  turnTimerRevision?: number;
  turnDeadlineAt?: number | null;
  substituteDeadlineAt?: number | null;
}

/** Stage 59 — the tournament-table tag of a room. */
export interface RoomTournament { id: string; code: string; round: number; table: number; seatSlots?: number[] }
function deserializeRoomTournament(v: unknown): RoomTournament | undefined {
  const o = v as RoomTournament | null;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || typeof o.code !== 'string') return undefined;
  if (!Number.isSafeInteger(o.round) || !Number.isSafeInteger(o.table) || o.round < 0 || o.table < 0) return undefined;
  const seatSlots = Array.isArray(o.seatSlots) && o.seatSlots.every((x) => Number.isSafeInteger(x)) ? o.seatSlots.slice() : undefined;
  return { id: o.id, code: o.code, round: o.round, table: o.table, seatSlots };
}

export function serializeRoom(room: ServerRoom): PersistedRoom {
  return {
    v: 1,
    code: room.code,
    mode: room.mode,
    gameType: room.gameType,
    variant: room.variant,
    matchSize: room.matchSize,
    tarneebVariant: room.tarneebVariant,
    tarneebTargetScore: room.tarneebTargetScore,
    preferansRules: room.preferansRules,
    tarneebRules: room.tarneebRules,
    fiftyOneEliminationScore: room.fiftyOneEliminationScore,
    ...(room.heartsTargetScore ? { heartsTargetScore: room.heartsTargetScore } : {}),
    ...(room.botLevel ? { botLevel: room.botLevel } : {}),
    ...(room.started && room.matchStartedAt ? { matchStartedAt: room.matchStartedAt } : {}),
    pokerSmallBlind: room.pokerSmallBlind,
    pokerBigBlind: room.pokerBigBlind,
    pokerBuyIn: room.pokerBuyIn,
    pokerBlindGrowth: room.pokerBlindGrowth,
    pokerEscrow: room.pokerEscrow,
    pokerEscrowCorrupt: room.pokerEscrowCorrupt,
    // (38.0.8.1) Persist the FACT, never the attacker-controlled value: the malformed policy
    // object was already dropped on restore, so re-serializing writes a clean escrow plus
    // this canonical flag — the corruption can never be laundered into "legacy" by a
    // serialize→restore round trip.
    pokerAntiDumpCorrupt: room.pokerAntiDumpCorrupt,
    pokerMatchCancelled: room.pokerMatchCancelled,
    pokerFrozen: room.pokerFrozen,
    pokerStatsPending: room.pokerStatsPending,
    pokerGameMatchId: room.pokerGameMatchId,
    pokerRebuyDeadlineAt: room.pokerRebuyDeadlineAt,
    pokerRebuyRevision: room.pokerRebuyRevision,
    pokerRebuyMatchId: room.pokerRebuyMatchId,
    pokerRebuyHand: room.pokerRebuyHand,
    // (38.0.5) Deep-cloned so the persisted copy can never alias the live metadata.
    onlineMatch: room.onlineMatch ? serializeOnlineMatch(room.onlineMatch) : undefined,
    tournament: room.tournament ? { ...room.tournament, seatSlots: room.tournament.seatSlots?.slice() } : undefined,
    members: [...room.members.values()].map((m) => ({ ...m })),
    playerCount: room.playerCount,
    modeSelectionType: room.modeSelectionType,
    turnTimerSec: room.turnTimerSec,
    started: room.started,
    gameState: room.gameState,
    dealLog: room.dealLog,
    passwordSalt: room.passwordSalt,
    passwordHash: room.passwordHash,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    orphanSince: room.orphanSince,
    turnTimerRevision: room.turnTimerRevision,
    turnDeadlineAt: room.turnDeadlineAt,
    substituteDeadlineAt: room.substituteDeadlineAt,
  };
}

/** A finite positive integer, or undefined. Used to restore poker economy scalars. */
function posIntOrUndef(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && Number.isSafeInteger(v) && v > 0 ? v : undefined;
}

const ESCROW_STATUSES = ['pending', 'funded', 'settling', 'settled', 'cancelled'] as const;
const MAX_ID_LEN = 200;

/**
 * STRICTLY restore the poker escrow from persisted JSON (Stage 37.7.2, FAIL 5). Returns
 * `{ escrow }` when fully valid, `{ corrupt: true }` when the field was PRESENT but
 * malformed (a negative/out-of-range/duplicate seat, empty/duplicate userId, a
 * zero/negative amount, an amount ≠ buyIn, an over/under-sized seat list, an overflowing
 * total, a bad matchId/buyIn/status, …), or `{}` when absent. A malformed record NEVER
 * silently becomes "no escrow" (which could delete a room with chips owed) — the caller
 * marks the room corrupt so it fails closed + is reconciled against the DB.
 */
/**
 * The three genuinely different states of a persisted anti-dumping marker (Stage 38.0.8.1).
 *
 * `absent` and `malformed` used to collapse into the same `undefined`, so a CORRUPTED
 * post-deploy marker restored as a LEGACY match — uncapped and ranked. That is fail-OPEN,
 * and it is the bug this type exists to make impossible: a caller must now handle
 * `malformed` explicitly.
 */
export type AntiDumpPolicyRead =
  | { kind: 'absent' }
  | { kind: 'valid'; policy: PokerAntiDumpPolicy }
  | { kind: 'malformed' };

/**
 * STRICT tri-state read of the Stage 38.0.8 anti-dumping marker.
 *
 * The property being ABSENT is a legitimate legacy (pre-policy) escrow. The property being
 * PRESENT — including an explicit `null` — but not exactly a valid v1 record is CORRUPT, and
 * is never silently downgraded to legacy. Unknown extra keys are rejected too: the record is
 * server-written and fully known, so anything else means the value was tampered with or
 * written by a build this one does not understand.
 */
export function readAntiDumpPolicy(container: Record<string, unknown>, key = 'antiDumpPolicy'): AntiDumpPolicyRead {
  if (!(key in container)) return { kind: 'absent' };
  const v = container[key];
  if (v === undefined) return { kind: 'absent' };   // an absent field survives JSON as undefined
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { kind: 'malformed' };
  const o = v as Record<string, unknown>;
  const ALLOWED = ['version', 'statsEligible', 'decidedAt', 'rosterDigest'];
  if (Object.keys(o).some((k) => !ALLOWED.includes(k))) return { kind: 'malformed' };
  if (o.version !== 1) return { kind: 'malformed' };
  if (typeof o.statsEligible !== 'boolean') return { kind: 'malformed' };
  if (typeof o.decidedAt !== 'number' || !Number.isSafeInteger(o.decidedAt) || o.decidedAt <= 0) return { kind: 'malformed' };
  if (typeof o.rosterDigest !== 'string' || !/^[0-9a-f]{32}$/.test(o.rosterDigest)) return { kind: 'malformed' };
  return {
    kind: 'valid',
    policy: { version: 1, statsEligible: o.statsEligible, decidedAt: o.decidedAt, rosterDigest: o.rosterDigest },
  };
}

function deserializePokerEscrow(v: unknown, playerCount: number): { escrow?: PokerEscrow; corrupt?: boolean; policyCorrupt?: boolean } {
  if (v === undefined || v === null) return {}; // legitimately absent
  if (typeof v !== 'object') return { corrupt: true };
  const o = v as Record<string, unknown>;
  if (typeof o.matchId !== 'string' || !o.matchId || o.matchId.length > MAX_ID_LEN) return { corrupt: true };
  if (typeof o.buyIn !== 'number' || !Number.isSafeInteger(o.buyIn) || o.buyIn <= 0) return { corrupt: true };
  const status = o.status;
  if (!ESCROW_STATUSES.includes(status as (typeof ESCROW_STATUSES)[number])) return { corrupt: true };
  if (!Array.isArray(o.seats) || o.seats.length < 2 || o.seats.length > 6 || o.seats.length > playerCount) return { corrupt: true };
  const seats: PokerEscrowSeat[] = [];
  const seatSet = new Set<number>();
  const userSet = new Set<string>();
  let total = 0;
  for (const raw of o.seats) {
    if (!raw || typeof raw !== 'object') return { corrupt: true };
    const s = raw as Record<string, unknown>;
    if (typeof s.seat !== 'number' || !Number.isSafeInteger(s.seat) || s.seat < 0 || s.seat >= playerCount) return { corrupt: true };
    if (typeof s.userId !== 'string' || !s.userId || s.userId.length > MAX_ID_LEN) return { corrupt: true };
    if (typeof s.amount !== 'number' || !Number.isSafeInteger(s.amount) || s.amount <= 0 || s.amount !== o.buyIn) return { corrupt: true };
    if (seatSet.has(s.seat) || userSet.has(s.userId)) return { corrupt: true }; // duplicate seat / account
    seatSet.add(s.seat); userSet.add(s.userId);
    total += s.amount;
    if (total > Number.MAX_SAFE_INTEGER) return { corrupt: true };
    seats.push({ seat: s.seat, userId: s.userId, amount: s.amount });
  }
  // (38.0.8.1) The anti-dumping marker is read as a TRI-STATE. The escrow itself is MONEY
  // and is never declared corrupt over a policy field — it keeps its matchId/buyIn/seats so
  // payout and refund stay available. But `malformed` is reported separately so the room can
  // fail CLOSED on the policy (no new rebuys, unranked stats, no new paid match) instead of
  // silently becoming an uncapped, ranked legacy table.
  const policy = readAntiDumpPolicy(o);
  return {
    escrow: {
      matchId: o.matchId, buyIn: o.buyIn, status: status as PokerEscrow['status'], seats,
      ...(policy.kind === 'valid' ? { antiDumpPolicy: policy.policy } : {}),
    },
    ...(policy.kind === 'malformed' ? { policyCorrupt: true } : {}),
  };
}

/**
 * Rebuilds a ServerRoom from persisted data. Returns null if the data is
 * malformed (so a corrupt entry is skipped, not fatal). Every member is marked
 * disconnected — there are no live sockets after a restore.
 */
export function deserializeRoom(data: unknown): ServerRoom | null {
  if (typeof data !== 'object' || data === null) return null;
  const o = data as Record<string, unknown>;
  if (o.v !== 1) return null;
  if (typeof o.code !== 'string' || !Array.isArray(o.members)) return null;
  if (typeof o.playerCount !== 'number' || o.playerCount < 2 || o.playerCount > 6) return null;
  if (o.modeSelectionType !== 'fixed' && o.modeSelectionType !== 'dealer_choice') return null;

  const members = new Map<string, ServerMember>();
  for (const raw of o.members as unknown[]) {
    if (typeof raw !== 'object' || raw === null) return null;
    const m = raw as Record<string, unknown>;
    if (typeof m.clientId !== 'string' || typeof m.reconnectToken !== 'string') return null;
    members.set(m.clientId, {
      clientId: m.clientId,
      reconnectToken: m.reconnectToken,
      name: typeof m.name === 'string' ? m.name : 'Player',
      role: m.role === 'spectator' ? 'spectator' : 'player',
      seatIndex: typeof m.seatIndex === 'number' ? m.seatIndex : null,
      isHost: m.isHost === true,
      // Bots are always "present"; humans have no live socket after a restore.
      connected: m.type === 'ai',
      type: m.type === 'ai' ? 'ai' : 'human',
      avatar: sanitizeAvatar(m.avatar, typeof m.name === 'string' ? m.name : 'player'),
      userId: typeof m.userId === 'string' ? m.userId : null,
      // Restore the uploaded-avatar URL only if it is a valid same-origin value;
      // legacy rooms (no field) and any tampered value degrade to the emoji. A stale
      // URL (avatar since deleted) simply 404s on the client → emoji fallback, and a
      // fresh reconnect re-stamps the current value.
      avatarImageUrl: isSafeAvatarImageUrl(m.avatarImageUrl) ? m.avatarImageUrl : null,
      level: m.type === 'ai' ? null : parsePublicLevel(m.level),
    });
  }

  // Strict escrow restore (FAIL 5): a malformed record → corrupt flag (fails closed),
  // never a silent "no escrow" that could delete a room with chips owed.
  const escrowResult = deserializePokerEscrow(o.pokerEscrow, o.playerCount as number);
  if (escrowResult.corrupt) {
    console.error(`[Poker] room ${String(o.code)} has a MALFORMED persisted escrow — failing closed for DB reconciliation`);
  }

  return {
    code: o.code,
    mode: 'server_authoritative',
    // Legacy rooms persisted before Stage 8.5 have no gameType → restore as King.
    gameType: isGameType(o.gameType) ? o.gameType : DEFAULT_GAME_TYPE,
    variant: o.variant === 'simple' || o.variant === 'transfer' ? o.variant : undefined,
    matchSize: o.matchSize === 'small' || o.matchSize === 'big' ? o.matchSize : undefined,
    // Legacy rooms (no field) or a bad value → undefined → the reducer reads pairs.
    tarneebVariant: o.tarneebVariant === 'solo' ? 'solo' : o.tarneebVariant === 'pairs' ? 'pairs' : undefined,
    // Match target (Stage 29.8): re-normalise on restore; a missing/legacy value stays undefined
    // (buildStartAction then applies the default 41), any present value is clamped to a safe range.
    tarneebTargetScore: o.tarneebTargetScore != null ? normalizeTargetScore(o.tarneebTargetScore) : undefined,
    // Preferans optional rules (Stage 41.4): re-normalised to strict booleans on restore.
    preferansRules: o.preferansRules != null ? normalizePreferansRules(o.preferansRules) : undefined,
    tarneebRules: o.tarneebRules != null ? normalizeTarneebRules(o.tarneebRules) : undefined,
    // 51 elimination score (Stage 30.15): re-normalise on restore; a missing/legacy value stays
    // undefined (buildStartAction then applies the default 510), a bad value snaps to a preset.
    fiftyOneEliminationScore: o.fiftyOneEliminationScore != null ? normalizeEliminationScore(o.fiftyOneEliminationScore as number) : undefined,
    // Hearts match target: re-normalised to a preset on restore; missing → omitted (→ 100).
    ...(o.heartsTargetScore != null ? { heartsTargetScore: normalizeHeartsTargetScore(o.heartsTargetScore) } : {}),
    // Bot difficulty (Stage 46.0): anything but easy/hard restores as the default (omitted).
    ...(normalizeBotLevel(o.botLevel) !== 'normal' ? { botLevel: normalizeBotLevel(o.botLevel) } : {}),
    ...(typeof o.matchStartedAt === 'number' && Number.isFinite(o.matchStartedAt) && o.matchStartedAt > 0 ? { matchStartedAt: o.matchStartedAt } : {}),
    // Poker bankroll config + escrow (§16): restore verbatim (validated), so a restart
    // can settle/refund without re-deriving. blindGrowth 0 (off) is meaningful → keep it.
    pokerSmallBlind: posIntOrUndef(o.pokerSmallBlind),
    pokerBigBlind: posIntOrUndef(o.pokerBigBlind),
    pokerBuyIn: posIntOrUndef(o.pokerBuyIn),
    pokerBlindGrowth: typeof o.pokerBlindGrowth === 'number' && Number.isSafeInteger(o.pokerBlindGrowth) && o.pokerBlindGrowth >= 0 ? o.pokerBlindGrowth : undefined,
    pokerEscrow: escrowResult.escrow,
    pokerEscrowCorrupt: escrowResult.corrupt,
    // Corrupt when THIS restore found a malformed marker, or when an earlier one already did
    // and persisted the canonical flag.
    pokerAntiDumpCorrupt: escrowResult.policyCorrupt || o.pokerAntiDumpCorrupt === true ? true : undefined,
    pokerMatchCancelled: o.pokerMatchCancelled === true ? true : undefined,
    pokerFrozen: o.pokerFrozen === true ? true : undefined,
    pokerStatsPending: o.pokerStatsPending === true ? true : undefined,
    // (37.7.12) The state↔escrow generation binding. Restored ONLY as a non-empty string; anything
    // else (missing = a legacy save, or a malformed value) stays undefined and the recovery pass
    // then FAILS CLOSED rather than guessing which match produced the persisted state.
    pokerGameMatchId: typeof o.pokerGameMatchId === 'string' && o.pokerGameMatchId ? o.pokerGameMatchId : undefined,
    // (§17) The rebuy window's ABSOLUTE deadline + identity. Restored verbatim so a
    // restart never re-mints (which would extend it); a malformed value stays undefined
    // and the recovery pass then closes the window after reconciliation.
    pokerRebuyDeadlineAt: typeof o.pokerRebuyDeadlineAt === 'number' && Number.isSafeInteger(o.pokerRebuyDeadlineAt) && o.pokerRebuyDeadlineAt > 0 ? o.pokerRebuyDeadlineAt : undefined,
    pokerRebuyRevision: typeof o.pokerRebuyRevision === 'number' && Number.isSafeInteger(o.pokerRebuyRevision) && o.pokerRebuyRevision >= 0 ? o.pokerRebuyRevision : undefined,
    pokerRebuyMatchId: typeof o.pokerRebuyMatchId === 'string' && o.pokerRebuyMatchId ? o.pokerRebuyMatchId : undefined,
    pokerRebuyHand: typeof o.pokerRebuyHand === 'number' && Number.isSafeInteger(o.pokerRebuyHand) && o.pokerRebuyHand > 0 ? o.pokerRebuyHand : undefined,
    // (38.0.5) The frozen match identity/roster/forfeits. STRICTLY restored: a malformed
    // record degrades to `undefined` (the finish then falls back to the pre-38.0.5 live
    // membership rule) rather than resurrecting a half-trusted roster — and a permanent
    // leave fails closed while it is missing, so nothing is ever taken over undurably.
    onlineMatch: deserializeOnlineMatch(o.onlineMatch) ?? undefined,
    tournament: deserializeRoomTournament(o.tournament),
    members,
    playerCount: o.playerCount as 2 | 3 | 4 | 5 | 6, // guarded to 2..6 above
    modeSelectionType: o.modeSelectionType,
    turnTimerSec: normalizeTimer(o.turnTimerSec),
    started: o.started === true,
    gameState: (o.gameState ?? null) as AnyGameState | null,
    dealLog: Array.isArray(o.dealLog) ? (o.dealLog as DealRecord[]) : [],
    passwordSalt: typeof o.passwordSalt === 'string' ? o.passwordSalt : null,
    passwordHash: typeof o.passwordHash === 'string' ? o.passwordHash : null,
    createdAt: typeof o.createdAt === 'number' ? o.createdAt : 0,
    updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : 0,
    orphanSince: typeof o.orphanSince === 'number' ? o.orphanSince : null,
    // Turn-timer metadata (Stage 37.5). Legacy saves lack these → conservative defaults:
    // revision 0, no room deadline, no pending substitute (the restore path re-derives
    // what it needs). A finite future deadline is honoured (only its remaining time is
    // scheduled); a past one fires on the next tick.
    turnTimerRevision: typeof o.turnTimerRevision === 'number' ? o.turnTimerRevision : 0,
    turnDeadlineAt: typeof o.turnDeadlineAt === 'number' ? o.turnDeadlineAt : null,
    substituteDeadlineAt: typeof o.substituteDeadlineAt === 'number' ? o.substituteDeadlineAt : null,
  };
}

/**
 * Server-side room storage. The default is in-memory (LAN/dev/tests); the
 * WebSocket layer can swap in a file-backed implementation for restart
 * survival (see server/storage.ts).
 */
export interface RoomStorage {
  loadRooms(): ServerRoom[];
  saveRoom(room: ServerRoom): void;
  deleteRoom(code: string): void;
}

/** Process-memory storage (no durability). Used for dev and unit tests. */
export class MemoryRoomStorage implements RoomStorage {
  private data = new Map<string, PersistedRoom>();

  loadRooms(): ServerRoom[] {
    const rooms: ServerRoom[] = [];
    for (const p of this.data.values()) {
      const room = deserializeRoom(p);
      if (room) rooms.push(room);
    }
    return rooms;
  }

  saveRoom(room: ServerRoom): void {
    this.data.set(room.code, serializeRoom(room));
  }

  deleteRoom(code: string): void {
    this.data.delete(code);
  }
}
