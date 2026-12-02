// ---------------------------------------------------------------------------
// Bot difficulty arena (Stage 46.0): `tsx scripts/arena/tarneeb.mjs [deals] [levels]`
//
// Duplicate format: every deal is played TWICE with the same cards — once with the
// tested level on seats {0,2}, once on {1,3} (Tarneeb pairs) — the rest play normal.
// Reports the tested side's average score margin per hand and the slowest decision.
// ---------------------------------------------------------------------------
import { makeRng } from '../../src/core/rng';
import { tarneebReducer } from '../../src/games/tarneeb/engine';
import { tarneebBotActionAt } from '../../src/games/tarneeb/botLevel';
import { getActingTarneebSeat, teamOfSeat } from '../../src/games/tarneeb/rules';

const game = 'tarneeb';
const DEALS = Number(process.argv[2] ?? 20);
const LEVELS = (process.argv[3] ?? 'easy,hard').split(',');

function tarneebHand(seed, testedTeam, level) {
  const rng = makeRng(seed);
  let s = tarneebReducer(null, { type: 'START_GAME', playerNames: ['a', 'b', 'c', 'd'], playerTypes: ['ai', 'ai', 'ai', 'ai'], options: { targetScore: 41 } }, { rng });
  let slowest = 0;
  for (let i = 0; i < 500 && s.phase !== 'hand_complete' && s.phase !== 'game_finished'; i++) {
    const seat = getActingTarneebSeat(s);
    const lv = teamOfSeat(seat) === testedTeam ? level : 'normal';
    const t0 = performance.now();
    const a = tarneebBotActionAt(s, seat, lv);
    slowest = Math.max(slowest, performance.now() - t0);
    const next = tarneebReducer(s, a, { rng });
    if (next === s) throw new Error(`illegal ${JSON.stringify(a)} at ${s.phase}`);
    s = next;
  }
  const other = testedTeam === 'A' ? 'B' : 'A';
  return { margin: s.scoresByTeam[testedTeam] - s.scoresByTeam[other], slowest };
}

if (game !== 'tarneeb') throw new Error(`unknown game ${game}`);
for (const level of LEVELS) {
  let sum = 0, wins = 0, losses = 0, slowest = 0;
  const t0 = performance.now();
  for (let d = 0; d < DEALS; d++) {
    for (const team of ['A', 'B']) {
      const r = tarneebHand(1000 + d, team, level);
      sum += r.margin; slowest = Math.max(slowest, r.slowest);
      if (r.margin > 0) wins++; else if (r.margin < 0) losses++;
    }
  }
  console.log(`${game} ${level.padEnd(6)} vs normal: margin/hand ${(sum / (DEALS * 2)).toFixed(2)}  hands won ${wins} lost ${losses} of ${DEALS * 2}  slowest move ${slowest.toFixed(0)}ms  total ${(performance.now() - t0) / 1000 | 0}s`);
}
