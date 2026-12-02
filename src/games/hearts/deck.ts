// ---------------------------------------------------------------------------
// Hearts — deck, rank values, and the deal. Pure + deterministic (all
// randomness comes from the injected rng). See HEARTS_RULES.md §2.
// ---------------------------------------------------------------------------

import type { Card, Rank, Suit } from '../../models/types';
import type { Rng } from '../../core/rng';

export const HEARTS_RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const HEARTS_SUITS: Suit[] = ['clubs', 'diamonds', 'spades', 'hearts'];

const RANK_VALUE: Record<string, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14,
};

/** Ace high: 2 … 10, J 11, Q 12, K 13, A 14. 0 for anything unknown. */
export function heartsRankValue(card: Card): number {
  return RANK_VALUE[card.rank] ?? 0;
}

/** The unshuffled 52-card deck. */
export function createHeartsDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of HEARTS_SUITS) for (const rank of HEARTS_RANKS) deck.push({ suit, rank, value: RANK_VALUE[rank] });
  return deck;
}

/** Fisher–Yates with the injected rng (returns a new array). */
export function shuffleHeartsDeck(deck: Card[], rng: Rng): Card[] {
  const a = deck.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Shuffle and deal 13 cards to each seat, one at a time starting at the dealer's left. */
export function dealHearts(dealerSeat: number, rng: Rng): Card[][] {
  const deck = shuffleHeartsDeck(createHeartsDeck(), rng);
  const hands: Card[][] = [[], [], [], []];
  let seat = (dealerSeat + 1) % 4;
  for (const card of deck) {
    hands[seat].push(card);
    seat = (seat + 1) % 4;
  }
  return hands;
}
