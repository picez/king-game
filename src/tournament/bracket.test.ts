import { describe, expect, it } from 'vitest';
import {
  abandonTable, attachRoom, championXp, currentRound, markPlaying, parseBracket, recordTable, roundsFor, sizesFor,
  startBracket, sweepDeadline, tableOf, SEAT_DEADLINE_MS, TOURNAMENT_GAMES,
} from './bracket';

const T0 = 1_000_000;

describe('tournament bracket (Stage 59)', () => {
  it('sizes are powers of the table size', () => {
    for (const g of TOURNAMENT_GAMES) for (const n of sizesFor(g)) expect(roundsFor({ game: g, size: n })).toBeGreaterThanOrEqual(1);
    expect(sizesFor('durak')).toEqual([4, 8]);
    expect(sizesFor('king')).toEqual([4, 16]);
    expect(roundsFor({ game: 'durak', size: 8 })).toBe(3);
    expect(roundsFor({ game: 'king', size: 16 })).toBe(2);
    expect(() => startBracket('durak', 6, 1, [], T0)).toThrow();
  });

  it('duel knockout of 4 humans → champion after two rounds', () => {
    const b = startBracket('durak', 4, 7, ['a', 'b', 'c', 'd'], T0);
    expect(b.rounds[0].tables).toHaveLength(2);
    for (const t of b.rounds[0].tables) expect(recordTable(b, 0, b.rounds[0].tables.indexOf(t), [t.seats[0]], T0 + 1)).toBe(true);
    expect(b.rounds).toHaveLength(2);
    const fin = b.rounds[1].tables[0];
    expect(fin.seats).toEqual(b.rounds[0].tables.map((t) => t.winner));
    recordTable(b, 1, 0, [fin.seats[1]], T0 + 2);
    expect(b.champion).toBe(fin.seats[1]);
    expect(currentRound(b)).toBeNull();
    expect(championXp(b)).toBe(150);
  });

  it('bot-only tables are decided at once; a lone human meets the bots', () => {
    const b = startBracket('king', 16, 3, ['me'], T0);
    const r0 = b.rounds[0];
    expect(r0.tables.filter((t) => t.status === 'done')).toHaveLength(3);
    const mine = tableOf(b, 'me')!;
    expect(mine.round).toBe(0);
    expect(attachRoom(b, 0, mine.table, 'ROOM1')).toBe(true);
    expect(markPlaying(b, 0, mine.table)).toBe(true);
    const meSlot = b.slots.findIndex((s) => s.userId === 'me');
    recordTable(b, 0, mine.table, [meSlot], T0 + 5);
    expect(b.rounds).toHaveLength(2);
    expect(tableOf(b, 'me')!.round).toBe(1);
    recordTable(b, 1, 0, [meSlot], T0 + 9);
    expect(b.champion).toBe(meSlot);
    expect(championXp(b)).toBe(50); // only bots to beat
  });

  it('a shared win is broken by lot, deterministically', () => {
    const a = startBracket('hearts', 4, 11, ['a', 'b', 'c', 'd'], T0);
    const b = startBracket('hearts', 4, 11, ['a', 'b', 'c', 'd'], T0);
    const seats = a.rounds[0].tables[0].seats;
    recordTable(a, 0, 0, [seats[0], seats[2]], T0);
    recordTable(b, 0, 0, [seats[0], seats[2]], T0);
    expect(a.champion).toBe(b.champion);
    expect([seats[0], seats[2]]).toContain(a.champion);
    expect(a.rounds[0].tables[0].byLot).toBe(true);
  });

  it('the deadline turns no-shows into bots and decides empty tables', () => {
    const b = startBracket('durak', 4, 5, ['a', 'b', 'c', 'd'], T0);
    expect(sweepDeadline(b, () => [], T0 + 1).changed).toBe(false); // before the deadline
    const ta = tableOf(b, 'a')!;
    const res = sweepDeadline(b, (r, t) => (t === ta.table ? ['a'] : []), T0 + SEAT_DEADLINE_MS);
    expect(res.changed).toBe(true);
    expect(res.startNow).toEqual([ta.table]);
    const other = b.rounds[0].tables[1 - ta.table];
    expect(other.status).toBe('done');
    expect(b.slots.filter((s) => s.absent)).toHaveLength(3);
    expect(tableOf(b, 'b')).toBeNull();
  });

  it('stale moves are ignored; lost rooms are decided by lot; parse is defensive', () => {
    const b = startBracket('fifty-one', 4, 2, ['a', 'b'], T0);
    expect(recordTable(b, 5, 0, [0], T0)).toBe(false);
    const live = b.rounds[0].tables.findIndex((t) => t.status !== 'done');
    expect(abandonTable(b, 0, live, T0)).toBe(true);
    expect(recordTable(b, 0, live, [0], T0)).toBe(false);
    expect(parseBracket(JSON.parse(JSON.stringify(b)))).not.toBeNull();
    expect(parseBracket({ game: 'poker' })).toBeNull();
  });
});
