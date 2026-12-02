import { describe, it, expect } from 'vitest';
import { AVATARS } from '../core/avatars';
import {
  XP, LEVEL_REWARDS, REWARDS_TOP, allowedLooks, foldXp, levelOf, levelProgress, levelRank, parseMyLevel,
  parsePublicLevel, rewardsBetween, NO_LOOKS, xpForLevel, type XpEvent,
} from './levels';

const T0 = Date.UTC(2026, 11, 1, 10);
const MIN = 60_000;
const match = (p: Partial<Extract<XpEvent, { kind: 'match' }>> = {}): XpEvent => ({
  kind: 'match', game: 'king', outcome: 'loss', withBots: false, accounts: 2, startedAt: T0, at: T0 + 10 * MIN, ...p,
});
const total = (ev: XpEvent[]) => foldXp(ev, T0).earned;

describe('XP per result', () => {
  it('pays for taking part, the result and the length of the match', () => {
    expect(total([match()])).toBe(50 + 10);
    expect(total([match({ outcome: 'win' })])).toBe(50 + 50 + 10);
    expect(total([match({ outcome: 'draw' })])).toBe(50 + 20 + 10);
    expect(total([match({ at: T0 + 500 * MIN })])).toBe(50 + 30); // an idle table is not a farm
    expect(total([match({ startedAt: null })])).toBe(50 + 15);
  });
  it('pays the lower rate with bots, and when only one account sat down', () => {
    expect(total([match({ withBots: true, outcome: 'win' })])).toBe(20 + 10 + 10);
    expect(total([match({ accounts: 1, outcome: 'win' })])).toBe(20 + 10 + 10);
  });
  it('gives nothing for a match under a minute', () => {
    expect(total([match({ outcome: 'win', at: T0 + 59_000 })])).toBe(0);
  });
  it('pays a solitaire win, more for the deal of the day', () => {
    expect(total([{ kind: 'solitaire', game: 'freecell', daily: false, at: T0 }])).toBe(20);
    expect(total([{ kind: 'solitaire', game: 'freecell', daily: true, at: T0 }])).toBe(40);
  });
});

describe('daily ceilings', () => {
  const many = (n: number, p: Partial<Extract<XpEvent, { kind: 'match' }>> = {}) =>
    Array.from({ length: n }, (_, i) => match({ startedAt: T0 + i * MIN, at: T0 + i * MIN + 2 * MIN, ...p }));
  it('caps the total, the bots and the solitaires per UTC day', () => {
    expect(total(many(50))).toBe(XP.cap.total);
    expect(total(many(50, { withBots: true }))).toBe(XP.cap.bots);
    expect(total(Array.from({ length: 50 }, (_, i) => ({ kind: 'solitaire' as const, game: 'yukon', daily: false, at: T0 + i })))).toBe(XP.cap.solitaire);
  });
  it('a full bot ceiling leaves room for games with people', () => {
    expect(total([...many(50, { withBots: true }), match({ startedAt: T0 + 100 * MIN, at: T0 + 110 * MIN })])).toBe(XP.cap.bots + 60);
  });
  it('resets on the next UTC day, whatever order the rows come in', () => {
    const next = match({ startedAt: T0 + 24 * 60 * MIN, at: T0 + 24 * 60 * MIN + 10 * MIN });
    expect(total([next, ...many(50)])).toBe(XP.cap.total + 60);
    expect(foldXp([next, ...many(50)], next.at).today).toBe(60);
  });
  it('marks a trimmed award', () => {
    expect(foldXp(many(50), T0).awards.at(-1)).toMatchObject({ xp: 0, capped: true });
  });
});

describe('the curve', () => {
  it('matches the quiz curve and inverts exactly', () => {
    expect([1, 2, 10, 40].map(xpForLevel)).toEqual([0, 280, 3160, 25300]);
    for (let l = 2; l <= 120; l++) {
      expect(levelOf(xpForLevel(l))).toBe(l);
      expect(levelOf(xpForLevel(l) - 1)).toBe(l - 1);
    }
    expect(levelProgress(-5).level).toBe(1);
  });
  it('the rank climbs from the Two to the Joker', () => {
    expect([1, 3, 4, 28, 37, 39, 40, 99].map(levelRank)).toEqual(['2', '2', '3', 'J', 'A', 'A', '🃏', '🃏']);
  });
});

describe('rewards', () => {
  it('every level from 2 to the top opens something, ids are unique per slot', () => {
    for (let l = 2; l <= REWARDS_TOP; l++) expect(rewardsBetween(l - 1, l).length, `level ${l}`).toBeGreaterThan(0);
    const ids = LEVEL_REWARDS.map((r) => `${r.slot}:${r.id}`);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.max(...LEVEL_REWARDS.map((r) => r.level))).toBe(REWARDS_TOP);
  });
  it('a look above the level, an unknown one or garbage is dropped', () => {
    expect(allowedLooks({ frame: 'gold', color: 'sky', badge: '♠️' }, 2)).toEqual({ ...NO_LOOKS, color: 'sky', badge: '♠️' });
    expect(allowedLooks({ frame: '"><script>', color: 5, badge: 'x', title: 'king', cardBack: 1 }, 99)).toEqual({ ...NO_LOOKS, title: 'king' });
    expect(allowedLooks(null, 5)).toEqual(NO_LOOKS);
    expect(allowedLooks({ title: 'king', felt: 'onyx', winTune: 'fanfare' }, 30)).toEqual({ ...NO_LOOKS, felt: 'onyx', winTune: 'fanfare' });
  });
  it('the level-only avatars are never in the free avatar list', () => {
    for (const r of LEVEL_REWARDS.filter((x) => x.slot === 'avatar')) expect(AVATARS).not.toContain(r.id);
  });
});

describe('wire parsing', () => {
  it('a public level card is strict', () => {
    expect(parsePublicLevel({ level: 3, frame: 'bronze', color: 'gold', userId: 'x', avatar: '🐨', cardBack: 'starry' }))
      .toEqual({ level: 3, frame: 'bronze', color: null, badge: null, title: null, avatar: '🐨' });
    for (const bad of [null, {}, { level: 0 }, { level: 1.5 }, { level: '7' }, { level: 1e9 }]) expect(parsePublicLevel(bad)).toBeNull();
  });
  it('my level recomputes the progress and drops broken rows', () => {
    const r = parseMyLevel({ level: { xp: 300, today: 10, looks: { color: 'sky' }, recent: [{ game: 'king', source: 'people', outcome: 'win', xp: 60, ageMs: 5 }, { game: 'x' }, null] } });
    expect(r).toMatchObject({ level: 2, levelAt: 280, nextAt: 520, looks: { color: 'sky' } });
    expect(r!.recent).toHaveLength(1);
    expect(parseMyLevel({})).toBeNull();
  });
});
