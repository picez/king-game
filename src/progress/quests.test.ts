import { describe, expect, it } from 'vitest';
import type { XpEvent } from './levels';
import { parseMyLevel } from './levels';
import {
  foldQuests, parseQuests, QUEST_GAMES, QUEST_SOLITAIRES, QUEST_XP, QUESTS_START, questDay, questProgress, questsForDay, type Quest,
} from './quests';

const DAY = Date.UTC(2026, 11, 15, 12, 0); // 15 Dec, midday Kyiv
const match = (o: Partial<Extract<XpEvent, { kind: 'match' }>> = {}): XpEvent => ({
  kind: 'match', game: 'durak', outcome: 'loss', withBots: true, accounts: 1, startedAt: DAY - 600_000, at: DAY, ...o,
});
const sol = (game = 'klondike-1', daily = false, at = DAY): XpEvent => ({ kind: 'solitaire', game, daily, at });
const q = (kind: Quest['kind'], n: number, game?: string): Quest => ({ id: 'x', kind, n, xp: 10, ...(game ? { game } : {}) });

describe('questDay', () => {
  it('turns over at midnight Kyiv, not UTC', () => {
    // 15 Dec 22:30 UTC is already 16 Dec 00:30 in Kyiv (UTC+2 in winter).
    expect(questDay(Date.UTC(2026, 11, 15, 21, 59))).toBe('2026-12-15');
    expect(questDay(Date.UTC(2026, 11, 15, 22, 30))).toBe('2026-12-16');
    // Summer time: UTC+3.
    expect(questDay(Date.UTC(2027, 6, 1, 20, 59))).toBe('2027-07-01');
    expect(questDay(Date.UTC(2027, 6, 1, 21, 1))).toBe('2027-07-02');
  });
});

describe('questsForDay', () => {
  it('is the same for everyone on a day and gives one quest per slot', () => {
    const a = questsForDay('2026-12-15');
    expect(questsForDay('2026-12-15')).toEqual(a);
    expect(a).toHaveLength(3);
    expect(a.map((x) => x.xp)).toEqual([QUEST_XP.easy, QUEST_XP.solo, QUEST_XP.hard]);
    expect(['solitaire', 'daily']).toContain(a[1].kind);
    expect(['play']).toContain(a[0].kind);
    expect(new Set(a.map((x) => x.id)).size).toBe(3);
  });

  it('varies over a month and only names known games', () => {
    const ids = new Set<string>();
    for (let d = 1; d <= 31; d++) {
      for (const x of questsForDay(`2027-01-${String(d).padStart(2, '0')}`)) {
        ids.add(x.id);
        if (x.game) expect([...QUEST_GAMES, ...QUEST_SOLITAIRES] as string[]).toContain(x.game);
      }
    }
    expect(ids.size).toBeGreaterThan(10);
  });
});

describe('questProgress', () => {
  it('counts online matches, bots included, but not ones under a minute', () => {
    const ev = [match(), match({ game: 'king' }), match({ startedAt: DAY - 30_000 })];
    expect(questProgress(q('play', 3), ev)).toBe(2);
    expect(questProgress(q('play', 1, 'king'), ev)).toBe(1);
    expect(questProgress(q('play', 1, 'poker'), ev)).toBe(0);
  });

  it('a match of unknown length (poker) counts', () => {
    expect(questProgress(q('play', 1), [match({ game: 'poker', startedAt: null })])).toBe(1);
  });

  it('wins, people and variety', () => {
    const ev = [match({ outcome: 'win' }), match({ game: 'fifty-one', withBots: false, accounts: 3 }), match({ game: 'fifty-one' })];
    expect(questProgress(q('win', 1), ev)).toBe(1);
    expect(questProgress(q('win', 1, 'fifty-one'), ev)).toBe(0);
    expect(questProgress(q('people', 1), ev)).toBe(1);
    expect(questProgress(q('people', 1), [match({ withBots: false, accounts: 1 })])).toBe(0);
    expect(questProgress(q('variety', 2), ev)).toBe(2);
  });

  it('solitaires, a variant and the daily deal', () => {
    const ev = [sol(), sol('spider-1'), sol('klondike-1', true)];
    expect(questProgress(q('solitaire', 3), ev)).toBe(3);
    expect(questProgress(q('solitaire', 1, 'spider-1'), ev)).toBe(1);
    expect(questProgress(q('daily', 1), ev)).toBe(1);
    expect(questProgress(q('daily', 1), [sol()])).toBe(0);
    expect(questProgress(q('play', 1), ev)).toBe(0);
  });

  it('never goes past n', () => {
    expect(questProgress(q('solitaire', 1), [sol(), sol(), sol()])).toBe(1);
  });
});

describe('foldQuests', () => {
  /** Events that finish every quest of a day. */
  function finishAll(at: number): XpEvent[] {
    const all: XpEvent[] = [];
    for (const g of QUEST_GAMES) all.push(match({ game: g, outcome: 'win', withBots: false, accounts: 2, startedAt: at - 600_000, at }));
    for (const v of QUEST_SOLITAIRES) for (let i = 0; i < 3; i++) all.push(sol(v, i === 0, at));
    return all;
  }

  it('pays each finished quest once per day, outside any ceiling', () => {
    const day2 = DAY + 86_400_000;
    const ev = [...finishAll(DAY), ...finishAll(DAY), ...finishAll(day2)];
    const s = foldQuests(ev, day2);
    const perDay = QUEST_XP.easy + QUEST_XP.solo + QUEST_XP.hard;
    expect(s.earned).toBe(perDay * 2);
    expect(s.day).toBe(questDay(day2));
    expect(s.today.every((x) => x.done)).toBe(true);
  });

  it('shows today with zero progress when nothing was played', () => {
    const s = foldQuests([], DAY);
    expect(s.earned).toBe(0);
    expect(s.today).toHaveLength(3);
    expect(s.today.every((x) => x.progress === 0 && !x.done)).toBe(true);
  });

  it('days before the launch pay nothing and show nothing', () => {
    const before = Date.UTC(2026, 11, 1, 12);
    expect(questDay(before) < QUESTS_START).toBe(true);
    const s = foldQuests(finishAll(before), before);
    expect(s.earned).toBe(0);
    expect(s.today).toEqual([]);
  });

  it('a partial day pays only what is done', () => {
    const today = questsForDay(questDay(DAY));
    const solo = today[1];
    const ev = solo.kind === 'daily' ? [sol('klondike-1', true)] : Array.from({ length: solo.n }, () => sol(solo.game ?? 'klondike-1'));
    const s = foldQuests(ev, DAY);
    expect(s.earned).toBe(QUEST_XP.solo);
    expect(s.today.filter((x) => x.done).map((x) => x.id)).toEqual([solo.id]);
  });
});

describe('the wire', () => {
  it('parseQuests keeps good rows and drops junk', () => {
    const good = { id: 'play:2', kind: 'play', n: 2, xp: 40, progress: 5 };
    const out = parseQuests([good, { id: 1 }, { id: 'x', kind: 'hack', n: 1 }, { id: 'y', kind: 'win', n: 0 }, null]);
    expect(out).toEqual([{ id: 'play:2', kind: 'play', n: 2, xp: 40, progress: 2, done: true }]);
    expect(parseQuests('nope')).toEqual([]);
  });

  it('an older server without quests still parses', () => {
    const lv = parseMyLevel({ level: { xp: 120, today: 0, fromAchievements: 0, looks: {}, recent: [] } });
    expect(lv?.quests).toEqual([]);
    expect(lv?.fromQuests).toBe(0);
  });
});
