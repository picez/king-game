/**
 * Network protocol for online King.
 *
 * Design goals (see ONLINE_ARCHITECTURE.md):
 *  - The SAME `gameReducer` runs locally and across the wire — only the
 *    transport differs.
 *  - The authority applies a `GameAction` and emits a `STATE_UPDATE`.
 *  - Clients never trust each other: they send `ACTION_REQUEST`s and render
 *    whatever authoritative state they receive.
 *
 * All messages are JSON objects with a `t` (type) discriminator so they can
 * be sent verbatim over a WebSocket (`JSON.stringify` / `JSON.parse`).
 */

import type { BotLevel } from '../games/botSearch';
import type { GameState } from '../models/types';
import type { PublicLevel } from '../progress/levels';
import type { GameAction } from '../core/gameEngine';
import type { GameType } from '../games/catalog';
import type { AnyGameState, AnyGameAction } from '../games/anyGame';
import type { DurakVariant } from '../games/durak/types';
import type { DebercMatchSize } from '../games/deberc/types';
import type { TarneebVariant } from '../games/tarneeb/types';
import type { PreferansRuleOptions } from '../games/preferans/variants';
import type { TarneebRuleOptions } from '../games/tarneeb/variants';

// ---------------------------------------------------------------------------
// Lobby / room model
// ---------------------------------------------------------------------------

export type RoomCode = string; // e.g. "KQJ7" — short, human-shareable

export type SeatRole = 'player' | 'spectator';

export interface RoomMember {
  /** Stable per-connection identity, survives reconnects via `reconnectToken`. */
  clientId: string;
  /** Display name shown in the lobby and at the table. */
  name: string;
  role: SeatRole;
  /** Seat index once the game starts; null while in the lobby / spectating. */
  seatIndex: number | null;
  /** True for the member who controls game settings and the Start button. */
  isHost: boolean;
  connected: boolean;
  /** 'ai' for a server-side bot occupying a seat; 'human' for real clients. */
  type: 'human' | 'ai';
  /** Whitelisted emoji avatar id (see core/avatars). */
  avatar?: string;
  /**
   * Uploaded server avatar (Stage 17.3): a SAME-ORIGIN, versioned URL
   * (`/api/avatar/<id>.webp?v=<n>`) for a signed-in human with a stored avatar, or
   * absent. Never encoded image bytes, never a remote URL, never the OAuth picture,
   * never the local-only image. The client validates it (`isSafeAvatarImageUrl`)
   * before use and falls back to `avatar` (emoji) on any miss/404.
   */
  avatarImageUrl?: string | null;
  /** Profile level + worn look of a human with an account (Stage 45); absent otherwise. */
  level?: PublicLevel | null;
}

/**
 * Authoritative turn-timer identity + deadline (Stage 37.5). The room owns ONE
 * deadline per timed human turn; every client counts down to `deadlineAt` (an epoch
 * ms), correcting for clock skew via `serverNow`. `revision` is the stable turn
 * identity — it changes ONLY on a real gameplay transition to a new turn, never on a
 * reload/reconnect/rebroadcast, so those never reset or extend the countdown.
 * `deadlineAt` is null when no human is on a room timer (timer off / public screen).
 * Carries NO cards / tokens / user ids.
 */
export interface RoomTimerInfo {
  deadlineAt: number | null;
  revision: number;
  serverNow: number;
}

export interface RoomSnapshot {
  code: RoomCode;
  members: RoomMember[];
  /** Which game this room runs (default 'king'). Lets the client pick the UI. */
  gameType: GameType;
  /** Durak variant ('simple' | 'transfer'); undefined for King. */
  variant?: DurakVariant;
  /** Deberc match target ('small' 510 | 'big' 1020); undefined for King/Durak. */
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
  /** Hearts match target (50 | 100); undefined (→ 100) for other games. */
  heartsTargetScore?: number;
  /** Bot difficulty (Stage 46.0) for every game; undefined (→ 'normal') for legacy rooms. */
  botLevel?: BotLevel;
  /** When the current match was dealt (server ms) — the in-game «time played» clock (47.1). */
  matchStartedAt?: number;
  /** Poker recovery public status (§16, 37.7.6): 'settlement_pending' added — the previous
   *  match's refund is not yet confirmed (temporarily unavailable, retries automatically). */
  /** Poker online bankroll base blinds + derived buy-in + growth (§16); undefined for
   *  other games / local / legacy rooms. `pokerBuyIn` is server-derived (100 BB). */
  pokerSmallBlind?: number;
  pokerBigBlind?: number;
  pokerBuyIn?: number;
  /** §17 — the ABSOLUTE server deadline (epoch ms) of an open between-hands rebuy window.
   *  Display only: the client renders a countdown from it and never decides anything. */
  pokerRebuyDeadlineAt?: number;
  pokerBlindGrowth?: number;
  /** Minimal PUBLIC recovery status (§16, 37.7.4) — NEVER any userId/matchId/escrow. Lets the
   *  client show a banner: the previous match was cancelled (buy-ins refunded) or the table is
   *  frozen (temporarily unavailable). Omitted once a fresh match starts. */
  pokerRecovery?: 'cancelled' | 'frozen' | 'settlement_pending' | 'payout_pending' | 'stats_pending';
  /**
   * (38.0.8) Whether the CURRENT paid match counts towards Poker stats/leaderboard/
   * achievements, so every seat can see "Ranked" / "Unranked". This is the ONLY thing the
   * anti-dumping policy ever makes public: no reason, no threshold, no history, no opponent
   * identity, no risk flag. Undefined for local/other games and before a match is funded.
   */
  pokerStatsEligible?: boolean;
  /** Game settings chosen by the host before Start. (Durak allows 2.) */
  playerCount: 2 | 3 | 4 | 5 | 6;
  modeSelectionType: 'fixed' | 'dealer_choice';
  /** Per-turn timer in seconds (0 = off). Host-set in the lobby. */
  turnTimerSec: number;
  /** True once the host has started the game. */
  started: boolean;
  /**
   * Whether the room requires a join password. The password itself (and its
   * hash/salt) is NEVER included in a snapshot — only this boolean flag.
   */
  hasPassword: boolean;
}

/**
 * Public, privacy-safe summary of a room for the discovery list. Contains ONLY
 * non-sensitive fields — never reconnectToken, password/hash/salt, gameState,
 * hands, dealLog or seeds. `hostAvatar` is a whitelisted emoji id (sanitized at
 * the source, never free text), so it can never carry HTML/script.
 */
export interface RoomSummary {
  code: RoomCode;
  hostName: string;
  /** Whitelisted emoji avatar id of the host (sanitized; safe to render). */
  hostAvatar: string;
  /** Whether the host currently has a live socket (MVP connection-quality cue). */
  hostConnected: boolean;
  /** Which card game this room runs (King, Durak, Deberc, or Tarneeb). */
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
  /** Hearts match target (50 | 100); undefined (→ 100) for other games. */
  heartsTargetScore?: number;
  /** Bot difficulty (Stage 46.0) for every game; undefined (→ 'normal') for legacy rooms. */
  botLevel?: BotLevel;
  /** Poker online bankroll stakes for the browser (§16): PUBLIC blinds + derived
   *  buy-in + growth only — never any wallet balance / userId / match id. */
  pokerSmallBlind?: number;
  pokerBigBlind?: number;
  pokerBuyIn?: number;
  pokerBlindGrowth?: number;
  playerCount: 2 | 3 | 4 | 5 | 6;
  occupiedSeats: number;
  hasPassword: boolean;
  /** lobby = joinable; full = lobby with no free seats; in_game = started. */
  status: 'lobby' | 'full' | 'in_game';
  updatedAt: number;
}

/**
 * One room chat message (Stage 7). EPHEMERAL room-social state — NOT part of the
 * game reducer/state and NOT persisted long-term (kept only in a small per-room
 * in-memory ring buffer). `clientId` identifies the sender's connection for the
 * UI; it is NOT a userId/session/token. `text` is already sanitised + censored
 * by the server before broadcast.
 */
/**
 * A whitelisted chat sticker attached to a message. The server ALWAYS fills this
 * from `chatMediaCatalog` (by the client-sent `mediaId`) — the client never
 * supplies `src`/`type`/`label`. `src` is a same-origin `/chat-media/…` path
 * (no data:/external URL, no HTML).
 */
export interface ChatMedia {
  id: string;
  src: string;
  type: 'gif' | 'image';
  label: string;
}

export interface ChatMessage {
  id: string;
  clientId: string;
  name: string;
  avatar: string;
  text: string;
  seatIndex: number | null;
  createdAt: number;
  /** Present on a sticker message; `text` is then empty. Server-approved only. */
  media?: ChatMedia;
}

// ---------------------------------------------------------------------------
// Client → Server messages
// ---------------------------------------------------------------------------

export type ClientMessage =
  | { t: 'CREATE_ROOM'; name: string; playerCount?: 2 | 3 | 4 | 5 | 6; modeSelectionType: 'fixed' | 'dealer_choice'; password?: string; avatar?: string; turnTimerSec?: number; gameType?: GameType; variant?: DurakVariant; matchSize?: DebercMatchSize; tarneebVariant?: TarneebVariant; tarneebTargetScore?: number; preferansRules?: PreferansRuleOptions; tarneebRules?: TarneebRuleOptions; fiftyOneEliminationScore?: number; heartsTargetScore?: number; pokerSmallBlind?: number; pokerBigBlind?: number; pokerBlindGrowth?: number; botLevel?: BotLevel }
  | { t: 'JOIN_ROOM'; code: RoomCode; name: string; role?: SeatRole; password?: string; avatar?: string }
  | { t: 'RECONNECT'; code: RoomCode; reconnectToken: string }
  /**
   * Cross-device reclaim (Stage 36.0): a signed-in player resumes their OWN seat in
   * `code` from a DIFFERENT device — no reconnect token required. The server matches
   * the authoritative session userId (resolved from the cookie, never client-supplied);
   * a fresh reconnect token is minted for the new device. Guests (no userId) are refused.
   */
  | { t: 'RECLAIM_ROOM'; code: RoomCode }
  /**
   * Cross-device discovery (Stage 36.0): "which rooms does this signed-in account have a
   * seat in?" Replied with MY_ROOMS (privacy-safe: codes + game type + started only).
   */
  | { t: 'FIND_MY_ROOMS' }
  /** Stage 59: sit at my table of the current round of tournament `code` (signed-in only). */
  | { t: 'TOURNAMENT_SEAT'; code: string; name: string; avatar?: string }
  /** Host-only: set the per-turn timer (seconds; 0 = off) before the game starts. */
  | { t: 'SET_TIMER'; turnTimerSec: number }
  /** Discovery: request the public room list (no session required). */
  | { t: 'LIST_ROOMS' }
  | { t: 'LEAVE_ROOM' }
  /** Host-only: remove another member (human or bot) before the game starts. */
  | { t: 'KICK_MEMBER'; clientId: string }
  /** Host-only: add a server-side AI bot to a free player seat before start. */
  | { t: 'ADD_BOT' }
  | { t: 'UPDATE_SETTINGS'; playerCount?: 2 | 3 | 4 | 5 | 6; modeSelectionType?: 'fixed' | 'dealer_choice' }
  /**
   * Host starts the game. (38.0.8) `pokerUnrankedConfirmed` is the ONLY thing the client may
   * say about ranking, and it is a pure ACKNOWLEDGEMENT — never a request. The server
   * recomputes the ranked/unranked decision from durable evidence under its own lock right
   * before the debit; a client can neither ask for `ranked: true` nor skip the check.
   */
  | { t: 'START_GAME'; pokerUnrankedConfirmed?: boolean }
  /** A request to mutate game state; the authority validates and applies it. */
  | { t: 'ACTION_REQUEST'; action: AnyGameAction }
  /**
   * Host-authoritative relay mode (the shipped server): the host applies the
   * reducer locally and pushes the new authoritative state for the server to
   * redact and broadcast. Ignored from non-host members. In the fully
   * server-authoritative target this message disappears — the server owns the
   * reducer and derives state from ACTION_REQUESTs itself.
   */
  | { t: 'HOST_STATE'; state: GameState | null }
  /** Room-social (Stage 7): send a whitelisted emoji reaction (server cooldown). */
  | { t: 'SEND_REACTION'; emoji: string }
  /**
   * Room-social (Stage 7): send a chat message (server filters + rate-limits).
   * (38.0.16) `mediaId` optionally attaches ONE whitelisted sticker to the SAME message,
   * so a player can write a line and finish it with an animated sticker without sending
   * two. The id is resolved against the catalog server-side exactly as `SEND_CHAT_MEDIA`
   * does — a client still never supplies a src, a URL or markup. A message with neither
   * text nor media is rejected.
   */
  | { t: 'SEND_CHAT'; text: string; mediaId?: string }
  /** Room-social (Stage 11): send a whitelisted sticker by catalog id (server
   *  resolves the id → approved media; rejects unknown ids; same chat rate limit). */
  | { t: 'SEND_CHAT_MEDIA'; mediaId: string }
  /**
   * Friends (Stage 25.2): invite an ONLINE friend to MY CURRENT room. Carries only the
   * target userId — the room code is derived SERVER-side from the sender's own room (so
   * a client can never invite to an arbitrary room). The server verifies the sender is
   * authenticated, in a room, and an accepted friend of the target. NEVER sends audio.
   */
  | { t: 'FRIEND_INVITE'; toUserId: string }
  /**
   * Voice chat SIGNALING (Stage 25.3) — the server is a room-scoped RELAY only; NO audio,
   * NO SDP/ICE inspection beyond a size cap, NO persistence. Voice membership = being a
   * member of the socket's current room (guests allowed); the room is derived server-side.
   * SDP/ICE are opaque strings the peers exchange to open a direct WebRTC connection (25.4).
   */
  | { t: 'VOICE_JOIN' }
  | { t: 'VOICE_LEAVE' }
  | { t: 'VOICE_SIGNAL_OFFER'; toClientId: string; sdp: string }
  | { t: 'VOICE_SIGNAL_ANSWER'; toClientId: string; sdp: string }
  | { t: 'VOICE_SIGNAL_ICE'; toClientId: string; candidate: string }
  | { t: 'VOICE_MUTE_STATE'; muted: boolean }
  /**
   * Rematch / "Play again" for an ONLINE room (Stage 25.9). After the game finishes, a seated
   * human presses Play again → READY. When ALL connected humans are ready (bots are always
   * ready), the server restarts the SAME game (same gameType/options/seats) in the SAME room.
   * DECLINE clears the pending readiness. No payload beyond the type — the server derives the
   * room + sender from the socket; carries no token/session/email.
   */
  | { t: 'REMATCH_READY' }
  | { t: 'REMATCH_DECLINE' }
  /**
   * Between-hands REBUY for an ONLINE bankroll table (§17, Stage 38.0.3C). The payload is
   * DELIBERATELY EMPTY: a rebuy moves real chips, so nothing about it may come from the
   * client. The server derives the room from the socket's session, the userId from the
   * authenticated non-guest account, the seat from authoritative membership, the matchId
   * from the room's BOUND escrow, the hand number from the authoritative state, and the
   * amount from `room.pokerBuyIn`. Any extra field is ignored (and asserted against in
   * tests). Never routed through the generic ACTION_REQUEST path.
   */
  | { t: 'POKER_REBUY_REQUEST' }
  | { t: 'POKER_REBUY_DECLINE' }
  /**
   * PERMANENT forfeit of an ACTIVE online non-Poker match (Stage 38.0.5). Deliberately
   * DISTINCT from the two existing exits, and never a reuse of either:
   *  - `LEAVE_ROOM`             — LOBBY only: frees the seat, no loss, no replacement bot;
   *  - "Back to menu"           — drops the socket only: the seat stays RECONNECTABLE;
   *  - `LEAVE_GAME_PERMANENTLY` — IRREVERSIBLE: a durable technical loss is recorded, the
   *    seat is taken over by an AI (or the room closes if no human remains), and the old
   *    reconnect identity is annulled.
   * The payload is EMPTY by design: the server derives the room from the socket's session,
   * the seat from authoritative membership, the account from the session cookie, and the
   * match from the room's frozen metadata. Answered with `PERMANENT_LEAVE_ACCEPTED` — the
   * client must not drop its session until that ACK arrives.
   */
  | { t: 'LEAVE_GAME_PERMANENTLY' }
  | { t: 'PING' }
  /**
   * Stage 52.7 — the store app went to the background (`active: false`) or came back.
   * Stored per socket; only decides whether a "your turn" / invite push is sent. The
   * website never sends it.
   */
  | { t: 'APP_STATE'; active: boolean };

// ---------------------------------------------------------------------------
// Server → Client messages
// ---------------------------------------------------------------------------

export type ServerMessage =
  /** §17 PRIVATE rebuy result — sent ONLY to the requester, so their wallet balance
   *  refreshes without a reload. Never broadcast; carries no userId/matchId/ledger key. */
  | { t: 'POKER_REBUY_RESULT'; balance: number; applied: boolean }
  /**
   * The AUTHORITATIVE acknowledgement of `LEAVE_GAME_PERMANENTLY` (Stage 38.0.5). Sent
   * ONLY after the durable forfeit committed AND the seat transition (AI takeover or room
   * close) was applied and persisted. Carries NO payload: no match id, no account id, no
   * seat, no stats — the client needs only "it is done, you may drop your session now".
   * Until it arrives the client keeps its session (so a failed attempt is retryable and
   * the reconnectable Back-to-menu exit still works).
   */
  | { t: 'PERMANENT_LEAVE_ACCEPTED' }
  /** Sent right after CREATE/JOIN/RECONNECT — carries the caller's identity. */
  | { t: 'WELCOME'; clientId: string; reconnectToken: string; room: RoomSnapshot }
  /** Lobby changed (someone joined/left, settings changed). */
  | { t: 'ROOM_UPDATE'; room: RoomSnapshot }
  /** Reply to LIST_ROOMS — public summaries only. */
  | { t: 'ROOMS_LIST'; rooms: RoomSummary[] }
  /** Reply to FIND_MY_ROOMS (Stage 36.0) — the signed-in caller's OWN active rooms,
   *  privacy-safe (code, game, lobby/in-game, seat COUNT, last activity — NO tokens,
   *  hands, game state, or other identities), for a "resume your game?" prompt. */
  | { t: 'MY_ROOMS'; rooms: { code: RoomCode; gameType: GameType; started: boolean; players: number; updatedAt: number }[] }
  /**
   * Authoritative game state. `state` is already redacted for the recipient
   * (only their own hand is populated) — see `redactStateFor`. `timer` carries the
   * authoritative turn-timer identity + deadline (Stage 37.5) so every client counts
   * down to the SAME server deadline (survives reload/reconnect); omitted by legacy
   * senders / when there is no active timer.
   */
  | { t: 'STATE_UPDATE'; state: AnyGameState | null; timer?: RoomTimerInfo }
  /**
   * Relay mode only: the server forwards another member's ACTION_REQUEST to
   * the host (the authority), tagged with the requesting seat so the host can
   * verify it was that player's turn before applying the reducer.
   */
  | { t: 'ACTION_FORWARD'; action: GameAction; fromSeat: number | null }
  /** (Stage 51.6) The app build is older than the server's MIN_APP_VERSION; the socket closes 4426. */
  | { t: 'UPDATE_REQUIRED' }
  /** A request was rejected (not your turn, illegal move, room full, …). */
  /** (38.0.8) `retryAfterSeconds` accompanies a cooldown refusal — an approximate wait only,
   *  never an opponent identity, a pair, a threshold or a history. */
  | { t: 'ERROR'; code: ErrorCode; message: string; retryAfterSeconds?: number }
  /** The host removed this client from the room (before game start). */
  | { t: 'KICKED'; reason: 'HOST_REMOVED' | 'ADMIN_CLOSED' | 'BANNED' }
  /** Room-social broadcast: a member sent a whitelisted reaction (transient UI). */
  | { t: 'REACTION'; clientId: string; name: string; avatar: string; emoji: string; seatIndex: number | null; at: number }
  /** Room-social broadcast: a new (sanitised) chat message for everyone in room. */
  | { t: 'CHAT'; message: ChatMessage }
  /** Recent chat for a freshly joined/reconnected client (last N, server-capped). */
  | { t: 'CHAT_HISTORY'; messages: ChatMessage[] }
  /**
   * Friends (Stage 25.2): a friend invited you to their room. Delivered to the target's
   * live sockets. Carries ONLY public routing info — the room code (already the public
   * join secret), the inviter's display name + userId, and the game type. NEVER an email,
   * session, token, or reconnect token. The client shows a Join / Dismiss toast; Join
   * opens the EXISTING Join flow prefilled — it never auto-joins.
   */
  | { t: 'FRIEND_INVITE_RECEIVED'; fromUserId: string; fromName: string; code: RoomCode; gameType: GameType; at: number }
  /** Friends (Stage 25.2): a friend's presence changed (online/offline) — public only. */
  | { t: 'FRIEND_PRESENCE'; updates: Array<{ userId: string; online: boolean }> }
  /**
   * Rematch progress (Stage 25.9) — broadcast to the room while a rematch is pending. `ready` is
   * the list of member clientIds (public routing ids, already in the room snapshot) who pressed
   * Play again; `needed` is the count of connected human players whose consent is required. When
   * `ready.length >= needed` the server restarts the game (clients then receive a fresh state).
   * No token/session/email. */
  | { t: 'REMATCH_STATE'; ready: string[]; needed: number }
  /**
   * Voice signaling relay (Stage 25.3) — public routing fields only (clientId, display
   * name, muted). The OFFER/ANSWER/ICE relays are delivered ONLY to the single target peer
   * (never broadcast); mute state broadcasts to the room's voice peers. No email/token/audio.
   */
  | { t: 'VOICE_PEERS'; peers: Array<{ clientId: string; name: string; muted: boolean }> }
  | { t: 'VOICE_PEER_JOINED'; clientId: string; name: string; muted: boolean }
  | { t: 'VOICE_PEER_LEFT'; clientId: string }
  | { t: 'VOICE_SIGNAL_OFFER'; fromClientId: string; sdp: string }
  | { t: 'VOICE_SIGNAL_ANSWER'; fromClientId: string; sdp: string }
  | { t: 'VOICE_SIGNAL_ICE'; fromClientId: string; candidate: string }
  | { t: 'VOICE_MUTE_STATE'; clientId: string; muted: boolean }
  | { t: 'PONG' };

export type ErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'NAME_TAKEN'
  | 'BAD_PASSWORD'
  | 'GAME_ALREADY_STARTED'
  | 'NOT_YOUR_TURN'
  | 'ILLEGAL_ACTION'
  | 'NOT_HOST'
  /** The client was removed from the room by the host (UI message key). */
  | 'KICKED_BY_HOST'
  /** An admin closed the room (Stage 44.0). */
  | 'ROOM_CLOSED_BY_ADMIN'
  /** The account was banned by an admin (Stage 44.0). */
  | 'BANNED'
  /** Reaction cooldown / chat rate limit not elapsed yet (Stage 7). */
  | 'RATE_LIMITED'
  /** Chat message had nothing safe to send after filtering (Stage 7). */
  | 'MESSAGE_BLOCKED'
  /** Friend room-invite failed: the target has no live socket (Stage 25.7). */
  | 'FRIEND_NOT_ONLINE'
  /** Friend room-invite failed: the two users are not accepted friends (Stage 25.7). */
  | 'NOT_FRIENDS'
  /** Friend room-invite failed: the sender is not currently in a room (Stage 25.7). */
  | 'NOT_IN_ROOM'
  /** Bankroll poker (§16): a seat lacks the buy-in / the wallet economy failed. Also the
   *  §17 rebuy refusal when the wallet cannot cover it — nothing is ever debited. */
  | 'INSUFFICIENT_CHIPS'
  /** Bankroll poker (§16): the table is human-only / a seat is not signed in. */
  | 'NOT_SIGNED_IN'
  /** Bankroll poker (§16, 37.7.4): the chip economy (DB) is unavailable — table frozen. */
  | 'ECONOMY_UNAVAILABLE'
  /** Bankroll poker (§16, 37.7.6): the previous match's settlement (refund) is not yet
   *  confirmed — the table is temporarily unavailable and retries automatically. */
  | 'SETTLEMENT_PENDING'
  /** A rebuy was refused: the window is closed/expired, the seat is not eligible, the
   *  decision is already made, the caller is not the seat's authenticated owner (§17), or
   *  (38.0.8) the seat has spent its anti-dumping rebuy allowance for this match. */
  | 'REBUY_NOT_ALLOWED'
  /**
   * (38.0.8) Anti-dumping: two of the candidate players settled a PAID Poker match together
   * too recently, so no new paid table may start for this line-up yet. RETRYABLE and totally
   * inert: nothing was debited, no match id was minted, no escrow/state changed, and no
   * refund or payout is affected. The accompanying `retryAfterSeconds` is an approximate
   * wait — the message never names an opponent, a pair, a count or a threshold.
   */
  | 'POKER_PAIR_COOLDOWN'
  /**
   * (38.0.8) Anti-dumping: this line-up has already had its ranked matches for the UTC day,
   * so the table would be UNRANKED (it still plays and still pays out — it just does not
   * count towards stats/leaderboard/achievements). Nothing is debited until the HOST
   * explicitly re-sends START with `pokerUnrankedConfirmed: true`.
   */
  | 'POKER_UNRANKED_CONFIRM_REQUIRED'
  /**
   * A permanent leave (Stage 38.0.5) could NOT be accepted. Fail-closed and RETRYABLE:
   * nothing changed — the seat, the room, the reconnect token and the saved session are
   * all intact, and the reconnectable "Back to menu" exit still works. Used for a lobby /
   * spectator / Poker / already-left request, and for a durable-forfeit write that could
   * not be committed (no chip- or account-specific detail is ever revealed).
   */
  | 'PERMANENT_LEAVE_UNAVAILABLE'
  | 'BAD_MESSAGE';

// ---------------------------------------------------------------------------
// Privacy: redact hands the recipient is not allowed to see
// ---------------------------------------------------------------------------

/**
 * Returns a copy of `state` where every hand except `viewerPlayerId`'s is
 * replaced by an array of face-down placeholders of the same length. Card
 * counts stay visible (needed for the UI) but ranks/suits are hidden.
 *
 * The authority must call this before sending STATE_UPDATE to each client so
 * a tampered client can never read an opponent's hand off the wire.
 */
export function redactStateFor(
  state: GameState | null,
  viewerPlayerId: string | null,
): GameState | null {
  if (!state) return null;
  const hidden = { suit: 'spades', rank: '?', value: 0 } as unknown as GameState['players'][number]['hand'][number];
  const dealerId = state.players[state.dealerIndex]?.id ?? null;
  const isDealer = viewerPlayerId != null && viewerPlayerId === dealerId;
  // Collected (won) cards are revealed to everyone only once the round is over.
  const roundOver = state.status === 'round_scoring' || state.status === 'game_finished';

  // Each player only sees their OWN collected cards during the round; everyone
  // sees all collected cards once the round is scored.
  const collectedCards: Record<string, typeof state.currentRound.collectedCards[string]> = {};
  for (const [pid, cards] of Object.entries(state.currentRound.collectedCards)) {
    collectedCards[pid] = (roundOver || pid === viewerPlayerId) ? cards : [];
  }

  return {
    ...state,
    players: state.players.map((p) =>
      p.id === viewerPlayerId
        ? p
        : { ...p, hand: p.hand.map(() => hidden) },
    ),
    // The dealer's kitty-exchange working set is private to the dealer.
    kittyForExchange: isDealer ? state.kittyForExchange : state.kittyForExchange.map(() => hidden),
    currentRound: {
      ...state.currentRound,
      collectedCards,
      // The discard is private to the dealer (others get an empty array).
      discard: isDealer ? state.currentRound.discard : [],
      // The kitty is never shown directly — and during Trump it stays pending
      // (untaken) until the suit is chosen, so it must not leak to anyone,
      // including the dealer, before then. The dealer interacts with it via
      // `kittyForExchange` once taken. Redact it for every viewer.
      kitty: [],
    },
  };
}
