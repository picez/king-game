// Stage 48.2 — a rematch in the same room that ends the same way (e.g. the same Durak fool)
// produced the SAME games.game_key and was silently dropped (ON CONFLICT DO NOTHING): no row,
// no rating. Keys are now scoped to the per-match id (minted per match, rematches included).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { matchScoped } from '../../server/db/stats';

describe('match-scoped stats keys (Stage 48.2)', () => {
  it('the same outcome in two matches gives two keys; the same match stays one key', () => {
    const legacy = 'durak-room-fool-winners';
    const a = matchScoped(legacy, 'match-1');
    const b = matchScoped(legacy, 'match-2');
    expect(a).not.toBe(b);
    expect(matchScoped(legacy, 'match-1')).toBe(a); // reconnect / restart → idempotent
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a room without a match id keeps its legacy key', () => {
    expect(matchScoped('k', null)).toBe('k');
    expect(matchScoped('k', undefined)).toBe('k');
  });

  it('every non-poker recorder scopes its key, and the server passes the match id to each', () => {
    for (const f of ['stats', 'durakStats', 'debercStats', 'tarneebStats', 'preferansStats', 'fiftyOneStats', 'heartsStats']) {
      const src = readFileSync(`server/db/${f}.ts`, 'utf8');
      expect(src, f).toMatch(/const key = matchScoped\(gameKey\(/);
      expect(src, f).toMatch(/matchId: string \| null = null,/);
    }
    const index = readFileSync('server/index.ts', 'utf8');
    const calls = index.match(/recordFinished(?:Durak|Deberc|Tarneeb|Preferans|FiftyOne|Hearts)?Game\(room\.code, state as \w+, seatUsers, matchId\)/g) ?? [];
    expect(calls).toHaveLength(7);
    expect(index).toContain('const matchId = meta?.matchId ?? null;');
  });
});
