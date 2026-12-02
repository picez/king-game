// ---------------------------------------------------------------------------
// Bot difficulty arena (Stage 46.0): `tsx scripts/arena/preferans.mjs [deals] [levels] [variants]`
//
// Duplicate format: every deal is played THREE times with the same cards — the tested
// level sits on seat 0, then 1, then 2; the other two seats play normal. Reports the
// tested seat's average margin per hand = (its score change minus the mean change of
// the two others) minus that same margin of the normal bot in the same chair on the
// same deal (0 = exactly as good as normal), and the slowest single decision.
// `variants` = 'off' (default) or 'on' (misère + распасы enabled).
// ---------------------------------------------------------------------------
import { makeRng } from '../../src/core/rng';
import { preferansReducer } from '../../src/games/preferans/engine';
import { preferansBotActionAt } from '../../src/games/preferans/botLevel';
import { getActingPreferansSeat } from '../../src/games/preferans/rules';

const DEALS = Number(process.argv[2] ?? 30);
const LEVELS = (process.argv[3] ?? 'easy,hard').split(',');
const VARIANTS = (process.argv[4] ?? 'off') === 'on';

function preferansHand(seed, testedSeat, level) {
  const rng = makeRng(seed);
  let s = preferansReducer(null, {
    type: 'START_GAME', playerNames: ['a', 'b', 'c'], playerTypes: ['ai', 'ai', 'ai'], dealerSeat: 0,
    options: { targetScore: 1000, misere: VARIANTS, allPass: VARIANTS },
  }, { rng });
  let slowest = 0;
  for (let i = 0; i < 500 && s.phase !== 'hand_complete' && s.phase !== 'game_finished'; i++) {
    const seat = getActingPreferansSeat(s);
    const lv = seat === testedSeat ? level : 'normal';
    const t0 = performance.now();
    const a = preferansBotActionAt(s, seat, lv);
    if (lv === level) slowest = Math.max(slowest, performance.now() - t0);
    const next = preferansReducer(s, a, { rng });
    if (next === s) throw new Error(`illegal ${JSON.stringify(a)} at ${s.phase}`);
    s = next;
  }
  const d = s.scores;
  const others = d.filter((_, i) => i !== testedSeat);
  return { margin: d[testedSeat] - (others[0] + others[1]) / 2, slowest };
}

// The all-normal result of each (deal, seat) is the baseline a level is compared to:
// "won" = the tested seat did better than the normal bot did in its chair on that deal.
const baseline = new Map();
for (let deal = 0; deal < DEALS; deal++) {
  for (const seat of [0, 1, 2]) baseline.set(`${deal}:${seat}`, preferansHand(1000 + deal, seat, 'normal').margin);
}

for (const level of LEVELS) {
  let sum = 0, wins = 0, losses = 0, slowest = 0;
  const t0 = performance.now();
  for (let deal = 0; deal < DEALS; deal++) {
    for (const seat of [0, 1, 2]) {
      const r = preferansHand(1000 + deal, seat, level);
      const diff = r.margin - baseline.get(`${deal}:${seat}`);
      sum += diff; slowest = Math.max(slowest, r.slowest);
      if (diff > 0) wins++; else if (diff < 0) losses++;
    }
  }
  const n = DEALS * 3;
  console.log(`preferans${VARIANTS ? '+variants' : ''} ${level.padEnd(6)} vs normal: margin/hand ${(sum / n).toFixed(2)}  hands won ${wins} lost ${losses} of ${n}  slowest move ${slowest.toFixed(0)}ms  total ${(performance.now() - t0) / 1000 | 0}s`);
}
