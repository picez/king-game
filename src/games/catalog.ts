/**
 * Public game catalog.
 *
 * Every card game enters through this registry instead of scattering string
 * literals across room discovery, stats, and settings. King is the default;
 * King, Durak, Deberc, Tarneeb, Preferans, 51 (Syrian 51), Poker and Hearts are
 * all fully playable (`available`) — local + server-authoritative online, each recording
 * its own per-`game_type` stats.
 */

export const GAME_TYPES = ['king', 'durak', 'deberc', 'tarneeb', 'preferans', 'fifty-one', 'poker', 'hearts'] as const;

export type GameType = typeof GAME_TYPES[number];

/**
 * Playability status surfaced to the client:
 *  - 'available'   → fully playable + released (King, Durak, Deberc, Tarneeb,
 *                    Preferans, 51);
 *  - 'coming_soon' → registered but not startable in any mode (none today);
 *  - 'experimental'→ playable but not fully released (none today — 51 graduated to
 *                    `available` at Stage 30.7).
 */
export type GameAvailability = 'available' | 'coming_soon' | 'experimental';

export interface GameCatalogEntry {
  id: GameType;
  /** Translation key for the full display name. */
  titleKey: string;
  /** Translation key for compact labels, e.g. the room browser. */
  shortTitleKey: string;
  minPlayers: number;
  maxPlayers: number;
  defaultPlayerCount: 2 | 3 | 4 | 5 | 6;
  supportsLocal: boolean;
  supportsOnline: boolean;
  supportsBots: boolean;
  /** Whether the game can actually be started yet (gates the menu). */
  status: GameAvailability;
  rulesDoc: string;
}

export const DEFAULT_GAME_TYPE: GameType = 'king';

export const GAME_CATALOG = {
  king: {
    id: 'king',
    titleKey: 'gameType.king',
    shortTitleKey: 'gameType.king',
    minPlayers: 3,
    maxPlayers: 4,
    defaultPlayerCount: 4,
    supportsLocal: true,
    supportsOnline: true,
    supportsBots: true,
    status: 'available',
    rulesDoc: 'KING_RULES.md',
  },
  durak: {
    id: 'durak',
    titleKey: 'gameType.durak',
    shortTitleKey: 'gameType.durak',
    minPlayers: 2,
    maxPlayers: 6,          // 6 × 6 = the whole 36-card deck; the last card dealt is trump (Stage 41.6)
    defaultPlayerCount: 2,
    supportsLocal: true,    // local play (Stage 9.3)
    supportsOnline: true,   // server-authoritative online rooms (Stage 9.6)
    supportsBots: true,     // the pure core has a working bot
    status: 'available',    // released (Stage 9.13 audit); stats recorded (DURAK-1)
    rulesDoc: 'DURAK_RULES.md',
  },
  deberc: {
    id: 'deberc',
    titleKey: 'gameType.deberc',
    shortTitleKey: 'gameType.deberc',
    minPlayers: 3,          // 3 = each for self; 4 = two teams of 2 (DEBERC_RULES §3)
    maxPlayers: 4,
    defaultPlayerCount: 3,
    supportsLocal: true,    // local play (Stage 4)
    supportsOnline: true,   // server-authoritative online rooms (Stage 4)
    supportsBots: true,     // pure core has a working bot (Stage 3 soak)
    status: 'available',    // integrated Stage 4; match size (small/big) picked per game
    rulesDoc: 'DEBERC_RULES.md',
  },
  tarneeb: {
    id: 'tarneeb',
    titleKey: 'gameType.tarneeb',
    shortTitleKey: 'gameType.tarneeb',
    minPlayers: 4,          // fixed 2×2 partnerships, seats 0/2 vs 1/3 (TARNEEB_RULES §2)
    maxPlayers: 4,
    defaultPlayerCount: 4,
    supportsLocal: true,    // Stage 10.3: local hot-seat UI (1 human + 3 bots)
    supportsOnline: true,   // Stage 10.5: server-authoritative online rooms
    supportsBots: true,     // pure core has a working bot (Stage 10.1 soak)
    status: 'available',    // Stage 10.8: released — records stats, no experimental tag
    rulesDoc: 'TARNEEB_RULES.md',
  },
  preferans: {
    id: 'preferans',
    titleKey: 'gameType.preferans',
    shortTitleKey: 'gameType.preferans',
    minPlayers: 3,          // 3-player only (PREFERANS_RULES §2)
    maxPlayers: 3,
    defaultPlayerCount: 3,
    supportsLocal: true,    // Stage 19.3: local prototype (1 human + 2 bots)
    supportsOnline: true,   // Stage 19.5: server-authoritative online rooms
    supportsBots: true,     // pure core has a working deterministic bot (Stage 19.1)
    status: 'available',    // Stage 19.7: released — local + online + score-only stats
    rulesDoc: 'PREFERANS_RULES.md',
  },
  'fifty-one': {
    id: 'fifty-one',
    titleKey: 'gameType.fifty-one',
    shortTitleKey: 'gameType.fifty-one',
    minPlayers: 2,          // 2–6 players, each on their own side (51_RULES §2)
    maxPlayers: 6,          // Stage 43.2: 5–6 seats play with 3 decks
    defaultPlayerCount: 4,  // social table default (2–4 all supported by the core)
    supportsLocal: true,    // Stage 30.3: local play (1 human + bots)
    supportsOnline: true,   // Stage 30.5: server-authoritative online rooms
    supportsBots: true,     // pure core has a deterministic greedy bot (Stage 30.1)
    status: 'available',    // Stage 30.7: released — local + online + stats + favorite + achievement
    rulesDoc: '51_RULES.md',
  },
  poker: {
    id: 'poker',
    titleKey: 'gameType.poker',
    shortTitleKey: 'gameType.poker',
    minPlayers: 2,          // No-Limit Texas Hold'em, 2–6 seats (POKER_RULES §1)
    maxPlayers: 6,          // the shared room cap MAX_PLAYERS rose 5→6 for poker
    defaultPlayerCount: 4,  // social table default (heads-up..6-max all supported)
    supportsLocal: true,    // Stage 37.4: local pass-and-play (1 human + bots)
    supportsOnline: true,   // Stage 37.4: server-authoritative online rooms
    supportsBots: true,     // pure core has a deterministic fair bot (Stage 37.4)
    status: 'available',    // Stage 37.4: released — local + online + stats + favorite + achievement
    rulesDoc: 'POKER_RULES.md',
  },
  hearts: {
    id: 'hearts',
    titleKey: 'gameType.hearts',
    shortTitleKey: 'gameType.hearts',
    minPlayers: 4,          // classic Hearts: exactly 4, each for themselves (HEARTS_RULES §1)
    maxPlayers: 4,
    defaultPlayerCount: 4,
    supportsLocal: true,    // local play (1 human + 3 bots) — the screen lands in phase 2
    supportsOnline: true,   // server-authoritative online rooms
    supportsBots: true,     // pure core has a deterministic bot + easy/hard levels
    status: 'available',    // the 8th table game (the solitaire Hearts vs bots stays separate)
    rulesDoc: 'HEARTS_RULES.md',
  },
} satisfies Record<GameType, GameCatalogEntry>;

export function isGameType(value: unknown): value is GameType {
  return typeof value === 'string' && (GAME_TYPES as readonly string[]).includes(value);
}

/**
 * Any input → a valid game id, falling back to King (the default) when the value
 * is unknown/unavailable. Used for the "favorite game" profile preference so a
 * stale or bad stored value never breaks the Local/Host picker (Stage 13.3).
 */
export function normalizeFavoriteGame(value: unknown): GameType {
  return isGameType(value) ? value : DEFAULT_GAME_TYPE;
}

export function getGameCatalogEntry(value: unknown): GameCatalogEntry | null {
  return isGameType(value) ? GAME_CATALOG[value] : null;
}

/**
 * Public, privacy-safe shape of one catalog entry — exactly what `GET /api/games`
 * returns and what the menu's game selector consumes. `title`/`shortTitle` are
 * i18n KEYS (the server is language-agnostic; the client resolves them with
 * `t()`). Intentionally omits any internal field (e.g. `rulesDoc`).
 */
export interface PublicGameEntry {
  id: GameType;
  title: string;
  shortTitle: string;
  minPlayers: number;
  maxPlayers: number;
  defaultPlayerCount: 2 | 3 | 4 | 5 | 6;
  supportsLocal: boolean;
  supportsOnline: boolean;
  supportsBots: boolean;
  status: GameAvailability;
}

/** The static catalog mapped to the public API shape (no private fields). */
export function publicGameCatalog(): PublicGameEntry[] {
  return GAME_TYPES.map((id) => {
    const e = GAME_CATALOG[id];
    return {
      id: e.id,
      title: e.titleKey,
      shortTitle: e.shortTitleKey,
      minPlayers: e.minPlayers,
      maxPlayers: e.maxPlayers,
      defaultPlayerCount: e.defaultPlayerCount,
      supportsLocal: e.supportsLocal,
      supportsOnline: e.supportsOnline,
      supportsBots: e.supportsBots,
      status: e.status,
    };
  });
}
