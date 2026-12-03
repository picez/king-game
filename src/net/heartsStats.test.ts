import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  isFinishedHeartsGame, summarizeFinishedHeartsGame, computeHeartsStatDeltas, heartsFinishSignature,
} from './heartsStats';
import { parseHeartsStats } from './statsApi';
import { emptyHeartsTelemetry } from '../games/hearts/engine';
import type { HeartsState } from '../games/hearts/types';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

/** A FINISHED match; cards are omitted — the summarizer must read public fields only. */
function finished(over: Partial<HeartsState> = {}): HeartsState {
  const telemetry = emptyHeartsTelemetry();
  telemetry.moonsShotBySeat = [0, 1, 0, 0];
  telemetry.qsTakenBySeat = [2, 0, 3, 1];
  telemetry.zeroHandsBySeat = [1, 3, 0, 2];
  return {
    gameType: 'hearts', phase: 'game_finished',
    players: [0, 1, 2, 3].map((i) => ({ id: `player-${i}`, name: `P${i}`, seatIndex: i, type: i === 3 ? 'ai' : 'human' })),
    dealerSeat: 0, currentSeat: 0, handsBySeat: [[], [], [], []], handNumber: 6, passDir: 'right',
    passPicks: [null, null, null, null], received: [null, null, null, null], heartsBroken: false,
    currentTrick: null, tricksPlayed: 13, lastTrick: null, takenBySeat: [0, 0, 0, 0], tricksBySeat: [0, 0, 0, 0],
    queenSeat: null, scoresBySeat: [104, 38, 61, 38], targetScore: 100, options: { targetScore: 100 },
    lastHand: null, handHistory: Array.from({ length: 6 }, () => ({ handNumber: 1, passDir: 'left' as const, takenBySeat: [], tricksBySeat: [], deltaBySeat: [], moonSeat: null, queenSeat: null })),
    winnerSeats: [1, 3], telemetry,
    ...over,
  };
}

describe('Hearts stats summarizer', () => {
  it('only finished games count', () => {
    expect(isFinishedHeartsGame(finished())).toBe(true);
    expect(isFinishedHeartsGame(finished({ phase: 'hand_complete' }))).toBe(false);
    expect(isFinishedHeartsGame(null)).toBe(false);
  });

  it('ties at the bottom all win; telemetry flows into the deltas', () => {
    const sum = summarizeFinishedHeartsGame(finished());
    expect(sum.winners).toEqual(['player-1', 'player-3']);
    expect(sum.handsPlayed).toBe(6);
    const d = computeHeartsStatDeltas(sum);
    expect(d.map((x) => x.won)).toEqual([false, true, false, true]);
    expect(d[1]).toMatchObject({ moonsShot: 1, qsTaken: 0, cleanHands: 3, noQueenGame: true, finalScore: 38 });
    expect(d[0].noQueenGame).toBe(false);
  });

  it('the finish signature is stable and card-free', () => {
    expect(heartsFinishSignature(finished())).toBe(heartsFinishSignature(finished()));
    expect(heartsFinishSignature(finished())).toBe('hearts|6|104:38:61:38|player-1,player-3');
  });

  it('the client parser is null-safe', () => {
    expect(parseHeartsStats(null)).toMatchObject({ gamesPlayed: 0, winRate: null, bestScore: null, moonsShot: 0 });
    expect(parseHeartsStats({ stats: { gamesPlayed: 4, gamesWon: 1, totalScore: 200, moonsShot: 2 } }))
      .toMatchObject({ winRate: 25, averageScore: 50, moonsShot: 2 });
  });
});

describe('Hearts stats wiring', () => {
  it('server/index.ts routes a finished Hearts game to its recorder + signature; API has the routes', () => {
    const idx = read('server/index.ts');
    expect(idx).toContain('heartsFinishSignature');
    expect(idx).toContain('recordFinishedHeartsGame');
    const api = read('server/api.ts');
    expect(api).toContain('/api/games/hearts/stats');
    expect(api).toContain('/api/games/hearts/leaderboard');
  });

  it('no migration for Hearts: none mentions hearts', () => {
    // (Stage 51.3 added 0019_app_login — unrelated to Hearts — so "latest is 0018" no longer holds.)
    const files = readdirSync(join(process.cwd(), 'server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
    expect(files.some((f) => /^0018_/.test(f))).toBe(true);
    for (const f of files) expect(read(`server/db/migrations/${f}`)).not.toMatch(/'hearts'/);
  });

  it('the pure summarizer never touches cards', () => {
    const src = read('src/net/heartsStats.ts').replace(/\/\/.*$/gm, '');
    expect(src).not.toMatch(/handsBySeat|passPicks|received|currentTrick|lastTrick/);
  });
});
