import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { normalizeClubCode, parseClubBoard, parseMyClub, sanitizeClubName, isClubEmblem } from './clubs';
import { ClubStart, ClubView } from '../ui/components/ClubPanel';
import { LangProvider } from '../i18n';

describe('clubs rules (Stage 58)', () => {
  it('sanitizes names', () => {
    expect(sanitizeClubName('  Нічні   королі ')).toBe('Нічні королі');
    expect(sanitizeClubName('ab')).toBeNull();
    expect(sanitizeClubName('x'.repeat(25))).toBeNull();
    expect(sanitizeClubName('a‮b\u0000c')).toBe('abc');
    expect(sanitizeClubName(42)).toBeNull();
  });
  it('codes and emblems', () => {
    expect(normalizeClubCode(' abc234 ')).toBe('ABC234');
    expect(normalizeClubCode('ABC10O')).toBeNull(); // no 0/O/1/I
    expect(isClubEmblem('🐪')).toBe(true);
    expect(isClubEmblem('<b>')).toBe(false);
  });
  it('parses the wire defensively', () => {
    expect(parseMyClub({ club: null })).toBeNull();
    const c = parseMyClub({ club: { name: 'Majlis', emblem: '🌙', code: 'ABC234', owner: true, points: 12, rank: 2,
      members: [{ userId: 'u1', displayName: 'A', owner: true, online: true, points: 12, self: true }, { bad: 1 }] } })!;
    expect(c.members).toHaveLength(1);
    expect(c.rank).toBe(2);
    expect(parseClubBoard({ board: [{ name: 'M', emblem: '🌙', members: 3, points: -5 }, null] })).toEqual([{ name: 'M', emblem: '🌙', members: 3, points: 0, mine: false }]);
  });
});

describe('club panel', () => {
  const wrap = (el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangProvider, null, el));
  it('start view offers join + create', () => {
    const html = wrap(h(ClubStart, { busy: false, error: 'not_found', board: [], onCreate: () => {}, onJoin: () => {} }));
    expect(html).toContain('club__emblem-pick');
    expect(html).toContain('role="alert"');
  });
  it('club view lists members; only the owner may remove', () => {
    const club = { name: 'Majlis', emblem: '🌙', code: 'ABC234', owner: false, points: 5, rank: 1, members: [
      { userId: 'u1', displayName: 'A', avatar: null, owner: true, online: true, points: 5, self: false },
      { userId: 'u2', displayName: 'B', avatar: null, owner: false, online: false, points: 0, self: true }] };
    const html = wrap(h(ClubView, { club, board: [], busy: false, onLeave: () => {}, onRemove: () => {} }));
    expect(html).toContain('ABC234');
    expect(html).not.toContain('club__remove');
    expect(wrap(h(ClubView, { club: { ...club, owner: true }, board: [], busy: false, onLeave: () => {}, onRemove: () => {} }))).toContain('club__remove');
  });
});
