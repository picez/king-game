import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoom, addBot, startGame } from '../../net/serverCore';
import { getGameDefinition } from '../../games/registry';
import { EMPTY_FRAMES, MAX_FRAMES, pushFrame, roundKeyOf, watchableDeals } from './roundFrames';
import { READ_ONLY_TABLE, tableScreen } from '../online/tableScreen';

describe('round frames (Stage 57)', () => {
  it('groups frames by deal and keeps the previous deal', () => {
    let f = EMPTY_FRAMES;
    const a1 = { roundNumber: 1, x: 1 }, a2 = { roundNumber: 1, x: 2 }, b1 = { roundNumber: 2, x: 1 };
    f = pushFrame(f, 'fifty-one', a1);
    f = pushFrame(f, 'fifty-one', a1); // same object: no new frame
    f = pushFrame(f, 'fifty-one', a2);
    expect(f.current?.frames).toEqual([a1, a2]);
    f = pushFrame(f, 'fifty-one', b1);
    expect(f.current?.key).toBe('2');
    expect(f.previous?.frames).toEqual([a1, a2]);
    expect(watchableDeals(f).map((d) => d.key)).toEqual(['1']); // the new deal has one frame only
  });

  it('a new game type starts over; the cap holds', () => {
    let f = pushFrame(EMPTY_FRAMES, 'durak', { a: 1 });
    f = pushFrame(f, 'king', { currentRoundIdx: 0 });
    expect(f.previous).toBeNull();
    for (let i = 0; i < MAX_FRAMES + 20; i++) f = pushFrame(f, 'king', { currentRoundIdx: 0, i });
    expect(f.current!.frames.length).toBe(MAX_FRAMES);
  });

  it('round keys per game', () => {
    expect(roundKeyOf('king', { currentRoundIdx: 3 })).toBe('3');
    expect(roundKeyOf('tarneeb', { handNumber: 4 })).toBe('4');
    expect(roundKeyOf('deberc', { dealerSeat: 2 })).toBe('2');
    expect(roundKeyOf('durak', {})).toBe('game');
  });
});

describe('replay table', () => {
  it.each([['fifty-one', 3], ['durak', 2], ['hearts', 4], ['tarneeb', 4], ['deberc', 3], ['preferans', 3], ['king', 3]] as const)('%s draws a read-only table from a viewer frame', (gameType, players) => {
    const room = createRoom({ code: 'RPLY', gameType: gameType as never, playerCount: players as never, modeSelectionType: 'fixed', host: { clientId: 'h', reconnectToken: 't', name: 'A' }, now: 1 });
    for (let i = 1; i < players; i++) addBot(room, 'h', { clientId: `b${i}`, reconnectToken: `bt${i}` });
    startGame(room, { seed: 3, now: 1 });
    const frame = getGameDefinition(gameType)!.redactStateFor(room.gameState as never, 0);
    const html = renderToStaticMarkup(h('div', READ_ONLY_TABLE, tableScreen(gameType, frame, 'player-0')));
    expect(html.length).toBeGreaterThan(200);
    expect(html).toContain('aria-readonly="true"');
  });
});
