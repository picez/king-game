// Stage 58 — clubs repository on a REAL PostgreSQL (migrated through 0021).
// SKIPPED unless TEST_DATABASE_URL is set (see onlineMatches.integration.test.ts).
import { describe, it, expect, beforeAll } from 'vitest';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const deps = { isOnline: () => false, seasonPoints: async () => new Map<string, number>() };

describe.skipIf(!TEST_DATABASE_URL)('clubs repository (real PostgreSQL)', () => {
  beforeAll(() => { process.env.DATABASE_URL = TEST_DATABASE_URL; });

  async function user(): Promise<string> {
    const { getDb } = await import('../../server/db/client');
    const { sql } = (await getDb())!;
    const [r] = await sql`INSERT INTO users (display_name) VALUES ('club test') RETURNING id`;
    return String(r.id);
  }
  const name = () => `Club ${Date.now() % 1e8}${Math.floor(Math.random() * 1e4)}`;

  it('create → join → owner hand-over → last one closes', async () => {
    const clubs = await import('../../server/db/clubs');
    const [a, b, c] = [await user(), await user(), await user()];
    const n = name();
    await clubs.createClub(a, n, '🌙');
    await expect(clubs.createClub(a, name(), '🌙')).rejects.toMatchObject({ code: 'already_in_club' });
    await expect(clubs.createClub(b, n.toUpperCase(), '🌙')).rejects.toMatchObject({ code: 'name_taken' });
    const mine = (await clubs.getMyClub(a, deps))!;
    expect(mine.owner).toBe(true);
    await clubs.joinClub(b, mine.code.toLowerCase());
    await clubs.joinClub(c, mine.code);
    expect(await clubs.sameClub(b, c)).toBe(true);
    await expect(clubs.removeMember(b, c)).rejects.toMatchObject({ code: 'not_owner' });
    await clubs.removeMember(a, c);
    expect(await clubs.clubIdOf(c)).toBeNull();
    await clubs.leaveClub(a);
    expect((await clubs.getMyClub(b, deps))!.owner).toBe(true);
    await clubs.leaveClub(b);
    await expect(clubs.joinClub(c, mine.code)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('board sums members season points', async () => {
    const clubs = await import('../../server/db/clubs');
    const [a, b] = [await user(), await user()];
    await clubs.createClub(a, name(), '🐪');
    await clubs.joinClub(b, (await clubs.getMyClub(a, deps))!.code);
    const board = await clubs.clubBoard(a, { seasonPoints: async () => new Map([[a, 1e9], [b, 5]]) });
    expect(board[0]).toMatchObject({ mine: true, members: 2, points: 1e9 + 5 });
  });
});
