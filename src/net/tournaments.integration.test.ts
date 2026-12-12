// Stage 59 — tournaments repository on a REAL PostgreSQL (migrated through 0022).
// SKIPPED unless TEST_DATABASE_URL is set (see onlineMatches.integration.test.ts).
import { describe, it, expect, beforeAll } from 'vitest';
import { recordTable } from '../tournament/bracket';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DATABASE_URL)('tournaments repository (real PostgreSQL)', () => {
  beforeAll(() => { process.env.DATABASE_URL = TEST_DATABASE_URL; });

  async function user(): Promise<string> {
    const { getDb } = await import('../../server/db/client');
    const { sql } = (await getDb())!;
    const [r] = await sql`INSERT INTO users (display_name) VALUES ('tour test') RETURNING id`;
    return String(r.id);
  }

  it('create → join → start → finish → champion XP', async () => {
    const repo = await import('../../server/db/tournaments');
    const [a, b, c] = [await user(), await user(), await user()];
    const code = await repo.createTournament(a, 'durak', 4, 'public');
    await repo.joinTournament(b, code.toLowerCase());
    await expect(repo.startTournament(b, code)).rejects.toMatchObject({ code: 'not_owner' });
    await expect(repo.createTournament(c, 'durak', 5, 'public')).rejects.toMatchObject({ code: 'bad_request' });
    await expect(repo.createTournament(c, 'durak', 4, 'club')).rejects.toMatchObject({ code: 'no_club' });
    const open = await repo.viewTournament(code, b);
    expect(open).toMatchObject({ status: 'open', joined: true, owner: false });
    expect((await repo.listTournaments(c)).some((t) => t.code === code)).toBe(true);

    const started = await repo.startTournament(a, code);
    await expect(repo.joinTournament(c, code)).rejects.toMatchObject({ code: 'not_open' });
    const br = started.bracket;
    const aSlot = br.slots.findIndex((s) => s.userId === a);
    // a wins every table it sits at; the other tables go to their first seat.
    for (let guard = 0; br.champion === null && guard < 10; guard++) {
      const round = br.rounds.length - 1;
      br.rounds[round].tables.forEach((t, ti) => {
        if (t.status !== 'done') recordTable(br, round, ti, [t.seats.includes(aSlot) ? aSlot : t.seats[0]], Date.now());
      });
    }
    expect(br.champion).toBe(aSlot);
    await repo.saveBracket(started.id, br);
    const done = await repo.viewTournament(code, a);
    expect(done.status).toBe('finished');
    expect(done.champion?.self).toBe(true);
    const bonus = await repo.loadTournamentBonuses(a);
    expect(bonus.get(a)?.[0].xp).toBe(150);
    expect((await repo.loadRunning()).some((t) => t.id === started.id)).toBe(false);
  });
});
