import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import type { Card, Rank, Suit } from '../../models/types';
import { heartsReducer } from './engine';
import { heartsBotAction } from './ai';
import {
  getActingHeartsSeat, getValidPlayableCards, normalizeHeartsTargetScore, passDirOfHand, passTarget, isHeartsAction,
} from './rules';
import { heartsRankValue } from './deck';
import type { HeartsAction, HeartsState } from './types';

const V: Record<string, number> = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14 };
const c = (rank: Rank, suit: Suit): Card => ({ rank, suit, value: V[rank] });
const key = (x: Card) => `${x.rank}${x.suit}`;
const sortKeys = (cs: Card[]) => cs.map(key).sort();

function start(seed = 1, extra: Partial<Extract<HeartsAction, { type: 'START_GAME' }>> = {}): HeartsState {
  return heartsReducer(null, {
    type: 'START_GAME', playerNames: ['A', 'B', 'C', 'D'], playerTypes: ['human', 'ai', 'ai', 'ai'], dealerSeat: 0, ...extra,
  }, { rng: makeRng(seed) })!;
}

/** Drive bots for every seat until `stop(state)` (or the match ends). */
function run(s: HeartsState, stop: (s: HeartsState) => boolean, rng = makeRng(9), limit = 5000): HeartsState {
  for (let i = 0; i < limit && !stop(s) && s.phase !== 'game_finished'; i++) {
    if (s.phase === 'hand_complete') { s = heartsReducer(s, { type: 'START_NEXT_HAND' }, { rng })!; continue; }
    const seat = getActingHeartsSeat(s)!;
    const a = heartsBotAction(s, seat)!;
    const next = heartsReducer(s, a, { rng })!;
    expect(next).not.toBe(s);
    s = next;
  }
  return s;
}

/** A 'playing' state with hand-crafted hands (first trick unless told otherwise). */
function playing(hands: Card[][], over: Partial<HeartsState> = {}): HeartsState {
  const base = start(3);
  const leader = hands.findIndex((h) => h.some((x) => x.suit === 'clubs' && x.rank === '2'));
  return {
    ...base, phase: 'playing', handsBySeat: hands, passPicks: [null, null, null, null],
    currentSeat: leader < 0 ? 0 : leader, currentTrick: { leadSeat: leader < 0 ? 0 : leader, plays: [], winnerSeat: null },
    ...over,
  };
}

const allCards = (s: HeartsState): string[] => [
  ...s.handsBySeat.flat(),
  ...s.passPicks.flatMap((p) => p ?? []),
  ...(s.currentTrick?.plays.map((p) => p.card) ?? []),
].map(key);

describe('Hearts — deal & start', () => {
  it('deals 13 distinct cards to each of 4 seats and starts passing left of the dealer', () => {
    const s = start(5);
    expect(s.gameType).toBe('hearts');
    expect(s.handsBySeat.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(s.handsBySeat.flat().map(key)).size).toBe(52);
    expect(s.phase).toBe('passing');
    expect(s.passDir).toBe('left');
    expect(s.currentSeat).toBe(1);
    expect(s.targetScore).toBe(100);
  });

  it('START_GAME only from null, and only with exactly 4 names', () => {
    const s = start();
    expect(heartsReducer(s, { type: 'START_GAME', playerNames: ['a', 'b', 'c', 'd'] })).toBe(s);
    expect(heartsReducer(null, { type: 'START_GAME', playerNames: ['a', 'b', 'c'] })).toBeNull();
  });

  it('target is 50 or 100 (anything else → 100)', () => {
    expect(start(1, { options: { targetScore: 50 } }).targetScore).toBe(50);
    expect(start(1, { options: { targetScore: 77 } }).targetScore).toBe(100);
    expect(normalizeHeartsTargetScore('50')).toBe(100);
  });

  it('pass directions cycle left, right, across, none', () => {
    expect([1, 2, 3, 4, 5, 8].map(passDirOfHand)).toEqual(['left', 'right', 'across', 'none', 'left', 'none']);
    expect([0, 1, 2, 3].map((s) => passTarget(s, 'left'))).toEqual([1, 2, 3, 0]);
    expect([0, 1, 2, 3].map((s) => passTarget(s, 'right'))).toEqual([3, 0, 1, 2]);
    expect([0, 1, 2, 3].map((s) => passTarget(s, 'across'))).toEqual([2, 3, 0, 1]);
  });
});

describe('Hearts — passing', () => {
  for (const [hand, dir] of [[1, 'left'], [2, 'right'], [3, 'across']] as const) {
    it(`hand ${hand}: everyone passes 3 ${dir}, sequentially, and receives exactly the picks`, () => {
      let s = start(11);
      s = run(s, (x) => x.handNumber === hand);
      expect(s.phase).toBe('passing');
      expect(s.passDir).toBe(dir);
      const before = s.handsBySeat.map((h) => h.slice());
      const picks: Card[][] = [];
      const order: number[] = [];
      for (let i = 0; i < 4; i++) {
        const seat = getActingHeartsSeat(s)!;
        order.push(seat);
        const a = heartsBotAction(s, seat) as Extract<HeartsAction, { type: 'PASS_CARDS' }>;
        picks[seat] = a.cards;
        s = heartsReducer(s, a)!;
        if (i < 3) {
          expect(s.phase).toBe('passing');
          expect(s.handsBySeat[seat]).toHaveLength(10);
          expect(s.passPicks[seat]).toHaveLength(3);
        }
      }
      expect(order).toEqual([0, 1, 2, 3].map((k) => (s.dealerSeat + 1 + k) % 4));
      expect(s.phase).toBe('playing');
      expect(s.passPicks).toEqual([null, null, null, null]);
      for (let seat = 0; seat < 4; seat++) {
        const from = [0, 1, 2, 3].find((x) => passTarget(x, dir) === seat)!;
        expect(sortKeys(s.received[seat]!)).toEqual(sortKeys(picks[from]));
        const expected = before[seat].filter((x) => !picks[seat].some((p) => key(p) === key(x))).concat(picks[from]);
        expect(sortKeys(s.handsBySeat[seat])).toEqual(sortKeys(expected));
      }
      expect(new Set(s.handsBySeat.flat().map(key)).size).toBe(52);
    });
  }

  it('hand 4 has no pass: play starts at once with the 2♣ holder', () => {
    const s = run(start(13), (x) => x.handNumber === 4);
    expect(s.passDir).toBe('none');
    expect(s.phase).toBe('playing');
    expect(s.received).toEqual([null, null, null, null]);
    expect(s.handsBySeat[s.currentSeat].some((x) => x.suit === 'clubs' && x.rank === '2')).toBe(true);
  });

  it('rejects bad picks: wrong count, duplicates, cards not held, wrong seat, garbage', () => {
    const s = start(17);
    const seat = s.currentSeat;
    const h = s.handsBySeat[seat];
    const notMine = s.handsBySeat[(seat + 1) % 4][0];
    for (const cards of [[h[0], h[1]], [h[0], h[0], h[1]], [h[0], h[1], notMine], [h[0], h[1], h[2], h[3]]]) {
      expect(heartsReducer(s, { type: 'PASS_CARDS', cards })).toBe(s);
    }
    expect(heartsReducer(s, { type: 'PASS_CARDS', cards: null } as never)).toBe(s);
    expect(heartsReducer(s, { type: 'PLAY_CARD', card: h[0] })).toBe(s);
    expect(heartsReducer(s, null as never)).toBe(s);
    expect(heartsReducer(s, { type: 'NOPE' } as never)).toBe(s);
    expect(heartsReducer(s, { type: 'START_NEXT_HAND' })).toBe(s);
  });
});

describe('Hearts — play rules', () => {
  const H = [
    [c('2', 'clubs'), c('3', 'clubs'), c('2', 'hearts'), c('Q', 'spades')],
    [c('4', 'clubs'), c('A', 'hearts'), c('Q', 'hearts'), c('5', 'diamonds')],
    [c('K', 'hearts'), c('K', 'spades'), c('7', 'diamonds'), c('3', 'hearts')],
    [c('5', 'clubs'), c('6', 'clubs'), c('9', 'hearts'), c('8', 'diamonds')],
  ];

  it('the 2♣ must lead the first trick', () => {
    const s = playing(H);
    expect(s.currentSeat).toBe(0);
    expect(getValidPlayableCards(s, 0).map(key)).toEqual(['2clubs']);
    expect(heartsReducer(s, { type: 'PLAY_CARD', card: c('3', 'clubs') })).toBe(s);
  });

  it('must follow suit when able', () => {
    let s = playing(H);
    s = heartsReducer(s, { type: 'PLAY_CARD', card: c('2', 'clubs') })!;
    expect(getValidPlayableCards(s, 1).map(key)).toEqual(['4clubs']);
    expect(heartsReducer(s, { type: 'PLAY_CARD', card: c('5', 'diamonds') })).toBe(s);
  });

  it('first trick, void: no hearts / Q♠ unless nothing else', () => {
    let s = playing(H);
    s = heartsReducer(s, { type: 'PLAY_CARD', card: c('2', 'clubs') })!;
    s = heartsReducer(s, { type: 'PLAY_CARD', card: c('4', 'clubs') })!;
    // seat 2 is void in clubs: hearts are out, K♠ and 7♦ are fine
    expect(getValidPlayableCards(s, 2).map(key).sort()).toEqual(['7diamonds', 'Kspades']);
    expect(heartsReducer(s, { type: 'PLAY_CARD', card: c('K', 'hearts') })).toBe(s);
  });

  it('first trick, void with only point cards: any of them is allowed', () => {
    const hands = [
      [c('2', 'clubs'), c('3', 'clubs')],
      [c('Q', 'spades'), c('A', 'hearts')],
      [c('4', 'clubs'), c('5', 'clubs')],
      [c('6', 'clubs'), c('7', 'clubs')],
    ];
    let s = playing(hands);
    s = heartsReducer(s, { type: 'PLAY_CARD', card: c('2', 'clubs') })!;
    expect(getValidPlayableCards(s, 1).map(key).sort()).toEqual(['Ahearts', 'Qspades']);
  });

  it('hearts cannot be led until broken (unless only hearts are left)', () => {
    const hands = [
      [c('2', 'hearts'), c('5', 'diamonds')],
      [c('3', 'hearts'), c('4', 'hearts')],
      [c('6', 'diamonds'), c('7', 'diamonds')],
      [c('8', 'diamonds'), c('9', 'diamonds')],
    ];
    const s = playing(hands, { tricksPlayed: 5, currentSeat: 0, currentTrick: { leadSeat: 0, plays: [], winnerSeat: null } });
    expect(getValidPlayableCards(s, 0).map(key)).toEqual(['5diamonds']);
    const broken = { ...s, heartsBroken: true };
    expect(getValidPlayableCards(broken, 0).map(key).sort()).toEqual(['2hearts', '5diamonds']);
    const onlyHearts = { ...s, currentSeat: 1, currentTrick: { leadSeat: 1, plays: [], winnerSeat: null } };
    expect(getValidPlayableCards(onlyHearts, 1).map(key).sort()).toEqual(['3hearts', '4hearts']);
  });

  it('the highest card of the led suit takes the trick, collects its points and leads next', () => {
    let s = playing(H);
    for (const card of [c('2', 'clubs'), c('4', 'clubs'), c('K', 'spades'), c('6', 'clubs')]) {
      s = heartsReducer(s, { type: 'PLAY_CARD', card })!;
    }
    expect(s.tricksPlayed).toBe(1);
    expect(s.lastTrick?.winnerSeat).toBe(3);
    expect(s.lastTrick?.plays).toHaveLength(4);
    expect(s.currentSeat).toBe(3);
    expect(s.currentTrick?.plays).toEqual([]);
    expect(s.tricksBySeat).toEqual([0, 0, 0, 1]);
    expect(s.takenBySeat).toEqual([0, 0, 0, 0]);
  });

  it('a played heart breaks hearts', () => {
    const hands = [
      [c('2', 'diamonds'), c('9', 'clubs')],
      [c('3', 'hearts'), c('9', 'spades')],
      [c('4', 'diamonds'), c('8', 'clubs')],
      [c('5', 'diamonds'), c('7', 'clubs')],
    ];
    let s = playing(hands, { tricksPlayed: 11, currentSeat: 0, currentTrick: { leadSeat: 0, plays: [], winnerSeat: null } });
    for (const card of [c('2', 'diamonds'), c('3', 'hearts'), c('4', 'diamonds'), c('5', 'diamonds')]) {
      s = heartsReducer(s, { type: 'PLAY_CARD', card })!;
    }
    expect(s.heartsBroken).toBe(true);
    expect(s.takenBySeat[3]).toBe(1);
  });

  it('isHeartsAction accepts only well-formed player actions', () => {
    expect(isHeartsAction({ type: 'PLAY_CARD', card: c('2', 'clubs') })).toBe(true);
    expect(isHeartsAction({ type: 'PASS_CARDS', cards: [c('2', 'clubs'), c('3', 'clubs'), c('4', 'clubs')] })).toBe(true);
    for (const bad of [null, 'x', [], {}, { type: 'PLAY_CARD' }, { type: 'PLAY_CARD', card: { suit: 'x', rank: '2' } },
      { type: 'PASS_CARDS', cards: [] }, { type: 'START_GAME', playerNames: [] }, { type: 'START_NEXT_HAND' }]) {
      expect(isHeartsAction(bad)).toBe(false);
    }
  });
});

describe('Hearts — scoring & end of match', () => {
  /** The last trick of a hand: each seat holds one card; seat 0 leads. */
  function lastTrick(cards: Card[], over: Partial<HeartsState>): HeartsState {
    return playing(cards.map((x) => [x]), { tricksPlayed: 12, heartsBroken: true, currentSeat: 0, currentTrick: { leadSeat: 0, plays: [], winnerSeat: null }, ...over });
  }
  const playOut = (s: HeartsState) => {
    for (let i = 0; i < 4; i++) s = heartsReducer(s, { type: 'PLAY_CARD', card: s.handsBySeat[s.currentSeat][0] })!;
    return s;
  };

  it('scores raw points and moves to hand_complete; START_NEXT_HAND re-deals with the next pass', () => {
    let s = lastTrick([c('A', 'hearts'), c('2', 'hearts'), c('3', 'hearts'), c('4', 'hearts')], { takenBySeat: [0, 13, 9, 0], queenSeat: 1 });
    s = playOut(s);
    expect(s.phase).toBe('hand_complete');
    expect(s.lastHand?.takenBySeat).toEqual([4, 13, 9, 0]);
    expect(s.scoresBySeat).toEqual([4, 13, 9, 0]);
    expect(s.lastHand?.queenSeat).toBe(1);
    expect(s.telemetry.qsTakenBySeat).toEqual([0, 1, 0, 0]);
    expect(s.telemetry.zeroHandsBySeat).toEqual([0, 0, 0, 1]);
    expect(getActingHeartsSeat(s)).toBeNull();
    const next = heartsReducer(s, { type: 'START_NEXT_HAND' }, { rng: makeRng(2) })!;
    expect(next.handNumber).toBe(2);
    expect(next.passDir).toBe('right');
    expect(next.dealerSeat).toBe((s.dealerSeat + 1) % 4);
    expect(next.handsBySeat.map((h) => h.length)).toEqual([13, 13, 13, 13]);
  });

  it('shooting the moon: shooter 0, everyone else +26', () => {
    let s = lastTrick([c('A', 'hearts'), c('2', 'hearts'), c('3', 'hearts'), c('4', 'hearts')], { takenBySeat: [22, 0, 0, 0], queenSeat: 0 });
    s = playOut(s);
    expect(s.lastHand?.moonSeat).toBe(0);
    expect(s.lastHand?.deltaBySeat).toEqual([0, 26, 26, 26]);
    expect(s.scoresBySeat).toEqual([0, 26, 26, 26]);
    expect(s.telemetry.moonsShotBySeat).toEqual([1, 0, 0, 0]);
    expect(s.telemetry.zeroHandsBySeat).toEqual([0, 0, 0, 0]);
  });

  it('ends at the target at the end of a hand; the lowest total wins', () => {
    let s = lastTrick([c('A', 'hearts'), c('2', 'clubs'), c('3', 'clubs'), c('4', 'clubs')], { takenBySeat: [0, 0, 0, 0], scoresBySeat: [99, 40, 30, 60] });
    s = playOut(s);
    expect(s.phase).toBe('game_finished');
    expect(s.scoresBySeat).toEqual([100, 40, 30, 60]);
    expect(s.winnerSeats).toEqual([2]);
    expect(heartsReducer(s, { type: 'START_NEXT_HAND' })).toBe(s);
  });

  it('ties at the bottom share first place', () => {
    let s = lastTrick([c('A', 'hearts'), c('2', 'clubs'), c('3', 'clubs'), c('4', 'clubs')], { scoresBySeat: [49, 20, 20, 30], targetScore: 50, options: { targetScore: 50 } });
    s = playOut(s);
    expect(s.phase).toBe('game_finished');
    expect(s.winnerSeats).toEqual([1, 2]);
  });

  it('below the target the match goes on', () => {
    let s = lastTrick([c('A', 'hearts'), c('2', 'clubs'), c('3', 'clubs'), c('4', 'clubs')], { scoresBySeat: [90, 20, 20, 30] });
    s = playOut(s);
    expect(s.phase).toBe('hand_complete');
  });
});

describe('Hearts — full match conservation', () => {
  it('a bot match conserves the 52 cards at every step and ends with a winner', () => {
    let s = start(21, { options: { targetScore: 50 } });
    const rng = makeRng(4);
    for (let i = 0; i < 5000 && s.phase !== 'game_finished'; i++) {
      if (s.phase === 'hand_complete') {
        expect(s.handsBySeat.flat()).toHaveLength(0);
        s = heartsReducer(s, { type: 'START_NEXT_HAND' }, { rng })!;
        continue;
      }
      const played = s.handsBySeat.flat().length + s.passPicks.flatMap((p) => p ?? []).length
        + (s.currentTrick?.plays.length ?? 0) + s.tricksPlayed * 4;
      expect(played).toBe(52);
      expect(new Set(allCards(s)).size).toBe(allCards(s).length);
      s = heartsReducer(s, heartsBotAction(s, getActingHeartsSeat(s)!)!, { rng })!;
    }
    expect(s.phase).toBe('game_finished');
    expect(Math.max(...s.scoresBySeat)).toBeGreaterThanOrEqual(50);
    expect(s.winnerSeats.length).toBeGreaterThan(0);
    expect(s.handHistory.length).toBe(s.handNumber);
    // Every scored hand distributes 26 points (or 78 on a moon).
    for (const h of s.handHistory) expect(h.deltaBySeat.reduce((a, b) => a + b, 0)).toBe(h.moonSeat == null ? 26 : 78);
    expect(heartsRankValue(c('A', 'spades'))).toBe(14);
  });
});
