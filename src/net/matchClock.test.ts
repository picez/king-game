import { describe, it, expect } from 'vitest';
import { createRoom, addMember, startGame, snapshot, serializeRoom, deserializeRoom } from './serverCore';
import { formatPlayed } from '../ui/components/matchClock';

describe('«time played» clock (Stage 47.1)', () => {
  it('formats m:ss and h:mm:ss, never negative', () => {
    expect(formatPlayed(7_000)).toBe('0:07');
    expect(formatPlayed(754_000)).toBe('12:34');
    expect(formatPlayed(3_723_000)).toBe('1:02:03');
    expect(formatPlayed(-5_000)).toBe('0:00');
  });

  it('the server stamps the deal time, sends it in the snapshot and keeps it across a restart', () => {
    const room = createRoom({
      code: 'CLCK', gameType: 'durak', playerCount: 2, modeSelectionType: 'fixed',
      host: { clientId: 'c0', reconnectToken: 't0', name: 'P0' }, now: 1,
    });
    expect(snapshot(room).matchStartedAt).toBeUndefined(); // lobby: no clock yet
    addMember(room, { clientId: 'c1', reconnectToken: 't1', name: 'P1' });
    expect(startGame(room, { seed: 7, now: 1_700_000_000_000 }).ok).toBe(true);
    expect(snapshot(room).matchStartedAt).toBe(1_700_000_000_000);
    const restored = deserializeRoom(JSON.parse(JSON.stringify(serializeRoom(room))));
    expect(restored && snapshot(restored).matchStartedAt).toBe(1_700_000_000_000);
  });
});
