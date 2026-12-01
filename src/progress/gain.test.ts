import { describe, it, expect, vi, afterEach } from 'vitest';
import { freshAward, noteLevel } from './gain';
import { parseMyLevel } from './levels';
import { fetchMyLevel } from './levelApi';

const level = (recent: unknown[]) => parseMyLevel({ level: { xp: 300, recent } })!;
const award = (p = {}) => ({ game: 'durak', source: 'people', outcome: 'win', xp: 100, ageMs: 3000, ...p });

afterEach(() => vi.unstubAllGlobals());

describe('level gain', () => {
  it('takes the newest award of this game, never an old or a solitaire one', () => {
    expect(freshAward(level([award({ xp: 5 }), award({ xp: 9, ageMs: 9000 })]), 'durak')?.xp).toBe(5);
    expect(freshAward(level([award({ game: 'king' })]), 'durak')).toBeNull();
    expect(freshAward(level([award({ ageMs: 121_000 })]), 'durak')).toBeNull();
    expect(freshAward(level([award({ source: 'solitaire' })]), 'durak')).toBeNull();
  });
  it('announces a level only when it grew since this device last looked', () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
    expect(noteLevel(12, store)).toBeNull(); // first look (past games counted at once)
    expect(noteLevel(12, store)).toBeNull();
    expect(noteLevel(14, store)).toBe(12);
    expect(noteLevel(13, store)).toBeNull();
    expect(noteLevel(5, { getItem: () => { throw new Error('blocked'); }, setItem: () => {} })).toBeNull();
  });
  it('maps the HTTP states', async () => {
    const reply = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => ({ status, json: async () => body }));
    reply(401, {}); expect((await fetchMyLevel('')).state).toBe('unauthenticated');
    reply(503, {}); expect((await fetchMyLevel('')).state).toBe('unavailable');
    reply(200, { nope: 1 }); expect((await fetchMyLevel('')).state).toBe('error');
    reply(200, { level: { xp: 0 } }); expect((await fetchMyLevel('')).state).toBe('ok');
  });
});
