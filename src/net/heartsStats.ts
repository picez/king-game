// ---------------------------------------------------------------------------
// Hearts stats aggregator (pure). Mirrors fiftyOneStats.ts: turns a FINISHED
// authoritative HeartsState into the game-agnostic records the stats layer
// persists. NO DB, NO React. Only public, score-level facts — each seat's final
// total (lower is better), whether it shares first place, hands played and the
// match telemetry counters (moons, Q♠ taken, clean hands, tricks, points).
// NEVER any card / hand / pass detail.
// ---------------------------------------------------------------------------

import type { HeartsState } from '../games/hearts/types';

export interface HeartsPlayerResult {
  seatIndex: number;
  playerId: string;
  name: string;
  type: 'human' | 'ai';
  avatar?: string;
  /** Shares the lowest final total (ties at the bottom all win). */
  isWinner: boolean;
  finalScore: number;
  moonsShot: number;
  qsTaken: number;
  cleanHands: number;
  tricksTaken: number;
  pointsTaken: number;
}

export interface HeartsFinishedSummary {
  playerCount: number;
  players: HeartsPlayerResult[];
  /** playerIds sharing first place (≥1). */
  winners: string[];
  winnerSeats: number[];
  finalScores: number[];
  handsPlayed: number;
  targetScore: number;
}

export interface HeartsStatDelta {
  playerId: string;
  won: boolean;
  lost: boolean;
  finalScore: number;
  handsPlayed: number;
  moonsShot: number;
  qsTaken: number;
  cleanHands: number;
  tricksTaken: number;
  pointsTaken: number;
  /** The whole match without taking the Q♠ once. */
  noQueenGame: boolean;
}

export function isFinishedHeartsGame(state: HeartsState | null): state is HeartsState {
  return !!state && state.phase === 'game_finished';
}

export function summarizeFinishedHeartsGame(state: HeartsState): HeartsFinishedSummary {
  const tel = state.telemetry;
  const winnerSeats = state.winnerSeats ?? [];
  const at = (arr: number[] | undefined, i: number) => (arr && typeof arr[i] === 'number' ? arr[i] : 0);
  const players: HeartsPlayerResult[] = state.players.map((p) => {
    const seat = p.seatIndex;
    return {
      seatIndex: seat,
      playerId: p.id,
      name: p.name,
      type: p.type === 'ai' ? 'ai' : 'human',
      avatar: (p as { avatar?: string }).avatar,
      isWinner: winnerSeats.includes(seat),
      finalScore: at(state.scoresBySeat, seat),
      moonsShot: at(tel?.moonsShotBySeat, seat),
      qsTaken: at(tel?.qsTakenBySeat, seat),
      cleanHands: at(tel?.zeroHandsBySeat, seat),
      tricksTaken: at(tel?.tricksTakenBySeat, seat),
      pointsTaken: at(tel?.pointsTakenBySeat, seat),
    };
  });
  return {
    playerCount: state.players.length,
    players,
    winners: players.filter((p) => p.isWinner).map((p) => p.playerId),
    winnerSeats: winnerSeats.slice(),
    finalScores: state.scoresBySeat.slice(),
    handsPlayed: state.handHistory?.length ?? state.handNumber,
    targetScore: state.targetScore,
  };
}

export function computeHeartsStatDeltas(summary: HeartsFinishedSummary): HeartsStatDelta[] {
  return summary.players.map((p) => ({
    playerId: p.playerId,
    won: p.isWinner,
    lost: !p.isWinner,
    finalScore: p.finalScore,
    handsPlayed: summary.handsPlayed,
    moonsShot: p.moonsShot,
    qsTaken: p.qsTaken,
    cleanHands: p.cleanHands,
    tricksTaken: p.tricksTaken,
    pointsTaken: p.pointsTaken,
    noQueenGame: p.qsTaken === 0,
  }));
}

/** Content fingerprint of a finished game (no card data) — double-record guard. */
export function heartsFinishSignature(state: HeartsState): string {
  const s = summarizeFinishedHeartsGame(state);
  return `hearts|${s.handsPlayed}|${s.finalScores.join(':')}|${[...s.winners].sort().join(',')}`;
}

/** Full, public, derived Hearts stats for one user. */
export interface HeartsStatsView {
  gameType: 'hearts';
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  winRate: number | null;
  /** Hands played across all games. */
  roundsPlayed: number;
  totalScore: number;
  averageScore: number | null;
  /** Lowest (best) final total across games, or null. */
  bestScore: number | null;
  moonsShot: number;
  qsTaken: number;
  cleanHands: number;
  tricksTaken: number;
  pointsTaken: number;
  /** Games finished without taking the Q♠ once. */
  gamesWithoutQueen: number;
  lastGameAt: string | null;
}
