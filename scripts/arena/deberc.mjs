// ---------------------------------------------------------------------------
// Bot difficulty arena (Stage 46.0): `tsx scripts/arena/deberc.mjs [deals] [levels] [players]`
//
// Duplicate format: every deal (one hand) is played once per team with the same cards —
// 4p pairs: the tested level on seats {0,2}, then on {1,3}; 3p solo: on seat 0, 1, 2 in
// turn — everyone else plays normal. Margin = tested team's match score after the hand
// minus the best other team's. Reports average margin per hand, the change against the
// same hand played all-normal (Δ), and the slowest decision.
// ---------------------------------------------------------------------------
import { makeRng } from '../../src/core/rng';
import { debercReducer } from '../../src/games/deberc/engine';
import { debercBotActionAt } from '../../src/games/deberc/botLevel';

const game = 'deberc';
const DEALS = Number(process.argv[2] ?? 20);
const LEVELS = (process.argv[3] ?? 'easy,hard').split(',');
const COUNTS = (process.argv[4] ?? '3,4').split(',').map(Number);

function actorSeat(s) {
  if (s.phase === 'bidding') return s.bidderSeat;
  if (s.phase === 'declaring') return s.meldTurnSeat;
  if (s.phase === 'playing') return s.turnSeat;
  return null;
}

function debercHand(seed, n, testedTeam, level) {
  const rng = makeRng(seed);
  const names = Array.from({ length: n }, (_, i) => `p${i}`);
  let s = debercReducer(null, { type: 'START_DEBERC', playerNames: names, playerTypes: names.map(() => 'ai'), matchSize: 'small' }, { rng });
  let slowest = 0;
  for (let i = 0; i < 500 && s.handHistory.length === 0 && s.phase !== 'finished'; i++) {
    const seat = actorSeat(s);
    const lv = seat != null && s.teamOf[seat] === testedTeam ? level : 'normal';
    const t0 = performance.now();
    const a = debercBotActionAt(s, lv);
    slowest = Math.max(slowest, performance.now() - t0);
    const next = debercReducer(s, a, { rng });
    if (next === s) throw new Error(`illegal ${JSON.stringify(a)} at ${s.phase}`);
    s = next;
  }
  let best = -Infinity;
  for (let t = 0; t < s.teamCount; t++) if (t !== testedTeam) best = Math.max(best, s.matchScore[t]);
  return { margin: s.matchScore[testedTeam] - best, slowest };
}

// 3p: "mine − best other" is negative even for an all-normal table, so every hand is also
// played all-normal and the tested level is judged by the DIFFERENCE on the same deal
// (in 4p the all-normal margins of the two sides cancel, so Δ ≈ margin).
for (const n of COUNTS) {
  const teams = n === 4 ? [0, 1] : [0, 1, 2];
  const base = new Map();
  for (let d = 0; d < DEALS; d++) for (const team of teams) base.set(`${d}:${team}`, debercHand(1000 + d, n, team, 'normal').margin);
  for (const level of LEVELS) {
    let sum = 0, delta = 0, wins = 0, losses = 0, slowest = 0, hands = 0;
    const t0 = performance.now();
    for (let d = 0; d < DEALS; d++) {
      for (const team of teams) {
        const r = debercHand(1000 + d, n, team, level);
        const dm = r.margin - base.get(`${d}:${team}`);
        sum += r.margin; delta += dm; slowest = Math.max(slowest, r.slowest); hands++;
        if (dm > 0) wins++; else if (dm < 0) losses++;
      }
    }
    console.log(`${game} ${n}p ${level.padEnd(6)} vs normal: margin/hand ${(sum / hands).toFixed(2)}  Δ vs all-normal ${(delta / hands).toFixed(2)}  hands better ${wins} worse ${losses} of ${hands}  slowest move ${slowest.toFixed(0)}ms  total ${(performance.now() - t0) / 1000 | 0}s`);
  }
}
