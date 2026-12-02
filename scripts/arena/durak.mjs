// ---------------------------------------------------------------------------
// Bot difficulty arena (Stage 46.0):
//   `npx tsx scripts/arena/durak.mjs [deals] [levels] [players] [variants]`
//   e.g. `npx tsx scripts/arena/durak.mjs 30 easy,normal,hard 2,4 simple,transfer`
//
// Duplicate format: every deal (seed) is played once per seat with the tested level on
// that seat and normal bots everywhere else — same cards each time. Reports how often the
// tested seat ends up the fool (expected 1/N for an equal bot), draws, and the slowest
// single decision of the tested level.
// ---------------------------------------------------------------------------
import { makeRng } from '../../src/core/rng';
import { durakReducer } from '../../src/games/durak/engine';
import { actingDurakSeat, durakBotActionAt } from '../../src/games/durak/botLevel';

const DEALS = Number(process.argv[2] ?? 30);
const LEVELS = (process.argv[3] ?? 'easy,normal,hard').split(',');
const PLAYERS = (process.argv[4] ?? '2,4').split(',').map(Number);
const VARIANTS = (process.argv[5] ?? 'simple').split(',');

function playGame(n, variant, seed, testedSeat, level) {
  const names = Array.from({ length: n }, (_, i) => `P${i}`);
  let s = durakReducer(null, { type: 'START_DURAK', playerNames: names, playerTypes: names.map(() => 'ai'), variant }, { rng: makeRng(seed) });
  let slowest = 0;
  for (let i = 0; i < 4000 && s.status !== 'finished'; i++) {
    const seat = actingDurakSeat(s);
    const lv = seat === testedSeat ? level : 'normal';
    const t0 = performance.now();
    const a = durakBotActionAt(s, lv);
    if (lv === level) slowest = Math.max(slowest, performance.now() - t0);
    const next = durakReducer(s, a);
    if (!a || next === s) throw new Error(`illegal ${JSON.stringify(a)} at ${s.status}`);
    s = next;
  }
  if (s.status !== 'finished') throw new Error(`seed ${seed}: did not finish`);
  return { fool: s.foolId === `player-${testedSeat}`, draw: s.isDraw, slowest };
}

for (const variant of VARIANTS) {
  for (const n of PLAYERS) {
    for (const level of LEVELS) {
      let fools = 0, draws = 0, games = 0, slowest = 0;
      const t0 = performance.now();
      for (let d = 0; d < DEALS; d++) {
        for (let seat = 0; seat < n; seat++) {
          const r = playGame(n, variant, 5000 + d, seat, level);
          games++; if (r.fool) fools++; if (r.draw) draws++;
          slowest = Math.max(slowest, r.slowest);
        }
      }
      console.log(`durak ${variant} ${n}p ${level.padEnd(6)}: tested seat fool ${fools}/${games} = ${(100 * fools / games).toFixed(1)}% (equal = ${(100 / n).toFixed(1)}%)  draws ${draws}  slowest move ${slowest.toFixed(0)}ms  total ${((performance.now() - t0) / 1000).toFixed(0)}s`);
    }
  }
}
