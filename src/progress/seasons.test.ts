import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { XpEvent } from './levels';
import {
  nextSeason, parseSeasonBoard, rankSeason, seasonEndsAt, seasonOf, seasonPoints, seasonTrophies, SEASONS_START,
} from './seasons';
import SeasonPanel, { seasonName } from '../ui/components/SeasonPanel';

const at = (y: number, m: number, d: number, hh = 12) => Date.UTC(y, m - 1, d, hh);
const win = (t: number, o: Partial<Extract<XpEvent, { kind: 'match' }>> = {}): XpEvent => ({
  kind: 'match', game: 'fifty-one', outcome: 'win', withBots: false, accounts: 2, startedAt: t - 20 * 60_000, at: t, ...o,
});

describe('season clock', () => {
  it('a season is a Kyiv calendar month', () => {
    expect(seasonOf(at(2026, 12, 15))).toBe('2026-12');
    // 31 Dec 22:30 UTC is already 1 Jan in Kyiv.
    expect(seasonOf(Date.UTC(2026, 11, 31, 22, 30))).toBe('2027-01');
    expect(nextSeason('2026-12')).toBe('2027-01');
    expect(nextSeason('2027-03')).toBe('2027-04');
  });

  it('ends at midnight Kyiv, winter and summer', () => {
    expect(seasonEndsAt('2026-12')).toBe(Date.UTC(2026, 11, 31, 22)); // UTC+2
    expect(seasonEndsAt('2027-06')).toBe(Date.UTC(2027, 5, 30, 21)); // UTC+3
  });
});

describe('seasonPoints', () => {
  it('splits XP by month and leaves out everything before the first season', () => {
    const ev = [win(at(2026, 11, 20)), win(at(2026, 12, 3)), win(at(2027, 1, 4)), win(at(2027, 1, 5))];
    const p = seasonPoints(ev, at(2027, 1, 6));
    expect(Object.keys(p).sort()).toEqual(['2026-12', '2027-01']);
    expect(p['2026-11']).toBeUndefined();
    expect(p['2027-01']).toBeGreaterThan(p['2026-12']); // two wins against one
    expect(SEASONS_START).toBe('2026-12');
  });

  it('includes the daily quests of that month', () => {
    const ev = [win(at(2026, 12, 20))]; // a win with people: the easy "play" quest of the day is always a play quest
    const withQuests = seasonPoints(ev, at(2026, 12, 21))['2026-12'];
    const matchOnly = 50 + 50 + 20; // join + win + 20 minutes
    expect(withQuests).toBeGreaterThan(matchOnly);
  });
});

describe('ranking and trophies', () => {
  const pts = new Map<string, Record<string, number>>([
    ['a', { '2026-12': 300, '2027-01': 10 }],
    ['b', { '2026-12': 500 }],
    ['c', { '2026-12': 300 }],
    ['d', { '2026-12': 100, '2027-01': 900 }],
    ['e', { '2027-01': 0 }],
  ]);

  it('ranks by points, ties stable by id, nobody with zero', () => {
    expect(rankSeason(pts, '2026-12').map((r) => r.userId)).toEqual(['b', 'a', 'c', 'd']);
    expect(rankSeason(pts, '2027-01').map((r) => r.userId)).toEqual(['d', 'a']);
  });

  it('only finished seasons give trophies, top three each', () => {
    const t = seasonTrophies(pts, at(2027, 1, 10));
    expect(t.get('b')).toEqual([{ season: '2026-12', place: 1 }]);
    expect(t.get('a')).toEqual([{ season: '2026-12', place: 2 }]);
    expect(t.get('c')).toEqual([{ season: '2026-12', place: 3 }]);
    expect(t.has('d')).toBe(false); // January is still running
    expect(seasonTrophies(pts, at(2026, 12, 10)).size).toBe(0);
  });
});

describe('the wire and the panel', () => {
  const raw = {
    season: '2027-01', endsInMs: 3 * 86_400_000,
    board: [{ displayName: 'A', avatar: '🦊', points: 420, self: false, trophies: 1 }, { displayName: null, avatar: null, points: 90, self: true, trophies: 0 }, 'junk'],
    me: { rank: 2, points: 90 },
    myTrophies: [{ season: '2026-12', place: 2 }, { season: 'bad', place: 1 }, { season: '2026-11', place: 9 }],
    last: { season: '2026-12', podium: [{ displayName: 'A', avatar: '🦊', points: 800 }] },
  };

  it('parses and drops junk', () => {
    const b = parseSeasonBoard(raw)!;
    expect(b.board).toHaveLength(2);
    expect(b.myTrophies).toEqual([{ season: '2026-12', place: 2 }]);
    expect(b.last?.podium).toEqual([{ displayName: 'A', avatar: '🦊', points: 800 }]);
    expect(parseSeasonBoard({ season: '2027-13' })).toBeNull();
  });

  it('renders the table, my trophies and last season', () => {
    const html = renderToStaticMarkup(h(SeasonPanel, { result: { state: 'ok', data: parseSeasonBoard(raw)! }, loading: false }));
    expect(html).toContain('420 XP');
    expect(html).toContain('lb-row--me');
    expect(html).toContain('season-trophy');
    expect(html).toContain('season-panel__last');
    expect(html).not.toMatch(/season\.\w|\{n\}|\{name\}|\{rank\}/);
  });

  it('an empty month says so', () => {
    const html = renderToStaticMarkup(h(SeasonPanel, { result: { state: 'ok', data: parseSeasonBoard({ season: '2027-01', board: [] })! }, loading: false }));
    expect(html).toContain('stats-msg--soft');
  });

  it('season names are localised', () => {
    expect(seasonName('2026-12', 'uk')).toMatch(/груд/i);
    expect(seasonName('2026-12', 'en')).toMatch(/December 2026/);
  });
});
