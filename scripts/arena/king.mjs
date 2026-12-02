// ---------------------------------------------------------------------------
// King bot difficulty arena (Stage 46.0):
//   npx tsx scripts/arena/king.mjs [deals] [levels] [players]
//   e.g. npx tsx scripts/arena/king.mjs 12 easy,hard,mc 3,4
//
// Duplicate format: every (deal seed, mode) round is replayed once per seat with the
// SAME cards — the tested level sits on that seat, everyone else plays normal — so
// card luck and seat position cancel out. Rounds are started via Dealer's Choice so
// every mode is covered (no_tricks … last_two_tricks, trump). The metric is the
// tested seat's round score minus the others' average (King: higher is better for
// every seat), compared with the all-normal replay of the same round on the same seat,
// plus the slowest single card decision of the tested seat (setup steps — trump /
// kitty — are normal's at every level and not counted).
//
// `mc` = the shared non-peeking determinized Monte-Carlo (botSearch.hardAction with
// the King redaction, 24 samples, greedy rollouts) — measured for comparison only.
// ---------------------------------------------------------------------------
import { makeRng } from '../../src/core/rng';
import { gameReducer, getActingPlayerId } from '../../src/core/gameEngine';
import { botAction } from '../../src/net/botAction';
import { hardAction } from '../../src/games/botSearch';
import { kingBotActionAt, kingSearchSpec } from '../../src/games/king/botLevel';

const DEALS = Number(process.argv[2] ?? 8);
const LEVELS = (process.argv[3] ?? 'easy,hard').split(',');
const COUNTS = (process.argv[4] ?? '3,4').split(',').map(Number);
const MODES = ['no_tricks', 'no_hearts', 'no_queens', 'no_jacks', 'king_of_hearts', 'last_two_tricks', 'trump'];

function decide(s, level) {
  if (level === 'mc') {
    const normal = botAction(s);
    if (!normal || normal.type !== 'PLAY_CARD') return normal;
    const seat = s.players.findIndex((p) => p.id === normal.playerId);
    return hardAction(kingSearchSpec, s, seat, normal);
  }
  return kingBotActionAt(s, level);
}

const baseCache = new Map();
/** All-normal reference round (independent of the tested seat) — cached. */
function baseline(n, seed, modeId, seat) {
  const key = `${n}/${seed}/${modeId}`;
  if (!baseCache.has(key)) baseCache.set(key, playRound(n, seed, modeId, -1, 'normal'));
  const { totals } = baseCache.get(key);
  return marginOf(totals, seat);
}

function marginOf(totals, seat) {
  const others = totals.filter((_, i) => i !== seat);
  return totals[seat] - others.reduce((a, b) => a + b, 0) / others.length;
}

function playRound(n, seed, modeId, testedSeat, level) {
  const rng = makeRng(seed);
  const names = Array.from({ length: n }, (_, i) => `P${i}`);
  let s = gameReducer(null, { type: 'START_GAME', playerNames: names, playerTypes: names.map(() => 'ai'), modeSelectionType: 'dealer_choice' }, { rng });
  s = gameReducer(s, { type: 'CHOOSE_MODE', modeId });
  let slowest = 0;
  for (let i = 0; i < 500 && (s.status === 'playing' || s.status === 'trick_complete' || s.status === 'select_trump' || s.status === 'kitty_exchange'); i++) {
    if (s.status === 'trick_complete') { s = gameReducer(s, { type: 'NEXT_TRICK' }); continue; }
    const actor = getActingPlayerId(s);
    const seat = s.players.findIndex((p) => p.id === actor);
    const lv = seat === testedSeat ? level : 'normal';
    const t0 = performance.now();
    const a = decide(s, lv);
    // Card plays only: setup steps (trump / kitty rollouts) are normal's at every level.
    if (seat === testedSeat && s.status === 'playing') slowest = Math.max(slowest, performance.now() - t0);
    const next = gameReducer(s, a, { rng });
    if (!next || next === s) throw new Error(`illegal ${JSON.stringify(a)} at ${s.status}`);
    s = next;
  }
  const totals = s.players.map((p) => s.scores[p.id].total);
  return { totals, margin: testedSeat < 0 ? 0 : marginOf(totals, testedSeat), slowest };
}

for (const n of COUNTS) {
  for (const level of LEVELS) {
    let sum = 0, better = 0, worse = 0, rounds = 0, slowest = 0;
    const byMode = {};
    const t0 = performance.now();
    for (let d = 0; d < DEALS; d++) {
      for (const modeId of MODES) {
        for (let seat = 0; seat < n; seat++) {
          const tested = playRound(n, 5000 + d, modeId, seat, level);
          const diff = tested.margin - baseline(n, 5000 + d, modeId, seat); // gain vs normal on the same seat & cards
          sum += diff; rounds++; slowest = Math.max(slowest, tested.slowest);
          byMode[modeId] = (byMode[modeId] ?? 0) + diff;
          if (diff > 1e-9) better++; else if (diff < -1e-9) worse++;
        }
      }
    }
    const perMode = MODES.map((m) => `${m}:${(byMode[m] / (DEALS * n)).toFixed(1)}`).join(' ');
    console.log(`king ${n}p ${level.padEnd(6)} vs normal: gain/round ${(sum / rounds).toFixed(2)}  better ${better} worse ${worse} of ${rounds}  slowest ${slowest.toFixed(0)}ms  ${((performance.now() - t0) / 1000).toFixed(0)}s`);
    console.log(`    per mode: ${perMode}`);
  }
}
