// ---------------------------------------------------------------------------
// Hearts — pure reducer. Deterministic (shuffle via the injected rng), no
// browser/server APIs. An illegal or malformed action returns the SAME state
// reference and the reducer never throws. START_GAME only from null.
//
// Passing fits the single-actor contract: seats pick IN TURN (starting left of
// the dealer); each pick leaves the picker's hand at once and stays private; the
// cards change hands only after the 4th pick. The 4th card of a trick resolves
// it inside PLAY_CARD (`lastTrick` keeps a display copy); the 13th trick scores
// the hand → 'hand_complete' (server advances) or 'game_finished'.
// ---------------------------------------------------------------------------

import type { Card, PlayerType } from '../../models/types';
import type { Rng } from '../../core/rng';
import { dealHearts } from './deck';
import {
  HAND_TRICKS, MOON_POINTS, NUM_SEATS,
  canPassCards, canPlayCard, cardEquals, isQueenOfSpades, isTwoOfClubs,
  lowestSeats, nextSeat, normalizeHeartsTargetScore, passDirOfHand, passTarget, playsPoints, trickWinner,
} from './rules';
import type {
  HeartsAction, HeartsContext, HeartsHandResult, HeartsPlayer, HeartsState, HeartsTelemetry,
} from './types';

const zeros = (): number[] => [0, 0, 0, 0];

export function emptyHeartsTelemetry(): HeartsTelemetry {
  return {
    handsPlayedBySeat: zeros(), moonsShotBySeat: zeros(), qsTakenBySeat: zeros(),
    zeroHandsBySeat: zeros(), tricksTakenBySeat: zeros(), pointsTakenBySeat: zeros(),
  };
}

/** Deep copy of the JSON state; `handHistory` is append-only and shared by reference. */
function clone(state: HeartsState): HeartsState {
  const { handHistory, ...rest } = state;
  const copy = JSON.parse(JSON.stringify(rest)) as HeartsState;
  copy.handHistory = handHistory;
  return copy;
}

function removeCard(hand: Card[], card: Card): void {
  const i = hand.findIndex((c) => cardEquals(c, card));
  if (i >= 0) hand.splice(i, 1);
}

// --- deal / passing ---------------------------------------------------------

/** Deal a fresh hand for `s.handNumber` / `s.dealerSeat` and enter passing (or play). */
function dealInto(s: HeartsState, rng: Rng): HeartsState {
  s.handsBySeat = dealHearts(s.dealerSeat, rng);
  s.passDir = passDirOfHand(s.handNumber);
  s.passPicks = [null, null, null, null];
  s.received = [null, null, null, null];
  s.heartsBroken = false;
  s.currentTrick = null;
  s.tricksPlayed = 0;
  s.lastTrick = null;
  s.takenBySeat = zeros();
  s.tricksBySeat = zeros();
  s.queenSeat = null;
  if (s.passDir === 'none') return beginPlay(s);
  s.phase = 'passing';
  s.currentSeat = nextSeat(s.dealerSeat); // passing starts left of the dealer
  return s;
}

/** The 2♣ holder leads the first trick. */
function beginPlay(s: HeartsState): HeartsState {
  const leader = Math.max(0, s.handsBySeat.findIndex((h) => h.some(isTwoOfClubs)));
  s.phase = 'playing';
  s.currentSeat = leader;
  s.currentTrick = { leadSeat: leader, plays: [], winnerSeat: null };
  return s;
}

/** All four have picked → the cards change hands, then play begins. */
function exchange(s: HeartsState): HeartsState {
  const picks = s.passPicks as Card[][];
  for (let seat = 0; seat < NUM_SEATS; seat++) {
    const to = passTarget(seat, s.passDir);
    s.handsBySeat[to].push(...picks[seat]);
    s.received[to] = picks[seat].map((c) => ({ ...c }));
  }
  s.passPicks = [null, null, null, null];
  return beginPlay(s);
}

// --- START_GAME -------------------------------------------------------------

function startGame(action: Extract<HeartsAction, { type: 'START_GAME' }>, rng: Rng): HeartsState {
  const players: HeartsPlayer[] = action.playerNames.slice(0, NUM_SEATS).map((name, seat) => ({
    id: `player-${seat}`,
    name: String(name),
    seatIndex: seat,
    type: (action.playerTypes?.[seat] === 'ai' ? 'ai' : 'human') as PlayerType,
  }));
  const targetScore = normalizeHeartsTargetScore(action.options?.targetScore);
  const dealer = action.dealerSeat;
  const dealerSeat = Number.isInteger(dealer) && (dealer as number) >= 0 && (dealer as number) < NUM_SEATS
    ? dealer as number
    : Math.floor(rng() * NUM_SEATS);
  const base: HeartsState = {
    gameType: 'hearts',
    phase: 'passing',
    players,
    dealerSeat,
    currentSeat: nextSeat(dealerSeat),
    handsBySeat: [[], [], [], []],
    handNumber: 1,
    passDir: 'left',
    passPicks: [null, null, null, null],
    received: [null, null, null, null],
    heartsBroken: false,
    currentTrick: null,
    tricksPlayed: 0,
    lastTrick: null,
    takenBySeat: zeros(),
    tricksBySeat: zeros(),
    queenSeat: null,
    scoresBySeat: zeros(),
    targetScore,
    options: { targetScore },
    lastHand: null,
    handHistory: [],
    winnerSeats: [],
    telemetry: emptyHeartsTelemetry(),
  };
  return dealInto(base, rng);
}

// --- scoring ----------------------------------------------------------------

function scoreHand(s: HeartsState): HeartsState {
  const queenSeat = s.queenSeat;
  const taken = s.takenBySeat;
  const moonSeat = taken.findIndex((t) => t === MOON_POINTS);
  const moon = moonSeat >= 0 ? moonSeat : null;
  const delta = moon != null ? taken.map((_, i) => (i === moon ? 0 : MOON_POINTS)) : taken.slice();
  for (let i = 0; i < NUM_SEATS; i++) s.scoresBySeat[i] += delta[i];

  const t = s.telemetry;
  for (let i = 0; i < NUM_SEATS; i++) {
    t.handsPlayedBySeat[i] += 1;
    t.tricksTakenBySeat[i] += s.tricksBySeat[i];
    t.pointsTakenBySeat[i] += taken[i];
    if (moon === i) t.moonsShotBySeat[i] += 1;
    if (queenSeat === i) t.qsTakenBySeat[i] += 1;
    if (moon == null && taken[i] === 0) t.zeroHandsBySeat[i] += 1;
  }

  const result: HeartsHandResult = {
    handNumber: s.handNumber,
    passDir: s.passDir,
    takenBySeat: taken.slice(),
    tricksBySeat: s.tricksBySeat.slice(),
    deltaBySeat: delta,
    moonSeat: moon,
    queenSeat,
  };
  s.lastHand = result;
  s.handHistory = [...s.handHistory, result]; // new array: clone shares the old one
  s.currentTrick = null;

  if (Math.max(...s.scoresBySeat) >= s.targetScore) {
    s.phase = 'game_finished';
    s.winnerSeats = lowestSeats(s.scoresBySeat);
    return s;
  }
  s.phase = 'hand_complete';
  return s;
}

// --- reducer ----------------------------------------------------------------

function reduce(state: HeartsState | null, action: HeartsAction, rng: Rng): HeartsState | null {
  if (!action || typeof action !== 'object') return state;

  if (action.type === 'START_GAME') {
    if (state !== null) return state;
    if (!Array.isArray(action.playerNames) || action.playerNames.length !== NUM_SEATS) return state;
    return startGame(action, rng);
  }

  if (state === null || state.phase === 'game_finished') return state;

  switch (action.type) {
    case 'PASS_CARDS': {
      const seat = state.currentSeat;
      if (!canPassCards(state, seat, action.cards)) return state;
      const s = clone(state);
      // Take the hand's own card objects (never trust the client's `value`).
      const cards = action.cards.map((c) => ({ ...(s.handsBySeat[seat].find((h) => cardEquals(h, c)) as Card) }));
      for (const c of cards) removeCard(s.handsBySeat[seat], c);
      s.passPicks[seat] = cards;
      if (s.passPicks.every((p) => p != null)) return exchange(s);
      s.currentSeat = nextSeat(seat);
      return s;
    }

    case 'PLAY_CARD': {
      const seat = state.currentSeat;
      if (!canPlayCard(state, seat, action.card)) return state;
      const s = clone(state);
      const hand = s.handsBySeat[seat];
      const card = hand.find((c) => cardEquals(c, action.card)) as Card;
      removeCard(hand, card);
      const trick = s.currentTrick as NonNullable<HeartsState['currentTrick']>;
      trick.plays.push({ seat, card });
      if (card.suit === 'hearts') s.heartsBroken = true;
      if (trick.plays.length < NUM_SEATS) {
        s.currentSeat = nextSeat(seat);
        return s;
      }
      // 4th card → resolve the trick.
      const winner = trickWinner(trick.plays);
      trick.winnerSeat = winner;
      s.takenBySeat[winner] += playsPoints(trick.plays);
      s.tricksBySeat[winner] += 1;
      s.tricksPlayed += 1;
      s.lastTrick = { leadSeat: trick.leadSeat, plays: trick.plays.map((p) => ({ seat: p.seat, card: { ...p.card } })), winnerSeat: winner };
      if (trick.plays.some((p) => isQueenOfSpades(p.card))) s.queenSeat = winner;
      if (s.tricksPlayed < HAND_TRICKS) {
        s.currentTrick = { leadSeat: winner, plays: [], winnerSeat: null };
        s.currentSeat = winner;
        return s;
      }
      return scoreHand(s);
    }

    case 'START_NEXT_HAND': {
      if (state.phase !== 'hand_complete') return state;
      const s = clone(state);
      s.handNumber += 1;
      s.dealerSeat = nextSeat(s.dealerSeat);
      return dealInto(s, rng);
    }

    default:
      return state;
  }
}

export function heartsReducer(
  state: HeartsState | null,
  action: HeartsAction,
  ctx?: HeartsContext,
): HeartsState | null {
  try {
    return reduce(state, action, ctx?.rng ?? Math.random);
  } catch {
    return state;
  }
}
