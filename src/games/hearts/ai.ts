// ---------------------------------------------------------------------------
// Hearts — the normal (deterministic) bot. The heuristics are the ones the
// solitaire Hearts bots use (src/solitaire/hearts.ts), adapted to the table
// game's Card shape and to ANY seat: pass Q♠ / high spades, then high hearts,
// then the highest cards; duck under the winner when following; dump Q♠ /
// hearts when void. Pure; only ever returns a legal action.
// ---------------------------------------------------------------------------

import type { Card } from '../../models/types';
import { heartsRankValue as power } from './deck';
import { PASS_COUNT, cardPoints, getActingHeartsSeat, getValidPlayableCards, isQueenOfSpades } from './rules';
import type { HeartsAction, HeartsState } from './types';

const SUIT_ORDER: Record<Card['suit'], number> = { clubs: 0, diamonds: 1, spades: 2, hearts: 3 };
/** Stable tiebreak so the bot is deterministic regardless of hand order. */
const key = (c: Card): number => SUIT_ORDER[c.suit] * 20 + power(c);

const low = (cs: Card[]): Card => [...cs].sort((a, b) => power(a) - power(b) || key(a) - key(b))[0];
const high = (cs: Card[]): Card => [...cs].sort((a, b) => power(b) - power(a) || key(a) - key(b))[0];

/** The 3 cards a bot passes. */
export function heartsBotPass(hand: Card[]): Card[] {
  const score = (c: Card): number => {
    if (isQueenOfSpades(c)) return 100;
    if (c.suit === 'spades' && power(c) > 12) return 90 + power(c);
    if (c.suit === 'hearts') return 40 + power(c);
    return power(c);
  };
  return [...hand].sort((a, b) => score(b) - score(a) || key(a) - key(b)).slice(0, PASS_COUNT);
}

/** The card a bot plays at `seat` (must be the acting seat in 'playing'). */
export function heartsBotPlay(s: HeartsState, seat: number): Card | null {
  const legal = getValidPlayableCards(s, seat);
  if (legal.length === 0) return null;
  if (legal.length === 1) return legal[0];
  const plays = s.currentTrick?.plays ?? [];
  if (plays.length === 0) {
    // Lead low from a safe suit: avoid spades while holding Q♠, avoid hearts if possible.
    const hasQ = (s.handsBySeat[seat] ?? []).some(isQueenOfSpades);
    const pool = legal.filter((c) => !(hasQ && c.suit === 'spades') && !(c.suit === 'hearts' && legal.some((x) => x.suit !== 'hearts')));
    return low(pool.length ? pool : legal);
  }
  const led = plays[0].card.suit;
  const following = legal[0].suit === led;
  const pts = plays.reduce((n, p) => n + cardPoints(p.card), 0);
  if (following) {
    const top = plays.filter((p) => p.card.suit === led).reduce((m, p) => Math.max(m, power(p.card)), 0);
    const under = legal.filter((c) => power(c) < top);
    if (under.length) return high(under);                     // highest card that still loses
    if (plays.length === 3 && pts === 0) {
      const safe = legal.filter((c) => !isQueenOfSpades(c));
      return high(safe.length ? safe : legal);                // last on a clean trick: win it high
    }
    const notQ = legal.filter((c) => !isQueenOfSpades(c));
    return low(notQ.length ? notQ : legal);
  }
  // Void in the led suit: dump the worst card.
  const q = legal.find(isQueenOfSpades);
  if (q) return q;
  const hearts = legal.filter((c) => c.suit === 'hearts');
  if (hearts.length) return high(hearts);
  return high(legal);
}

/** The normal bot's action for `seat`, or null when that seat cannot act. */
export function heartsBotAction(s: HeartsState, seat: number): HeartsAction | null {
  if (getActingHeartsSeat(s) !== seat) return null;
  if (s.phase === 'passing') {
    const hand = s.handsBySeat[seat] ?? [];
    return hand.length >= PASS_COUNT ? { type: 'PASS_CARDS', cards: heartsBotPass(hand) } : null;
  }
  const card = heartsBotPlay(s, seat);
  return card ? { type: 'PLAY_CARD', card } : null;
}
