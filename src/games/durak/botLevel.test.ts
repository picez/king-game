import { describe, it, expect } from 'vitest';
import { makeRng } from '../../core/rng';
import { durakReducer } from './engine';
import { durakBotAction } from './ai';
import { actingDurakSeat, DURAK_HARD_BUDGET, durakBotActionAt, durakSearchSpec } from './botLevel';
import { determinize, easyAction, hardAction } from '../botSearch';
import type { Card } from '../../models/types';
import type { DurakState, DurakVariant } from './types';

/** A game advanced `steps` normal-bot moves (or until `stop` holds). */
function gameAt(n: number, variant: DurakVariant, seed: number, stop: (s: DurakState, i: number) => boolean): DurakState {
  const names = Array.from({ length: n }, (_, i) => `P${i}`);
  let s = durakReducer(null, { type: 'START_DURAK', playerNames: names, variant }, { rng: makeRng(seed) })!;
  for (let i = 0; i < 2000 && s.status !== 'finished' && !stop(s, i); i++) s = durakReducer(s, durakBotAction(s)!)!;
  return s;
}

const key = (c: Card) => c.suit + c.rank;
const keys = (cs: Card[]) => cs.map(key).sort().join();
const hiddenFor = (s: DurakState, seat: number) =>
  [...s.drawPile, ...s.players.filter((_, i) => i !== seat).flatMap((p) => p.hand)];
const fixedClock = () => 0; // the wall-clock cap never fires → fully deterministic search

describe('Durak bot levels (Stage 46.0)', () => {
  it('normal is exactly the old bot', () => {
    for (const seed of [1, 2, 3]) {
      for (const step of [0, 5, 17, 40]) {
        const s = gameAt(3, 'transfer', seed, (_, i) => i >= step);
        expect(durakBotActionAt(s, 'normal')).toEqual(durakBotAction(s));
      }
    }
  });

  it('easy and hard always return a legal move, deterministically', () => {
    for (const [n, variant, seed, step] of [[2, 'simple', 1, 3], [4, 'transfer', 2, 9], [3, 'simple', 3, 30]] as const) {
      const s = gameAt(n, variant, seed, (_, i) => i >= step);
      const seat = actingDurakSeat(s)!;
      const normal = durakBotAction(s)!;
      for (const level of ['easy', 'hard'] as const) {
        const a = durakBotActionAt(s, level)!;
        expect(durakReducer(s, a)).not.toBe(s);
      }
      const e = easyAction(durakSearchSpec, s, seat, normal);
      expect(easyAction(durakSearchSpec, s, seat, normal)).toEqual(e);
      const h = hardAction(durakSearchSpec, s, seat, normal, DURAK_HARD_BUDGET, fixedClock);
      expect(durakReducer(s, h)).not.toBe(s);
      expect(hardAction(durakSearchSpec, s, seat, normal, DURAK_HARD_BUDGET, fixedClock)).toEqual(h);
    }
  });

  it('a sampled world keeps every visible card; only hidden ones are reshuffled', () => {
    // Mid-game with the stock still holding the face-up trump at its bottom.
    const s = gameAt(4, 'simple', 11, (x) => x.discardPile.length > 0 && x.table.length > 0 && x.drawPile.length > 2);
    expect(s.drawPile.length).toBeGreaterThan(2);
    const seat = actingDurakSeat(s)!;
    for (const r of [1, 2, 3, 4, 5]) {
      const w = determinize(s, durakSearchSpec.redact(s, seat), makeRng(r));
      expect(w.players[seat].hand).toEqual(s.players[seat].hand);
      expect(w.table).toEqual(s.table);
      expect(w.discardPile).toEqual(s.discardPile);
      expect(w.trumpCard).toEqual(s.trumpCard);
      expect(w.drawPile[w.drawPile.length - 1]).toEqual(s.trumpCard); // visible trump stays put
      expect(w.drawPile.length).toBe(s.drawPile.length);
      expect(w.players.map((p) => p.hand.length)).toEqual(s.players.map((p) => p.hand.length));
      expect(keys(hiddenFor(w, seat))).toBe(keys(hiddenFor(s, seat)));
      // Still a valid 36-card deal: every card exactly once.
      const all = [...w.drawPile, ...w.discardPile, ...w.players.flatMap((p) => p.hand), ...w.table.flatMap((p) => p.defense ? [p.attack, p.defense] : [p.attack])];
      expect(new Set(all.map(key)).size).toBe(36);
    }
  });

  it('the drawn trump card stays with whoever drew it (and the 6p dealt trump too)', () => {
    for (const [n, seed] of [[3, 4], [6, 8]] as const) {
      const s = gameAt(n, 'simple', seed, (x) => x.drawPile.length === 0
        && x.players.some((p) => p.hand.some((c) => key(c) === key(x.trumpCard))));
      const holder = s.players.findIndex((p) => p.hand.some((c) => key(c) === key(s.trumpCard)));
      expect(holder).toBeGreaterThanOrEqual(0);
      const seat = (holder + 1) % n;
      const w = determinize(s, durakSearchSpec.redact(s, seat), makeRng(9));
      expect(w.players[holder].hand.some((c) => key(c) === key(s.trumpCard))).toBe(true);
      expect(keys(hiddenFor(w, seat))).toBe(keys(hiddenFor(s, seat)));
    }
  });
});
