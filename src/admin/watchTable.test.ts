// Stage 53.3 — the admin "watch at the table" view renders every game's REAL table,
// read-only (taps stopped, scroll kept), as the chosen seat sees it.
import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { createRoom, addBot, startGame } from '../net/serverCore';
import type { AdminWatchRoom } from '../net/admin';
import WatchTable, { stateForSeat } from './WatchTable';

const GAMES = [
  ['king', 4], ['durak', 3], ['deberc', 3], ['tarneeb', 4], ['preferans', 3], ['fifty-one', 3], ['hearts', 4], ['poker', 3],
] as const;

function watchRoom(gameType: string, players: number): AdminWatchRoom {
  const room = createRoom({
    code: 'W' + gameType.slice(0, 3).toUpperCase(), gameType: gameType as never, playerCount: players as never,
    modeSelectionType: 'fixed', host: { clientId: 'h', reconnectToken: 'ht', name: 'Host' }, now: 1,
  });
  for (let i = 1; i < players; i++) addBot(room, 'h', { clientId: `b${i}`, reconnectToken: `bt${i}` });
  expect(startGame(room, { seed: 3, now: 1 }).ok).toBe(true);
  return {
    code: room.code, gameType, started: true, matchStartedAt: 1, updatedAt: 1,
    seats: [...room.members.values()].map((m) => ({ seat: m.seatIndex!, name: m.name, type: m.type, connected: true, userId: null })),
    spectators: 0, actingSeat: null, state: room.gameState, moves: [], seq: 0,
  };
}

describe('admin watch at the table', () => {
  it.each(GAMES)('%s renders its real table, read-only', (gameType, players) => {
    const view = watchRoom(gameType, players);
    for (let seat = 0; seat < players; seat++) {
      const html = renderToStaticMarkup(h(WatchTable, { view, seat }));
      expect(html).toContain('aria-readonly="true"');
      expect(html).not.toContain('inert'); // inert froze the 51 meld panel's scroll
      expect(html).toContain('game-stage');
      expect(html.length).toBeGreaterThan(500);
    }
  });

  it('shows the state the chosen seat sees (the game\'s own redaction)', () => {
    const view = watchRoom('fifty-one', 3);
    const s = stateForSeat('fifty-one', view.state, 1) as { handsBySeat: { id: string }[][] };
    expect(s.handsBySeat[1].every((c) => c.id !== 'hidden')).toBe(true);
    expect(s.handsBySeat[0].every((c) => c.id === 'hidden')).toBe(true);
  });

  it('Watch opens the table by default and keeps the text view one click away', () => {
    const src = readFileSync(new URL('./Watch.tsx', import.meta.url), 'utf8');
    expect(src).toContain("useState<'table' | 'text'>('table')");
    expect(src).toContain('📋 Деталі');
    expect(src).toContain('🎴 За столом');
  });
});
