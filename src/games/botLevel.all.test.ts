// Stage 46.0 — every game's definition drives its bots at every difficulty: the move a bot
// returns is always accepted by that game's reducer, over a stretch of real play from a
// started table, and 'normal' is the default when no level is given.
import { describe, it, expect } from 'vitest';
import { makeRng } from '../core/rng';
import { GAME_DEFINITIONS } from './registry';
import { normalizeBotLevel, type BotLevel } from './botSearch';
import { buildCreateIntent, firstConnectMessage } from '../net/online';
import type { RoomSnapshot } from '../net/messages';
import type { GameType } from './catalog';

const SEATS: Record<GameType, number> = { king: 4, durak: 4, deberc: 4, tarneeb: 4, preferans: 3, 'fifty-one': 4, poker: 4, hearts: 4 };

function room(gameType: GameType): RoomSnapshot {
  const n = SEATS[gameType];
  return {
    code: 'ABCD', gameType,
    members: Array.from({ length: n }, (_, i) => ({ clientId: String(i), name: `P${i}`, role: 'player', seatIndex: i, isHost: i === 0, connected: true, type: 'ai' })),
    playerCount: n, modeSelectionType: 'fixed', turnTimerSec: 0, started: false, hasPassword: false,
  } as unknown as RoomSnapshot;
}

// Public screens the server advances itself (bots return null there).
const ADVANCE = ['NEXT_TRICK', 'NEXT_ROUND', 'NEXT_HAND', 'START_NEXT_HAND', 'START_NEXT_ROUND'];

describe('bot levels across all games (Stage 46.0)', () => {
  for (const [id, def] of Object.entries(GAME_DEFINITIONS)) {
    for (const level of ['easy', 'normal', 'hard'] as BotLevel[]) {
      it(`${id} / ${level}: every bot move is legal`, () => {
        const rng = makeRng(42);
        let s = def.reducer(null, def.buildStartAction(room(id as GameType)), { rng });
        let moves = 0;
        for (let i = 0; i < 60 && s && !def.isFinished(s); i++) {
          const a = def.botAction(s, level);
          let next = a ? def.reducer(s, a, { rng }) : s;
          if (!a) {
            for (const type of ADVANCE) { next = def.reducer(s, { type } as never, { rng }); if (next !== s) break; }
            if (next === s) break;
          } else {
            expect(next, `${id} ${level} illegal ${JSON.stringify(a)}`).not.toBe(s);
            moves++;
          }
          s = next;
        }
        expect(moves).toBeGreaterThan(5);
      }, 30_000);
    }
  }
});

describe('bot level preference + room intent', () => {
  it('normalizes anything unknown to normal', () => {
    expect(normalizeBotLevel('hard')).toBe('hard');
    expect(normalizeBotLevel('easy')).toBe('easy');
    for (const v of [undefined, null, '', 'HARD', 3, {}]) expect(normalizeBotLevel(v)).toBe('normal');
  });

  it('the host choice reaches CREATE_ROOM; normal is omitted (legacy shape)', () => {
    const base = { gameType: 'durak' as const, name: 'A', modeSelectionType: 'fixed' as const };
    expect(firstConnectMessage(buildCreateIntent({ ...base, botLevel: 'hard' }))).toMatchObject({ t: 'CREATE_ROOM', botLevel: 'hard' });
    expect(firstConnectMessage(buildCreateIntent({ ...base, botLevel: 'normal' }))).not.toHaveProperty('botLevel');
    expect(firstConnectMessage(buildCreateIntent(base))).not.toHaveProperty('botLevel');
  });
});
