// ---------------------------------------------------------------------------
// 51 — deterministic, legal-first bot (no RNG in the decision, so replays are
// stable). Greedy, not optimal (51_PLAN.md "Bot MVP"):
//   1. Draw: if OPENED, take the discard top only when it extends a public meld.
//      If UNOPENED, take the discard ONLY to open with it in one atomic action
//      (TAKE_DISCARD_AND_OPEN) — and only when the hand alone can't already open
//      (else just draw). Otherwise draw from the pile (30.13).
//   2. If not opened and it can assemble melds from its own hand totalling ≥ 51
//      (leaving a card to discard), open them.
//   3. If opened, lay any fresh valid meld from hand (any value — no 51 gate once
//      opened, 30.9), then lay off any trivially-fitting card, to shrink the hand.
//   4. Discard the highest-value "deadweight" card (one not in any candidate
//      meld), keeping meld-useful cards. Jokers are kept unless forced.
// It never makes an illegal move and always ends the turn on a legal discard.
// ---------------------------------------------------------------------------

import { resolveMeld, rankValue, legalLayoffPlacements } from './melds';
import type { LayoffPlacement } from './melds';
import { topDiscard } from './rules';
import type { Rank } from '../../models/types';
import type { FiftyOneAction, FiftyOneCard, FiftyOneMeld, FiftyOneState } from './types';

/** Discard-ranking weight of a card: jokers are precious (kept), else §10 value. */
function discardWeight(c: FiftyOneCard): number {
  return c.joker ? 0 : rankValue(c.rank as Rank);
}

interface Candidate {
  cards: FiftyOneCard[];
  value: number;
}

/** Loosely propose melds from a hand; each proposal is confirmed+valued by
 *  resolveMeld, so over-generation is harmless. */
function candidateMelds(hand: FiftyOneCard[]): Candidate[] {
  const out: Candidate[] = [];
  const jokers = hand.filter((c) => c.joker);
  const joker = jokers.length > 0 ? jokers[0] : null;
  const push = (cards: FiftyOneCard[]): void => {
    const r = resolveMeld(cards);
    if (r) out.push({ cards, value: r.value });
  };

  // --- Sets (by rank, one card per distinct suit) ---
  const byRank = new Map<string, FiftyOneCard[]>();
  for (const c of hand) {
    if (c.joker) continue;
    const list = byRank.get(c.rank as string) ?? [];
    list.push(c);
    byRank.set(c.rank as string, list);
  }
  for (const cards of byRank.values()) {
    const distinct: FiftyOneCard[] = [];
    const seen = new Set<string>();
    for (const c of cards) {
      if (!seen.has(c.suit as string)) {
        seen.add(c.suit as string);
        distinct.push(c);
      }
    }
    if (distinct.length >= 3) {
      push(distinct.slice(0, 4));
      push(distinct.slice(0, 3));
    } else if (distinct.length === 2 && joker) {
      push([...distinct, joker]);
    }
  }

  // --- Runs (by suit) ---
  const bySuit = new Map<string, Map<number, FiftyOneCard>>();
  const posHigh = (c: FiftyOneCard): number => {
    switch (c.rank) {
      case 'A': return 14;
      case 'K': return 13;
      case 'Q': return 12;
      case 'J': return 11;
      default: return Number(c.rank);
    }
  };
  for (const c of hand) {
    if (c.joker) continue;
    const m = bySuit.get(c.suit as string) ?? new Map<number, FiftyOneCard>();
    const p = posHigh(c);
    if (!m.has(p)) m.set(p, c); // ignore the duplicate copy from a 2nd deck
    bySuit.set(c.suit as string, m);
  }
  for (const posMap of bySuit.values()) {
    const positions = [...posMap.keys()].sort((a, b) => a - b);
    // Maximal consecutive blocks (length ≥ 3), plus their 3-card prefix.
    for (let i = 0; i < positions.length; ) {
      let j = i;
      while (j + 1 < positions.length && positions[j + 1] === positions[j] + 1) j++;
      if (j - i >= 2) {
        const block = positions.slice(i, j + 1).map((p) => posMap.get(p) as FiftyOneCard);
        push(block);
        if (block.length > 3) push(block.slice(0, 3));
      }
      i = j + 1;
    }
    // Joker-bridged triple: p and p+2 present, p+1 missing.
    if (joker) {
      for (const p of positions) {
        if (posMap.has(p) && posMap.has(p + 2) && !posMap.has(p + 1)) {
          push([posMap.get(p) as FiftyOneCard, joker, posMap.get(p + 2) as FiftyOneCard]);
        }
      }
    }
    // A-2-3 (Ace low): A(14) 2 3, with an optional internal joker as the 2.
    const a = posMap.get(14);
    const two = posMap.get(2);
    const three = posMap.get(3);
    if (a && two && three) push([a, two, three]);
    if (joker && a && three && !two) push([a, joker, three]);
  }

  return out;
}

/** Greedily choose an opening lay-down (≥ 51, leaving ≥ 1 card), or null. */
function chooseOpening(hand: FiftyOneCard[]): FiftyOneCard[][] | null {
  const cands = candidateMelds(hand).sort((x, y) => y.value - x.value);
  const used = new Set<string>();
  const chosen: Candidate[] = [];
  for (const cand of cands) {
    if (cand.cards.some((c) => used.has(c.id))) continue;
    for (const c of cand.cards) used.add(c.id);
    chosen.push(cand);
  }
  const total = () => chosen.reduce((s, c) => s + c.value, 0);
  // Ensure at least one card remains to discard; drop the smallest meld(s) if not.
  while (chosen.length > 0 && hand.length - used.size < 1) {
    const dropped = chosen.pop() as Candidate;
    for (const c of dropped.cards) used.delete(c.id);
  }
  if (chosen.length === 0 || total() < 51 || hand.length - used.size < 1) return null;
  return chosen.map((c) => c.cards);
}

/**
 * After opening, a fresh valid meld to lay from hand (any value, §7/§9 — no 51
 * gate once opened, 30.9), leaving ≥ 1 card to discard. The highest-value legal
 * candidate, or null. Each lay removes ≥ 3 cards so repeated calls terminate.
 */
function choosePostOpenMeld(hand: FiftyOneCard[]): FiftyOneCard[] | null {
  if (hand.length < 4) return null; // need ≥ 3 for a meld + ≥ 1 to discard
  const cands = candidateMelds(hand).sort((x, y) => y.value - x.value);
  for (const cand of cands) {
    if (hand.length - cand.cards.length >= 1) return cand.cards;
  }
  return null;
}

/** A card that can be laid off onto an existing public meld, or null. */
/**
 * (38.0.9) The bot uses the SAME shared helper as the UI and the reducer, so it can never
 * emit a placement the rules would refuse — and it now finds lay-offs that extend the START
 * of a run, which the old `[...m.cards, card]` probe could never see. When both sides are
 * legal the bot takes the FIRST option deterministically (`start` before `end`), so a replay
 * of the same seed always produces the same move.
 */
function chooseLayoff(
  hand: FiftyOneCard[], melds: FiftyOneMeld[],
): { meldId: string; card: FiftyOneCard; placement: LayoffPlacement } | null {
  if (hand.length < 2) return null; // keep the last card to discard / go out
  for (const card of hand) {
    for (const m of melds) {
      const options = legalLayoffPlacements(m.cards, [card]);
      if (options.length > 0) return { meldId: m.id, card, placement: options[0].placement };
    }
  }
  return null;
}

/**
 * (Stage 47.1, player wish) Take a joker back from the table: an opened seat holding the
 * EXACT card a public joker stands for swaps it in (REPLACE_JOKER, §9a) — the joker is
 * worth far more in hand than that card, and the bot used to discard it instead.
 */
function chooseJokerSwap(
  hand: FiftyOneCard[], melds: FiftyOneMeld[],
): { meldId: string; jokerCardId: string; card: FiftyOneCard } | null {
  for (const m of melds) {
    for (let i = 0; i < m.cards.length; i++) {
      const rep = m.jokerRepresents[i];
      if (!m.cards[i].joker || !rep) continue;
      const card = hand.find((c) => !c.joker && c.suit === rep.suit && c.rank === rep.rank);
      if (card) return { meldId: m.id, jokerCardId: m.cards[i].id, card };
    }
  }
  return null;
}

/** The highest-value deadweight card to discard (keeps meld-useful cards). */
function chooseDiscard(hand: FiftyOneCard[]): FiftyOneCard {
  const nonJokers = hand.filter((c) => !c.joker);
  if (nonJokers.length === 0) return hand[0]; // forced to shed a joker
  const inMeld = new Set<string>();
  for (const cand of candidateMelds(hand)) for (const c of cand.cards) inMeld.add(c.id);
  const free = nonJokers.filter((c) => !inMeld.has(c.id));
  const pool = free.length > 0 ? free : nonJokers;
  return pool.reduce((hi, c) => (discardWeight(c) > discardWeight(hi) ? c : hi));
}

/** Choose one legal action for the acting seat. */
export function fiftyOneBotAction(state: FiftyOneState, seat: number): FiftyOneAction {
  if (state.phase === 'round_complete' || state.phase === 'game_finished') {
    return { type: 'START_NEXT_ROUND' };
  }

  const hand = state.handsBySeat[seat];
  const opened = state.openedBySeat[seat];

  if (state.turnStep === 'draw') {
    const top = topDiscard(state);
    if (opened && top) {
      for (const m of state.publicMelds) {
        if (resolveMeld([...m.cards, top])) return { type: 'TAKE_DISCARD' };
      }
    } else if (!opened && top) {
      // Unopened: the ONLY legal way to take the discard is to open WITH it (30.13).
      // Take-and-open only if the discard top is actually needed to reach 51 — i.e.
      // the hand alone can't already open (else just draw and open from hand).
      if (!chooseOpening(hand)) {
        const opening = chooseOpening([...hand, top]);
        if (opening && opening.some((meld) => meld.some((c) => c.id === top.id))) {
          return { type: 'TAKE_DISCARD_AND_OPEN', melds: opening };
        }
      }
    }
    return { type: 'DRAW_FROM_DECK' };
  }

  // meld_discard
  if (!opened) {
    const opening = chooseOpening(hand);
    if (opening) return { type: 'OPEN_MELDS', melds: opening };
  } else {
    // Opened: take back a table joker first, then lay any fresh valid meld (no 51 gate,
    // 30.9), then lay off, then discard.
    const swap = chooseJokerSwap(hand, state.publicMelds);
    if (swap) return { type: 'REPLACE_JOKER', ...swap };
    const meld = choosePostOpenMeld(hand);
    if (meld) return { type: 'OPEN_MELDS', melds: [meld] };
    const layoff = chooseLayoff(hand, state.publicMelds);
    if (layoff) return { type: 'ADD_TO_MELD', meldId: layoff.meldId, cards: [layoff.card], placement: layoff.placement };
  }
  return { type: 'DISCARD', card: chooseDiscard(hand) };
}
