// Hearts table UI — the pure helpers the screen is built on, plus source guards for the
// conventions every table game shares (shell, tray, seat looks, single legality source).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Card } from '../../models/types';
import { passTarget } from '../../games/hearts/rules';
import { PASS_ARROW, fill, heartsSeatPosition, sortHeartsHand } from './HeartsGameScreen';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');
const C = (rank: Card['rank'], suit: Card['suit']): Card => ({ rank, suit, value: 0 } as Card);

describe('seat placement is clockwise and matches the pass directions', () => {
  it('the next seat (forward index) sits on the viewer\'s LEFT, across on top', () => {
    for (let me = 0; me < 4; me++) {
      expect(heartsSeatPosition(me, me)).toBe('bottom');
      expect(heartsSeatPosition((me + 1) % 4, me)).toBe('left');
      expect(heartsSeatPosition((me + 2) % 4, me)).toBe('top');
      expect(heartsSeatPosition((me + 3) % 4, me)).toBe('right');
    }
  });
  it('"pass left / right / across" lands on the seat drawn left / right / top', () => {
    for (let me = 0; me < 4; me++) {
      expect(heartsSeatPosition(passTarget(me, 'left'), me)).toBe('left');
      expect(heartsSeatPosition(passTarget(me, 'right'), me)).toBe('right');
      expect(heartsSeatPosition(passTarget(me, 'across'), me)).toBe('top');
    }
    expect(PASS_ARROW).toMatchObject({ left: '←', right: '→', across: '↕' });
  });
});

describe('hand order and text helpers', () => {
  it('sorts ♣ ♦ ♠ ♥, low → high with the ace high', () => {
    const sorted = sortHeartsHand([C('A', 'hearts'), C('2', 'hearts'), C('Q', 'spades'), C('A', 'clubs'), C('10', 'clubs'), C('3', 'diamonds')]);
    expect(sorted.map((c) => `${c.rank}${c.suit[0]}`)).toEqual(['10c', 'Ac', '3d', 'Qs', '2h', 'Ah']);
  });
  it('fills {placeholders} and leaves unknown ones', () => {
    expect(fill('Pass {n}/3 to {name} {x}', { n: 2, name: 'Kai' })).toBe('Pass 2/3 to Kai {x}');
  });
});

describe('the Hearts screens follow the shared table conventions', () => {
  const screen = read('src/ui/hearts/HeartsGameScreen.tsx');
  it('legality comes only from the core, seat names from SeatName', () => {
    expect(screen).toContain('getValidPlayableCards(state, humanSeat)');
    expect(screen).toContain('<SeatName seat={seat}>');
  });
  it('the local game reads the bot level preference and the shared 2 s review', () => {
    const local = read('src/ui/hearts/HeartsLocalGame.tsx');
    expect(local).toContain('loadBotLevel');
    expect(local).toContain('heartsBotActionAt(state, botLevel)');
    expect(screen).toContain('TRICK_REVIEW_MS');
  });
  it('the finish screen is the shared MatchResult, with rematch online', () => {
    const fin = read('src/ui/hearts/HeartsFinished.tsx');
    expect(fin).toContain('<MatchResult');
    expect(fin).toContain('RematchControls');
  });
});
