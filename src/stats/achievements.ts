// ---------------------------------------------------------------------------
// Achievements / player badges (Stage 16.0) — a PURE, derived-from-stats catalog.
//
// Every badge is computed on the client from the same read-only per-game stats
// the Profile already fetches (KingStats / DurakStats / DebercStats / TarneebStats).
// There is NO new DB column, no server route, no write path, and nothing based on
// private/card-level or ephemeral social data — a badge is just a boolean over the
// public aggregate counters. Missing/unloaded stats degrade to "locked" (false).
//
// This is the foundation only: no real-time unlock popups in this stage.
// ---------------------------------------------------------------------------

import type { GameType } from '../games/catalog';
import type { KingStats, DurakStats, DebercStats, TarneebStats, PreferansStats, FiftyOneStats, PokerStats, HeartsStats } from '../net/statsApi';
import { totals as solitaireTotals, variantStats as solitaireVariant, type SolitaireStats } from '../solitaire/stats';
import { PATIENCE_IDS, VARIANT_KEYS as SOLITAIRE_VARIANTS, solitaireOf, type VariantKey } from '../solitaire/engine';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic';

/**
 * A combined snapshot of the user's per-game stats. Any game may be `null` when
 * its stats haven't loaded / aren't available (no session, DB off, error) — the
 * evaluators treat that as "no progress", so badges for it stay locked.
 */
export interface AllStats {
  king: KingStats | null;
  durak: DurakStats | null;
  deberc: DebercStats | null;
  /** Canonical Tarneeb (PAIRS) stats — the source for every existing Tarneeb badge
   *  and for the cross-game aggregates (All-Rounder etc.). */
  tarneeb: TarneebStats | null;
  preferans: PreferansStats | null;
  /** 51 / Syrian 51 stats (Stage 30.7 — the 6th released game). A canonical member
   *  of the cross-game aggregates (totalWins / totalGames / wonEveryGame). Missing → locked. */
  fiftyOne: FiftyOneStats | null;
  /** Poker (No-Limit Texas Hold'em) stats (Stage 37.4 — the 7th released game). A
   *  canonical member of the cross-game aggregates (totalWins / totalGames /
   *  wonEveryGame). Missing → locked. */
  poker: PokerStats | null;
  /** Hearts stats (the 8th released table game). A canonical member of the cross-game
   *  aggregates (totalWins / totalGames / wonEveryGame → All-Rounder needs a Hearts win).
   *  Missing → locked. */
  hearts: HeartsStats | null;
  /**
   * Tarneeb SOLO stats (Stage 28.6) — a SEPARATE, optional dimension (game_type
   * 'tarneeb-solo'). Only the dedicated solo badge reads it; it is intentionally
   * excluded from `totalWins` / `totalGames` / `wonEveryGame`, so Solo is never
   * required for All-Rounder and the existing badges are unchanged. Missing → locked.
   */
  tarneebSolo?: TarneebStats | null;
  /**
   * Solitaire section stats (local, per device — solitaires are single-player and
   * work offline). Feeds ONLY the 'solitaire' group; never part of the table-game
   * aggregates (totalWins / All-Rounder). Missing → locked.
   */
  solitaire?: SolitaireStats | null;
}

export interface Achievement {
  /** Stable unique id (kebab-case); also the CSS / test handle. */
  id: string;
  titleKey: string;
  descriptionKey: string;
  /** Decorative emoji glyph (no image asset added this stage). */
  icon: string;
  /** Optional game scope; omitted for cross-game (aggregate) badges. */
  gameType?: GameType;
  /** A non-table-game group (the solitaire section). Wins over `gameType` for grouping. */
  group?: 'solitaire';
  rarity: Rarity;
  /** Pure predicate over the combined stats; MUST be null-safe. */
  evaluate: (s: AllStats) => boolean;
}

export interface AchievementProgress {
  achievement: Achievement;
  earned: boolean;
}

// ── null-safe aggregate helpers ──────────────────────────────────────────────
const won = (s: { gamesWon: number } | null): number => (s ? s.gamesWon : 0);
const played = (s: { gamesPlayed: number } | null): number => (s ? s.gamesPlayed : 0);

/** The six King NEGATIVE round modes (everything except Trump). A negative mode's
 *  per-mode `totalScore` is only ever ≤ 0 (penalties), so a value < 0 means the
 *  player conceded points in that mode across their games (Stage 37.0). */
export const KING_NEGATIVE_MODES = [
  'no_tricks', 'no_hearts', 'no_jacks', 'no_queens', 'king_of_hearts', 'last_two_tricks',
] as const;

/** Total wins across every game (0 when nothing loaded). */
export function totalWins(a: AllStats): number {
  return won(a.king) + won(a.durak) + won(a.deberc) + won(a.tarneeb) + won(a.preferans) + won(a.fiftyOne) + won(a.poker) + won(a.hearts);
}
/** Total games played across every game (0 when nothing loaded). */
export function totalGames(a: AllStats): number {
  return played(a.king) + played(a.durak) + played(a.deberc) + played(a.tarneeb) + played(a.preferans) + played(a.fiftyOne) + played(a.poker) + played(a.hearts);
}
/** True only when the user has at least one win in EVERY game (all eight, all loaded). */
function wonEveryGame(a: AllStats): boolean {
  return won(a.king) >= 1 && won(a.durak) >= 1 && won(a.deberc) >= 1
    && won(a.tarneeb) >= 1 && won(a.preferans) >= 1 && won(a.fiftyOne) >= 1 && won(a.poker) >= 1
    && won(a.hearts) >= 1;
}

/** True when the user has PLAYED at least one game of every canonical game (Stage 32.1). */
function playedEveryGame(a: AllStats): boolean {
  return played(a.king) >= 1 && played(a.durak) >= 1 && played(a.deberc) >= 1
    && played(a.tarneeb) >= 1 && played(a.preferans) >= 1 && played(a.fiftyOne) >= 1 && played(a.poker) >= 1
    && played(a.hearts) >= 1;
}

/** Whether a game's contract-success is ≥ `pct` over a MINIMUM decided sample (anti-fluke). */
function contractSkill(
  s: { contractsMade: number; contractsFailed: number; contractSuccessRate: number | null } | null,
  pct: number, minDecided: number,
): boolean {
  if (!s) return false;
  const decided = s.contractsMade + s.contractsFailed;
  return decided >= minDecided && (s.contractSuccessRate ?? 0) >= pct;
}

// ── the catalog (52 badges: original 14 + Stage 32.1 (+15) + Stage 37.0 (+5)
//    + Stage 37.3 (+14, the full owner-requested pack, each backed by real
//    per-round/per-hand/per-game telemetry — never an aggregate proxy)
//    + Stage 37.4 (+4 Poker: winner / all-in survivor / big pot / royal flush)) ──

// ── solitaire helpers (local stats; null-safe) ───────────────────────────────
const solWon = (s: AllStats, k: VariantKey): number => (s.solitaire ? solitaireVariant(s.solitaire, k).won : 0);
const solWins = (s: AllStats): number => (s.solitaire ? solitaireTotals(s.solitaire).won : 0);
const solSum = (s: AllStats, f: 'cleanWins' | 'dailyWins'): number =>
  SOLITAIRE_VARIANTS.reduce((n, k) => n + (s.solitaire ? solitaireVariant(s.solitaire, k)[f] : 0), 0);
/** Distinct solitaires (not variants) with at least one win. */
export function solitairesWon(s: AllStats): number {
  const ids = new Set<string>();
  for (const k of SOLITAIRE_VARIANTS) if (solWon(s, k) > 0) ids.add(solitaireOf(k));
  return PATIENCE_IDS.filter((id) => ids.has(id)).length;
}

export const ACHIEVEMENTS: readonly Achievement[] = [
  {
    id: 'first-win', titleKey: 'ach.firstWin.title', descriptionKey: 'ach.firstWin.desc',
    icon: '🥇', rarity: 'common', evaluate: (s) => totalWins(s) >= 1,
  },
  {
    id: 'veteran', titleKey: 'ach.veteran.title', descriptionKey: 'ach.veteran.desc',
    icon: '🎖️', rarity: 'rare', evaluate: (s) => totalGames(s) >= 25,
  },
  {
    id: 'centurion', titleKey: 'ach.centurion.title', descriptionKey: 'ach.centurion.desc',
    icon: '💯', rarity: 'epic', evaluate: (s) => totalGames(s) >= 100,
  },
  {
    id: 'all-rounder', titleKey: 'ach.allRounder.title', descriptionKey: 'ach.allRounder.desc',
    icon: '🌟', rarity: 'epic', evaluate: wonEveryGame,
  },
  {
    id: 'king-winner', titleKey: 'ach.kingWinner.title', descriptionKey: 'ach.kingWinner.desc',
    icon: '👑', gameType: 'king', rarity: 'common', evaluate: (s) => won(s.king) >= 1,
  },
  {
    id: 'durak-survivor', titleKey: 'ach.durakSurvivor.title', descriptionKey: 'ach.durakSurvivor.desc',
    icon: '🃏', gameType: 'durak', rarity: 'common', evaluate: (s) => won(s.durak) >= 1,
  },
  {
    id: 'tarneeb-declarer', titleKey: 'ach.tarneebDeclarer.title', descriptionKey: 'ach.tarneebDeclarer.desc',
    icon: '📣', gameType: 'tarneeb', rarity: 'common', evaluate: (s) => (s.tarneeb ? s.tarneeb.handsAsDeclarer : 0) >= 1,
  },
  {
    id: 'preferans-declarer', titleKey: 'ach.preferansDeclarer.title', descriptionKey: 'ach.preferansDeclarer.desc',
    icon: '🎩', gameType: 'preferans', rarity: 'common', evaluate: (s) => (s.preferans ? s.preferans.handsAsDeclarer : 0) >= 1,
  },
  {
    // 51 / Syrian 51 cutthroat-rummy win (Stage 30.7) — a win empties your hand first.
    id: 'fifty-one-winner', titleKey: 'ach.fiftyOneWinner.title', descriptionKey: 'ach.fiftyOneWinner.desc',
    icon: '🀄', gameType: 'fifty-one', rarity: 'common', evaluate: (s) => won(s.fiftyOne) >= 1,
  },
  {
    id: 'tarneeb-contractor', titleKey: 'ach.tarneebContractor.title', descriptionKey: 'ach.tarneebContractor.desc',
    icon: '🤝', gameType: 'tarneeb', rarity: 'rare', evaluate: (s) => (s.tarneeb ? s.tarneeb.contractsMade : 0) >= 5,
  },
  {
    // Solo cutthroat win (Stage 28.6) — reads ONLY the separate solo dimension, so it
    // never affects the Pairs badges or All-Rounder. Locked until a solo win lands.
    id: 'tarneeb-soloist', titleKey: 'ach.tarneebSoloist.title', descriptionKey: 'ach.tarneebSoloist.desc',
    icon: '🗡️', gameType: 'tarneeb', rarity: 'common', evaluate: (s) => won(s.tarneebSolo ?? null) >= 1,
  },
  {
    id: 'deberc-meld-maker', titleKey: 'ach.debercMeldMaker.title', descriptionKey: 'ach.debercMeldMaker.desc',
    icon: '🎴', gameType: 'deberc', rarity: 'rare', evaluate: (s) => (s.deberc ? s.deberc.combinations.total : 0) >= 10,
  },
  {
    id: 'deberc-bella', titleKey: 'ach.debercBella.title', descriptionKey: 'ach.debercBella.desc',
    icon: '💍', gameType: 'deberc', rarity: 'rare', evaluate: (s) => (s.deberc ? s.deberc.combinations.bella : 0) >= 1,
  },
  {
    id: 'deberc-jackpot', titleKey: 'ach.debercJackpot.title', descriptionKey: 'ach.debercJackpot.desc',
    icon: '💰', gameType: 'deberc', rarity: 'epic', evaluate: (s) => (s.deberc ? s.deberc.jackpotCount : 0) >= 1,
  },

  // ── Stage 32.1 expansion (ACHIEVEMENTS_PLAN.md §4) — 15 derived badges ──────
  // Global
  {
    id: 'six-game-regular', titleKey: 'ach.sixGameRegular.title', descriptionKey: 'ach.sixGameRegular.desc',
    icon: '🎲', rarity: 'uncommon', evaluate: playedEveryGame,
  },
  {
    id: 'champions-circle', titleKey: 'ach.championsCircle.title', descriptionKey: 'ach.championsCircle.desc',
    icon: '🏆', rarity: 'rare', evaluate: (s) => totalWins(s) >= 25,
  },
  // King
  {
    id: 'king-regular', titleKey: 'ach.kingRegular.title', descriptionKey: 'ach.kingRegular.desc',
    icon: '♚', gameType: 'king', rarity: 'common', evaluate: (s) => played(s.king) >= 10,
  },
  {
    id: 'king-champion', titleKey: 'ach.kingChampion.title', descriptionKey: 'ach.kingChampion.desc',
    icon: '🏰', gameType: 'king', rarity: 'rare', evaluate: (s) => won(s.king) >= 10,
  },
  // Durak
  {
    id: 'durak-defender', titleKey: 'ach.durakDefender.title', descriptionKey: 'ach.durakDefender.desc',
    icon: '🛡️', gameType: 'durak', rarity: 'uncommon', evaluate: (s) => won(s.durak) >= 5,
  },
  {
    id: 'durak-regular', titleKey: 'ach.durakRegular.title', descriptionKey: 'ach.durakRegular.desc',
    icon: '🔁', gameType: 'durak', rarity: 'common', evaluate: (s) => played(s.durak) >= 10,
  },
  // Deberc — fills the missing basic Deberc win badge, plus a combination-depth badge.
  {
    id: 'deberc-winner', titleKey: 'ach.debercWinner.title', descriptionKey: 'ach.debercWinner.desc',
    icon: '🏵️', gameType: 'deberc', rarity: 'common', evaluate: (s) => won(s.deberc) >= 1,
  },
  {
    id: 'deberc-terz-collector', titleKey: 'ach.debercTerzCollector.title', descriptionKey: 'ach.debercTerzCollector.desc',
    icon: '📇', gameType: 'deberc', rarity: 'uncommon', evaluate: (s) => (s.deberc ? s.deberc.combinations.terz : 0) >= 10,
  },
  // Tarneeb (PAIRS — canonical `tarneeb`, never the separate solo dimension).
  {
    id: 'tarneeb-winner', titleKey: 'ach.tarneebWinner.title', descriptionKey: 'ach.tarneebWinner.desc',
    icon: '♠️', gameType: 'tarneeb', rarity: 'common', evaluate: (s) => won(s.tarneeb) >= 1,
  },
  {
    id: 'tarneeb-sharp-bidder', titleKey: 'ach.tarneebSharpBidder.title', descriptionKey: 'ach.tarneebSharpBidder.desc',
    icon: '🎯', gameType: 'tarneeb', rarity: 'rare', evaluate: (s) => contractSkill(s.tarneeb, 70, 10),
  },
  // Preferans — fills the missing basic Preferans win badge, plus a contract-volume badge.
  {
    id: 'preferans-winner', titleKey: 'ach.preferansWinner.title', descriptionKey: 'ach.preferansWinner.desc',
    icon: '🏅', gameType: 'preferans', rarity: 'common', evaluate: (s) => won(s.preferans) >= 1,
  },
  {
    id: 'preferans-contract-regular', titleKey: 'ach.preferansContractRegular.title', descriptionKey: 'ach.preferansContractRegular.desc',
    icon: '📜', gameType: 'preferans', rarity: 'uncommon', evaluate: (s) => (s.preferans ? s.preferans.contractsMade : 0) >= 10,
  },
  // 51
  {
    id: 'fifty-one-regular', titleKey: 'ach.fiftyOneRegular.title', descriptionKey: 'ach.fiftyOneRegular.desc',
    icon: '🧧', gameType: 'fifty-one', rarity: 'common', evaluate: (s) => played(s.fiftyOne) >= 10,
  },
  {
    id: 'fifty-one-champion', titleKey: 'ach.fiftyOneChampion.title', descriptionKey: 'ach.fiftyOneChampion.desc',
    icon: '🏮', gameType: 'fifty-one', rarity: 'rare', evaluate: (s) => won(s.fiftyOne) >= 5,
  },
  {
    // bestPenalty is the LOWEST final running penalty across games (lower is better).
    id: 'fifty-one-low-penalty', titleKey: 'ach.fiftyOneLowPenalty.title', descriptionKey: 'ach.fiftyOneLowPenalty.desc',
    icon: '🧊', gameType: 'fifty-one', rarity: 'uncommon',
    evaluate: (s) => s.fiftyOne != null && s.fiftyOne.bestPenalty != null && s.fiftyOne.bestPenalty <= 50,
  },

  // ── Stage 37.0 — new badges DERIVED FROM EXISTING STATS (no new fields) ──────
  {
    // Comedy: conceded points in EVERY one of the six King negative rounds — a
    // negative mode's per-mode total is < 0 only if you took a penalty there.
    id: 'king-all-negatives', titleKey: 'ach.kingAllNegatives.title', descriptionKey: 'ach.kingAllNegatives.desc',
    icon: '🙈', gameType: 'king', rarity: 'uncommon',
    evaluate: (s) => {
      const mb = s.king?.modeBreakdown;
      return !!mb && KING_NEGATIVE_MODES.every((m) => (mb[m]?.totalScore ?? 0) < 0);
    },
  },
  {
    // Платина (Deberc's four-in-a-row) is the rarest sequence — collect a few.
    id: 'deberc-platina-collector', titleKey: 'ach.debercPlatinaCollector.title', descriptionKey: 'ach.debercPlatinaCollector.desc',
    icon: '🎼', gameType: 'deberc', rarity: 'rare',
    evaluate: (s) => (s.deberc ? s.deberc.combinations.platina : 0) >= 3,
  },
  {
    // A single hand with 2+ combinations: total melds exceed the count of
    // hands-with-a-meld, so by pigeonhole one hand held more than one (Stage 37.0).
    id: 'deberc-multi-meld', titleKey: 'ach.debercMultiMeld.title', descriptionKey: 'ach.debercMultiMeld.desc',
    icon: '🎰', gameType: 'deberc', rarity: 'uncommon',
    evaluate: (s) => {
      const c = s.deberc?.combinations;
      return !!c && c.handsWithMeld >= 1 && c.total > c.handsWithMeld;
    },
  },
  {
    // Comedy: finished a game with a NEGATIVE team total (worst final ≤ -1). Pairs
    // only — `tarneeb` is the canonical Pairs source (solo is never mixed in).
    id: 'tarneeb-negative-game', titleKey: 'ach.tarneebNegativeGame.title', descriptionKey: 'ach.tarneebNegativeGame.desc',
    icon: '📉', gameType: 'tarneeb', rarity: 'uncommon',
    evaluate: (s) => s.tarneeb != null && s.tarneeb.worstGameScore != null && s.tarneeb.worstGameScore < 0,
  },
  {
    // Comedy: declared at least 3 hands and made NONE of them — every bid went down.
    id: 'tarneeb-all-bids-down', titleKey: 'ach.tarneebAllBidsDown.title', descriptionKey: 'ach.tarneebAllBidsDown.desc',
    icon: '🤡', gameType: 'tarneeb', rarity: 'uncommon',
    evaluate: (s) => s.tarneeb != null && s.tarneeb.contractsMade === 0 && s.tarneeb.contractsFailed >= 3,
  },

  // ── Stage 37.3 — the full owner-requested pack (+14) backed by REAL telemetry ──
  // King
  {
    // A perfect (score-0, took no penalised card) round in EVERY one of the six
    // negative modes — a per-round `perfectNegativeRounds[mode]` counter, not the
    // aggregate mode total (which can't isolate a single clean round).
    id: 'king-perfect-negatives', titleKey: 'ach.kingPerfectNegatives.title', descriptionKey: 'ach.kingPerfectNegatives.desc',
    icon: '😇', gameType: 'king', rarity: 'epic',
    evaluate: (s) => {
      const pnr = s.king?.perfectNegativeRounds;
      return !!pnr && KING_NEGATIVE_MODES.every((m) => (pnr[m] ?? 0) >= 1);
    },
  },
  {
    // Took EVERY trick in a Trump round (opponents all scored 0) — `trumpSweeps`.
    id: 'king-trump-sweep', titleKey: 'ach.kingTrumpSweep.title', descriptionKey: 'ach.kingTrumpSweep.desc',
    icon: '🧹', gameType: 'king', rarity: 'rare',
    evaluate: (s) => (s.king ? s.king.trumpSweeps : 0) >= 1,
  },
  {
    // Comedy: took strictly FEWER Trump-round tricks than every rival — `trumpLowTricks`.
    id: 'king-trump-fewest', titleKey: 'ach.kingTrumpFewest.title', descriptionKey: 'ach.kingTrumpFewest.desc',
    icon: '🐌', gameType: 'king', rarity: 'uncommon',
    evaluate: (s) => (s.king ? s.king.trumpLowTricks : 0) >= 1,
  },
  // Durak
  {
    // Comedy: lost as the fool who TOOK an all-sixes finishing attack — `lostBySixes`.
    id: 'durak-lose-to-sixes', titleKey: 'ach.durakLoseToSixes.title', descriptionKey: 'ach.durakLoseToSixes.desc',
    icon: '😩', gameType: 'durak', rarity: 'uncommon',
    evaluate: (s) => (s.durak ? s.durak.lostBySixes : 0) >= 1,
  },
  {
    // Finished the fool off with an all-sixes attack — `wonBySixes`.
    id: 'durak-win-by-sixes', titleKey: 'ach.durakWinBySixes.title', descriptionKey: 'ach.durakWinBySixes.desc',
    icon: '💥', gameType: 'durak', rarity: 'rare',
    evaluate: (s) => (s.durak ? s.durak.wonBySixes : 0) >= 1,
  },
  // Deberc
  {
    // Won a match without the team EVER taking a «Бейт» (об'яз under-score) mark.
    id: 'deberc-no-beyt-win', titleKey: 'ach.debercNoBeytWin.title', descriptionKey: 'ach.debercNoBeytWin.desc',
    icon: '🧿', gameType: 'deberc', rarity: 'rare',
    evaluate: (s) => (s.deberc ? s.deberc.gamesWonNoBeyt : 0) >= 1,
  },
  {
    // Comedy: finished a match with a NEGATIVE final team score (`worstGameScore < 0`).
    id: 'deberc-negative-final', titleKey: 'ach.debercNegativeFinal.title', descriptionKey: 'ach.debercNegativeFinal.desc',
    icon: '🔻', gameType: 'deberc', rarity: 'uncommon',
    evaluate: (s) => s.deberc != null && s.deberc.worstGameScore != null && s.deberc.worstGameScore < 0,
  },
  {
    // Comedy: a whole match with NO scoring meld at all — `gamesWithNoMeld`.
    id: 'deberc-no-meld-game', titleKey: 'ach.debercNoMeldGame.title', descriptionKey: 'ach.debercNoMeldGame.desc',
    icon: '🪹', gameType: 'deberc', rarity: 'uncommon',
    evaluate: (s) => (s.deberc ? s.deberc.gamesWithNoMeld : 0) >= 1,
  },
  // Tarneeb
  {
    // A whole game as declarer with ZERO failed contracts — `cleanContractGames`.
    id: 'tarneeb-clean-contract-game', titleKey: 'ach.tarneebCleanContractGame.title', descriptionKey: 'ach.tarneebCleanContractGame.desc',
    icon: '🧾', gameType: 'tarneeb', rarity: 'rare',
    evaluate: (s) => (s.tarneeb ? s.tarneeb.cleanContractGames : 0) >= 1,
  },
  {
    // Bid the maximum 13 and MADE it — `maxWinningBid` (highest bid ever made).
    id: 'tarneeb-bid-13-win', titleKey: 'ach.tarneebBid13Win.title', descriptionKey: 'ach.tarneebBid13Win.desc',
    icon: '🗻', gameType: 'tarneeb', rarity: 'epic',
    evaluate: (s) => (s.tarneeb ? s.tarneeb.maxWinningBid : 0) >= 13,
  },
  // 51
  {
    // Won a round on the very first move — `gamesWithInstantRoundWin`.
    id: 'fifty-one-instant-round', titleKey: 'ach.fiftyOneInstantRound.title', descriptionKey: 'ach.fiftyOneInstantRound.desc',
    icon: '⚡', gameType: 'fifty-one', rarity: 'rare',
    evaluate: (s) => (s.fiftyOne ? s.fiftyOne.gamesWithInstantRoundWin : 0) >= 1,
  },
  {
    // Comedy: never opened (≥51) a single round in a whole match — `gamesNeverOpened`.
    id: 'fifty-one-never-opened', titleKey: 'ach.fiftyOneNeverOpened.title', descriptionKey: 'ach.fiftyOneNeverOpened.desc',
    icon: '🚪', gameType: 'fifty-one', rarity: 'uncommon',
    evaluate: (s) => (s.fiftyOne ? s.fiftyOne.gamesNeverOpened : 0) >= 1,
  },
  {
    // Was dealt TWO jokers in one round's hand — `gamesWithTwoJokerDeal`.
    id: 'fifty-one-two-jokers', titleKey: 'ach.fiftyOneTwoJokers.title', descriptionKey: 'ach.fiftyOneTwoJokers.desc',
    icon: '🃏', gameType: 'fifty-one', rarity: 'uncommon',
    evaluate: (s) => (s.fiftyOne ? s.fiftyOne.gamesWithTwoJokerDeal : 0) >= 1,
  },
  {
    // A whole match without ever taking the flat-100 (never-opened) penalty.
    id: 'fifty-one-no-hundred', titleKey: 'ach.fiftyOneNoHundred.title', descriptionKey: 'ach.fiftyOneNoHundred.desc',
    icon: '🧼', gameType: 'fifty-one', rarity: 'rare',
    evaluate: (s) => (s.fiftyOne ? s.fiftyOne.gamesWithNoHundred : 0) >= 1,
  },
  // ── Poker (Stage 37.4 — the 7th released game). Each badge reads a public poker
  //    stat counter; missing stats → locked. ──
  {
    id: 'poker-winner', titleKey: 'ach.pokerWinner.title', descriptionKey: 'ach.pokerWinner.desc',
    icon: '♠️', gameType: 'poker', rarity: 'common', evaluate: (s) => won(s.poker) >= 1,
  },
  {
    // Won a pot after being all-in at some point in the hand — `allInsWon`.
    id: 'poker-all-in-survivor', titleKey: 'ach.pokerAllIn.title', descriptionKey: 'ach.pokerAllIn.desc',
    icon: '🎰', gameType: 'poker', rarity: 'uncommon', evaluate: (s) => (s.poker ? s.poker.allInsWon : 0) >= 1,
  },
  {
    // Won a single pot of at least 1000 chips — `biggestPot`.
    id: 'poker-big-pot', titleKey: 'ach.pokerBigPot.title', descriptionKey: 'ach.pokerBigPot.desc',
    icon: '💰', gameType: 'poker', rarity: 'rare', evaluate: (s) => (s.poker ? s.poker.biggestPot : 0) >= 1000,
  },
  {
    // Showed down a royal flush — `royalFlushCount`.
    id: 'poker-royal-flush', titleKey: 'ach.pokerRoyalFlush.title', descriptionKey: 'ach.pokerRoyalFlush.desc',
    icon: '👑', gameType: 'poker', rarity: 'epic', evaluate: (s) => (s.poker ? s.poker.royalFlushCount : 0) >= 1,
  },
  // ── Hearts (the 8th released table game). Each badge reads a public Hearts stat
  //    counter (match telemetry, never a card); missing stats → locked. ──
  {
    id: 'hearts-winner', titleKey: 'ach.heartsWinner.title', descriptionKey: 'ach.heartsWinner.desc',
    icon: '♥️', gameType: 'hearts', rarity: 'common', evaluate: (s) => won(s.hearts) >= 1,
  },
  {
    // Took all 26 points in one hand — `moonsShot`.
    id: 'hearts-moon-shooter', titleKey: 'ach.heartsMoon.title', descriptionKey: 'ach.heartsMoon.desc',
    icon: '🌙', gameType: 'hearts', rarity: 'epic', evaluate: (s) => (s.hearts?.moonsShot ?? 0) >= 1,
  },
  {
    // A whole match without taking the Q♠ once — `gamesWithoutQueen`.
    id: 'hearts-queen-dodger', titleKey: 'ach.heartsQueenDodger.title', descriptionKey: 'ach.heartsQueenDodger.desc',
    icon: '👸', gameType: 'hearts', rarity: 'rare', evaluate: (s) => (s.hearts?.gamesWithoutQueen ?? 0) >= 1,
  },
  {
    // 10 hands without a single point (nobody shot the moon) — `cleanHands`.
    id: 'hearts-clean-sweep', titleKey: 'ach.heartsCleanSweep.title', descriptionKey: 'ach.heartsCleanSweep.desc',
    icon: '🧼', gameType: 'hearts', rarity: 'uncommon', evaluate: (s) => (s.hearts?.cleanHands ?? 0) >= 10,
  },
  // ── Stage 41.8 — the host-option rules (Preferans misère/распасы, Tarneeb Kaboot/No-Trump).
  //    Only rooms that enabled the option can earn them; missing counters → locked. ──
  {
    // Made a misère as declarer (took no trick) — `miseresMade`.
    id: 'preferans-misere', titleKey: 'ach.preferansMisere.title', descriptionKey: 'ach.preferansMisere.desc',
    icon: '🕳️', gameType: 'preferans', rarity: 'rare', evaluate: (s) => (s.preferans?.miseresMade ?? 0) >= 1,
  },
  {
    // Took the fewest tricks in a распасы hand (+1) — `allPassWins`.
    id: 'preferans-all-pass', titleKey: 'ach.preferansAllPass.title', descriptionKey: 'ach.preferansAllPass.desc',
    icon: '🫥', gameType: 'preferans', rarity: 'uncommon', evaluate: (s) => (s.preferans?.allPassWins ?? 0) >= 1,
  },
  {
    // Took all 13 tricks under the Kaboot table (Pairs) — `kaboots`.
    id: 'tarneeb-kaboot', titleKey: 'ach.tarneebKaboot.title', descriptionKey: 'ach.tarneebKaboot.desc',
    icon: '💥', gameType: 'tarneeb', rarity: 'epic', evaluate: (s) => (s.tarneeb?.kaboots ?? 0) >= 1,
  },
  {
    // Made a No-Trump contract as declarer (Pairs) — `noTrumpMade`.
    id: 'tarneeb-no-trump', titleKey: 'ach.tarneebNoTrump.title', descriptionKey: 'ach.tarneebNoTrump.desc',
    icon: '🚫', gameType: 'tarneeb', rarity: 'uncommon', evaluate: (s) => (s.tarneeb?.noTrumpMade ?? 0) >= 1,
  },
  // ── Solitaire section (owner 2026-11-27) — local stats, group 'solitaire' ──
  {
    id: 'sol-first-win', titleKey: 'ach.solFirstWin.title', descriptionKey: 'ach.solFirstWin.desc',
    icon: '🃏', group: 'solitaire', rarity: 'common', evaluate: (s) => solWins(s) >= 1,
  },
  {
    id: 'sol-ten-wins', titleKey: 'ach.solTenWins.title', descriptionKey: 'ach.solTenWins.desc',
    icon: '🔟', group: 'solitaire', rarity: 'uncommon', evaluate: (s) => solWins(s) >= 10,
  },
  {
    id: 'sol-hundred', titleKey: 'ach.solHundred.title', descriptionKey: 'ach.solHundred.desc',
    icon: '💯', group: 'solitaire', rarity: 'epic', evaluate: (s) => solWins(s) >= 100,
  },
  {
    id: 'sol-klondike-3', titleKey: 'ach.solKlondike3.title', descriptionKey: 'ach.solKlondike3.desc',
    icon: '🂡', group: 'solitaire', rarity: 'uncommon', evaluate: (s) => solWon(s, 'klondike-3') >= 1,
  },
  {
    id: 'sol-freecell', titleKey: 'ach.solFreeCell.title', descriptionKey: 'ach.solFreeCell.desc',
    icon: '🧩', group: 'solitaire', rarity: 'common', evaluate: (s) => solWon(s, 'freecell') >= 1,
  },
  {
    id: 'sol-spider-4', titleKey: 'ach.solSpider4.title', descriptionKey: 'ach.solSpider4.desc',
    icon: '🕷️', group: 'solitaire', rarity: 'epic', evaluate: (s) => solWon(s, 'spider-4') >= 1,
  },
  {
    id: 'sol-forty-thieves', titleKey: 'ach.solForty.title', descriptionKey: 'ach.solForty.desc',
    icon: '🗝️', group: 'solitaire', rarity: 'rare', evaluate: (s) => solWon(s, 'forty-thieves') >= 1,
  },
  {
    id: 'sol-explorer', titleKey: 'ach.solExplorer.title', descriptionKey: 'ach.solExplorer.desc',
    icon: '🧭', group: 'solitaire', rarity: 'rare', evaluate: (s) => solitairesWon(s) >= 7,
  },
  {
    id: 'sol-streak-5', titleKey: 'ach.solStreak5.title', descriptionKey: 'ach.solStreak5.desc',
    icon: '🔥', group: 'solitaire', rarity: 'rare', evaluate: (s) => (s.solitaire ? solitaireTotals(s.solitaire).bestStreak : 0) >= 5,
  },
  {
    id: 'sol-clean', titleKey: 'ach.solClean.title', descriptionKey: 'ach.solClean.desc',
    icon: '✨', group: 'solitaire', rarity: 'uncommon', evaluate: (s) => solSum(s, 'cleanWins') >= 1,
  },
  {
    id: 'sol-speed', titleKey: 'ach.solSpeed.title', descriptionKey: 'ach.solSpeed.desc',
    icon: '⚡', group: 'solitaire', rarity: 'rare',
    evaluate: (s) => { const b = s.solitaire ? solitaireVariant(s.solitaire, 'klondike-1').bestMs : null; return b !== null && b <= 180_000; },
  },
  {
    id: 'sol-hearts-win', titleKey: 'ach.solHeartsWin.title', descriptionKey: 'ach.solHeartsWin.desc',
    icon: '♥️', group: 'solitaire', rarity: 'uncommon', evaluate: (s) => solWon(s, 'hearts') >= 1,
  },
  {
    id: 'sol-moon', titleKey: 'ach.solMoon.title', descriptionKey: 'ach.solMoon.desc',
    icon: '🌕', group: 'solitaire', rarity: 'epic', evaluate: (s) => (s.solitaire ? solitaireVariant(s.solitaire, 'hearts').moons : 0) >= 1,
  },
  {
    id: 'sol-daily-7', titleKey: 'ach.solDaily7.title', descriptionKey: 'ach.solDaily7.desc',
    icon: '📅', group: 'solitaire', rarity: 'rare', evaluate: (s) => solSum(s, 'dailyWins') >= 7,
  },
] as const;

/** Evaluate every achievement against the combined stats, in catalog order. */
export function evaluateAchievements(s: AllStats): AchievementProgress[] {
  return ACHIEVEMENTS.map((achievement) => ({ achievement, earned: achievement.evaluate(s) }));
}

/** How many of the given progress rows are earned. */
export function earnedCount(rows: AchievementProgress[]): number {
  return rows.reduce((n, r) => n + (r.earned ? 1 : 0), 0);
}

// ── grouping for the Profile UI (Stage 36.0 — filter by game) ────────────────
// PURE and display-only: it re-buckets the SAME evaluated rows by their `gameType`
// (cross-game badges → 'global'). It NEVER changes earned/locked, All-Rounder, or
// the totals — those still come from evaluateAchievements over the full stat set.

/** A filter segment: cross-game badges ('global') or one game. */
export type AchievementGroupKey = 'global' | GameType | 'solitaire';

/** Canonical segment order shown in the Profile (Global first, then the eight games). */
export const ACHIEVEMENT_GROUP_ORDER: readonly AchievementGroupKey[] = [
  'global', 'king', 'durak', 'deberc', 'tarneeb', 'preferans', 'fifty-one', 'poker', 'hearts', 'solitaire',
] as const;

export interface AchievementGroup {
  key: AchievementGroupKey;
  rows: AchievementProgress[];
  earned: number;
  total: number;
}

/**
 * Bucket evaluated rows by game (a badge with no `gameType` is 'global'), in the
 * canonical order, skipping empty groups. Per-group earned/total lets the UI show
 * progress inside each game without touching the global count.
 */
export function groupAchievements(rows: AchievementProgress[]): AchievementGroup[] {
  const byKey = new Map<AchievementGroupKey, AchievementProgress[]>();
  for (const r of rows) {
    const key: AchievementGroupKey = r.achievement.group ?? r.achievement.gameType ?? 'global';
    const bucket = byKey.get(key);
    if (bucket) bucket.push(r); else byKey.set(key, [r]);
  }
  return ACHIEVEMENT_GROUP_ORDER.filter((k) => byKey.has(k)).map((key) => {
    const g = byKey.get(key)!;
    return { key, rows: g, earned: earnedCount(g), total: g.length };
  });
}
