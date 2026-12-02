// ---------------------------------------------------------------------------
// Poker bot difficulty arena (Stage 46.0): `npx tsx scripts/arena/poker.mjs [deals] [levels] [players]`
//
// Duplicate format: every deal (seed) is played once per seat, with the SAME cards,
// rotating which seat runs the tested level; everyone else plays normal. One hand per
// deal from a fresh 100-BB match (1000 chips, 5/10 blinds), button rotated by the seed.
// Summed over the rotations, an all-normal table nets exactly 0, so the tested level's
// average chip change is a low-variance edge estimate. Reported as big blinds / 100 hands.
// ---------------------------------------------------------------------------
import { makeRng } from '../../src/core/rng';
import { pokerReducer } from '../../src/games/poker/engine';
import { pokerBotActionAt } from '../../src/games/poker/botLevel';
import { getActingPokerSeat } from '../../src/games/poker/rules';

const DEALS = Number(process.argv[2] ?? 150);
const LEVELS = (process.argv[3] ?? 'normal,easy,hard').split(',');
const TABLES = (process.argv[4] ?? '2,4').split(',').map(Number);
const STACK = 1000, SB = 5, BB = 10;

function playHand(seed, players, testedSeat, level) {
  const rng = makeRng(seed);
  const names = Array.from({ length: players }, (_, i) => `p${i}`);
  let s = pokerReducer(null, {
    type: 'START_GAME', playerNames: names, playerTypes: names.map(() => 'ai'), playerCount: players,
    buttonSeat: seed % players, options: { startingStack: STACK, smallBlind: SB, bigBlind: BB },
  }, { rng });
  let slowest = 0, decisions = 0, aggr = 0, shoves = 0;
  for (let i = 0; i < 200 && s.phase === 'betting'; i++) {
    const seat = getActingPokerSeat(s);
    const lv = seat === testedSeat ? level : 'normal';
    const t0 = performance.now();
    const a = pokerBotActionAt(s, seat, lv);
    if (seat === testedSeat) {
      if (lv !== 'normal') slowest = Math.max(slowest, performance.now() - t0);
      decisions++;
      if (a.type === 'BET' || a.type === 'RAISE' || a.type === 'ALL_IN') aggr++;
      if (a.type === 'ALL_IN') shoves++;
    }
    const next = pokerReducer(s, a, { rng });
    if (next === s) throw new Error(`illegal ${JSON.stringify(a)} by ${lv}`);
    s = next;
  }
  return { chips: s.stacksBySeat[testedSeat] - STACK, slowest, decisions, aggr, shoves };
}

for (const players of TABLES) {
  for (const level of LEVELS) {
    let sum = 0, sumSq = 0, n = 0, slowest = 0, decisions = 0, aggr = 0, shoves = 0;
    const t0 = performance.now();
    for (let d = 0; d < DEALS; d++) {
      let dealSum = 0;
      for (let seat = 0; seat < players; seat++) {
        const r = playHand(7000 + d, players, seat, level);
        dealSum += r.chips; slowest = Math.max(slowest, r.slowest); n++;
        decisions += r.decisions; aggr += r.aggr; shoves += r.shoves;
      }
      sum += dealSum; sumSq += dealSum * dealSum; // the duplicate block is the unit of variance
    }
    const mean = sum / DEALS, sd = Math.sqrt(Math.max(0, sumSq / DEALS - mean * mean));
    const bb100 = (sum / n) / BB * 100;
    const se100 = (sd / Math.sqrt(DEALS)) / players / BB * 100;
    console.log(`poker ${players}p ${level.padEnd(6)} vs normal: ${bb100.toFixed(1)} bb/100 (±${se100.toFixed(1)} s.e.)  hands ${n}  bet/raise ${(100 * aggr / decisions).toFixed(0)}% all-in ${(100 * shoves / decisions).toFixed(1)}% of moves  slowest move ${slowest.toFixed(0)}ms  total ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  }
}
