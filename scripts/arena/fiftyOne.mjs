// ---------------------------------------------------------------------------
// Bot difficulty arena (Stage 46.0): `tsx scripts/arena/fiftyOne.mjs [rounds] [levels] [players]`
//
// Duplicate format: every deal (seed) is played once per seat with the tested level on
// that seat and normal everywhere else, so every seat — starter, dealer, the lot — gets
// the same cards under the tested level. One round per deal (START_GAME → round_complete).
// Reports the tested seat's round penalty minus the others' average (NEGATIVE = better),
// rounds won, and the slowest single decision.
// ---------------------------------------------------------------------------
import { makeRng } from '../../src/core/rng';
import { fiftyOneReducer } from '../../src/games/fiftyOne/engine';
import { fiftyOneBotActionAt } from '../../src/games/fiftyOne/botLevel';
import { getActingFiftyOneSeat } from '../../src/games/fiftyOne/rules';

const ROUNDS = Number(process.argv[2] ?? 20);
const LEVELS = (process.argv[3] ?? 'easy,hard').split(',');
const PLAYERS = (process.argv[4] ?? '2,4').split(',').map(Number);

function playRound(seed, players, testedSeat, level) {
  const rng = makeRng(seed);
  const names = Array.from({ length: players }, (_, i) => `p${i}`);
  let s = fiftyOneReducer(null, { type: 'START_GAME', playerNames: names, playerTypes: names.map(() => 'ai'), dealerSeat: 0 }, { rng });
  let slowest = 0;
  for (let i = 0; i < 2000 && s.phase === 'playing'; i++) {
    const seat = getActingFiftyOneSeat(s);
    const lv = seat === testedSeat ? level : 'normal';
    const t0 = performance.now();
    const a = fiftyOneBotActionAt(s, seat, lv);
    if (lv !== 'normal') slowest = Math.max(slowest, performance.now() - t0);
    const next = fiftyOneReducer(s, a, { rng });
    if (next === s) throw new Error(`illegal ${JSON.stringify(a)} at ${s.turnStep}`);
    s = next;
  }
  if (s.phase === 'playing') return { margin: 0, won: false, done: false, slowest };
  const pen = s.lastRound.penaltyBySeat;
  const others = pen.filter((_, i) => i !== testedSeat);
  const margin = pen[testedSeat] - others.reduce((a, b) => a + b, 0) / others.length;
  return { margin, won: s.lastRound.winnerSeat === testedSeat, done: true, slowest };
}

for (const players of PLAYERS) {
  for (const level of LEVELS) {
    let sum = 0, wins = 0, games = 0, stuck = 0, slowest = 0;
    const t0 = performance.now();
    for (let d = 0; d < ROUNDS; d++) {
      for (let seat = 0; seat < players; seat++) {
        const r = playRound(5000 + d, players, seat, level);
        games++; sum += r.margin; slowest = Math.max(slowest, r.slowest);
        if (r.won) wins++;
        if (!r.done) stuck++;
      }
    }
    console.log(`fifty-one ${players}p ${level.padEnd(6)} vs normal: penalty margin/round ${(sum / games).toFixed(1)} (neg = better)  rounds won ${wins}/${games} (fair ${(games / players).toFixed(0)})${stuck ? `  unfinished ${stuck}` : ''}  slowest move ${slowest.toFixed(0)}ms  total ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  }
}
