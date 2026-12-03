import { describe, expect, it } from 'vitest';
import { viewerHasSeat, type ResultSeat, type ResultTeam } from './matchResultModel';

const seat = (isMe?: boolean): ResultSeat => ({ key: 'k' + Math.random(), name: 'n', place: 1, isMe });

describe('viewerHasSeat (review prompt only counts wins of a seated player)', () => {
  it('pass-and-play table with no viewer seat -> false', () => {
    expect(viewerHasSeat([seat(), seat(false)])).toBe(false);
  });
  it('human seat present -> true', () => {
    expect(viewerHasSeat([seat(false), seat(true)])).toBe(true);
  });
  it('teams', () => {
    const team = (isMe?: boolean): ResultTeam => ({ key: 't', label: 'T', won: true, members: [{ name: 'a', isMe }] });
    expect(viewerHasSeat([], [team(false), team(true)])).toBe(true);
    expect(viewerHasSeat([], [team(), team(false)])).toBe(false);
  });
});
