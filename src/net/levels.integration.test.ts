// ---------------------------------------------------------------------------
// Stage 45 — profile levels on a REAL PostgreSQL (migrated through 0018).
// SKIPPED unless TEST_DATABASE_URL is set (see onlineMatches.integration.test.ts).
// ---------------------------------------------------------------------------
import { NO_LOOKS } from '../progress/levels';
import { describe, it, expect } from 'vitest';
import { buildOnlineMatchMeta } from './onlineMatch';
import type { GameType } from '../games/catalog';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
let seq = 0;
/** XP without the daily quests (Stage 54): which quests a day brings depends on the date the suite runs. */
const base = (l: { xp: number; fromQuests: number }): number => l.xp - l.fromQuests;

describe.skipIf(!TEST_DATABASE_URL)('levels repository (real PostgreSQL)', () => {
  async function setup() {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    const users = await import('../../server/db/users');
    const repo = await import('../../server/db/onlineMatches');
    const levels = await import('../../server/db/levels');
    const { getDb } = await import('../../server/db/client');
    const sql = (await getDb())!.sql as any;
    const account = (name: string) => users.createAccountUser({ email: null, name, emailVerified: false });
    /** A finished match that lasted `minutes`, ending now. */
    async function play(seats: (string | 'bot')[], outcomes: ('win' | 'loss' | 'draw')[], o: { minutes?: number; game?: GameType; room?: string; forfeit?: number } = {}) {
      const id = `lv-${Date.now().toString(36)}-${seq++}`;
      const end = Date.now();
      const meta = buildOnlineMatchMeta({
        matchId: id, gameType: o.game ?? 'durak', roomCode: o.room ?? id, startedAt: end - (o.minutes ?? 10) * 60_000,
        seats: seats.map((u, seat) => (u === 'bot' ? { seat, type: 'ai' as const, userId: null } : { seat, type: 'human' as const, userId: u })),
      });
      await repo.recordOnlineMatchStart(meta);
      if (o.forfeit != null) await repo.applyPermanentForfeitTx({ matchId: id, seatIndex: o.forfeit, userId: seats[o.forfeit], at: new Date(end) });
      await repo.recordOnlineMatchFinish(id, new Map(outcomes.map((r, i) => [i, r])), new Date(end));
      return { id, meta };
    }
    /** The rated twin of a match (games + game_players). */
    async function rated(user: string, other: string, game: string, room: string, won: boolean) {
      const [g] = await sql`INSERT INTO games (game_key, room_code, game_type, player_count) VALUES (${`lv-${Date.now()}-${seq++}`}, ${room}, ${game}, 2) RETURNING id`;
      await sql`INSERT INTO game_players (game_id, seat_index, player_id, user_id, name, type, final_total, is_winner)
        VALUES (${g.id}, 0, 'player-0', ${user}, 'a', 'human', 0, ${won}), (${g.id}, 1, 'player-1', ${other}, 'b', 'human', 0, ${!won})`;
    }
    return { users, levels, sql, account, play, rated };
  }

  it('reads a match with people, a bot match and a forfeit; a re-read changes nothing', async () => {
    const { levels, account, play } = await setup();
    const [A, B] = [await account('LV-A'), await account('LV-B')];
    await play([A, B], ['win', 'loss']);
    const first = await levels.getMyLevel(A);
    expect(first).toMatchObject({ today: 110 });
    expect(base(first)).toBe(110);
    expect(first.quests).toHaveLength(3);
    expect(first.fromQuests).toBe(first.quests.filter((q) => q.done).reduce((n, q) => n + q.xp, 0));
    expect(base(await levels.getMyLevel(A))).toBe(110);
    expect(base(await levels.getMyLevel(B))).toBe(60);
    await play([A, 'bot'], ['win', 'loss']);
    const a = await levels.getMyLevel(A);
    expect(base(a)).toBe(150);
    expect(a.recent[0]).toMatchObject({ game: 'durak', source: 'bots', outcome: 'win', xp: 40 });
    expect(a.recent[0].ageMs).toBeLessThan(60_000);
    await play([A, B], ['loss', 'win'], { forfeit: 0 });
    expect(base(await levels.getMyLevel(A))).toBe(150); // the leaver earns nothing
  });

  it('a rated match stored in both models counts once; poker and old games count from `games`', async () => {
    const { levels, account, play, rated } = await setup();
    const [A, B] = [await account('LV-C'), await account('LV-D')];
    await play([A, B], ['win', 'loss'], { room: 'LVTW', game: 'tarneeb' });
    await rated(A, B, 'tarneeb-solo', 'LVTW', true);
    expect(base(await levels.getMyLevel(A))).toBe(110);
    await rated(A, B, 'poker', 'LVPK', true);
    expect(base(await levels.getMyLevel(A))).toBe(110 + 115);
    expect((await levels.getMyLevel(A)).recent.map((r) => r.game).sort()).toEqual(['poker', 'tarneeb']);
  });

  it('counts verified solitaire wins and badges', async () => {
    const { levels, account, sql } = await setup();
    const A = await account('LV-E');
    await sql`INSERT INTO solitaire_results (user_id, variant, seed, daily, moves, duration_ms) VALUES
      (${A}, 'freecell', 1, NULL, 90, 60000), (${A}, 'freecell', 2, current_date, 90, 60000)`;
    expect(base(await levels.getMyLevel(A))).toBe(60);
    await sql`INSERT INTO user_stats (user_id, game_type, games_played, games_won) VALUES (${A}, 'durak', 1, 1)`;
    const lv = await levels.getMyLevel(A);
    expect(lv.fromAchievements).toBeGreaterThan(0);
    expect(base(lv)).toBe(60 + lv.fromAchievements);
  });

  it('stores only the looks the level has opened', async () => {
    const { levels, account } = await setup();
    const A = await account('LV-F');
    expect(await levels.saveLooks(A, { frame: 'joker', color: 'gold', badge: '♠️', title: 'rookie', winTune: 'jazz' }))
      .toEqual({ ...NO_LOOKS, badge: '♠️', title: 'rookie' });
    // Stage 46.1: the newer slots round-trip through user_looks.more.
    expect((await levels.getMyLevel(A)).looks.title).toBe('rookie');
    expect(await levels.getPublicLevel(A)).toEqual({ level: 1, frame: null, color: null, badge: '♠️', title: 'rookie', avatar: null });
    await levels.saveLooks(A, { badge: null });
    expect((await levels.getMyLevel(A)).looks.badge).toBeNull();
  });

  it('a guest who signs in keeps the XP of online matches', async () => {
    const { users, levels, account, play, sql } = await setup();
    const { mergeGuestInto } = await import('../../server/db/merge');
    const [A, B] = [await account('LV-G'), await account('LV-H')];
    const guest = (await users.getOrCreateGuest(`lv-guest-${Date.now()}`)).id;
    await play([guest, B], ['win', 'loss']);
    const both = await play([guest, A], ['loss', 'win']); // the same person on two devices
    expect((await mergeGuestInto(guest, A)).merged).toBe(true);
    expect(base(await levels.getMyLevel(A))).toBe(110 + 110); // the guest's win + the account's own seat in the shared match
    const rows = await sql`SELECT user_id FROM online_match_participants WHERE match_id = ${both.id} ORDER BY seat_index`;
    expect(rows.map((r: any) => r.user_id)).toEqual([guest, A]);
  });

  it('Stage 55: the season table ranks this month\'s XP and marks the caller', async () => {
    const { account, play } = await setup();
    const seasons = await import('../../server/db/seasons');
    const [A, B] = [await account('LV-S1'), await account('LV-S2')];
    await play([A, B], ['win', 'loss']);
    seasons.resetSeasonCache();
    const board = await seasons.getSeasonBoard(A);
    expect(board.season).toMatch(/^\d{4}-\d{2}$/);
    expect(board.me?.rank).toBeGreaterThan(0);
    expect(board.me!.points).toBeGreaterThanOrEqual(110);
    expect(board.endsInMs).toBeGreaterThan(0);
    const other = await seasons.getSeasonBoard(B);
    expect(other.me!.points).toBeLessThan(board.me!.points + 1);
    expect(board.board.filter((r) => r.self).length).toBeLessThanOrEqual(1);
  });
});
