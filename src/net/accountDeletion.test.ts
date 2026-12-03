// Stage 50 — self-service account deletion + privacy policy (Google Play / App Store requirements).
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { blockingRoomFor, isConfirmed, DELETE_CONFIRM_WORD } from '../../server/accountDeletion';
import type { AdminLiveRoom } from './admin';

const room = (code: string, userIds: (string | null)[], started = true): AdminLiveRoom => ({
  code, gameType: 'king', started, hostName: null, spectators: 0, capacity: 4,
  createdAt: null, updatedAt: null, hasPassword: false,
  players: userIds.map((userId, i) => ({ name: `p${i}`, type: userId ? 'human' : 'ai', connected: true, userId })),
} as AdminLiveRoom);

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8');

describe('account deletion (Stage 50)', () => {
  it('needs the explicit confirm word', () => {
    expect(isConfirmed({ confirm: DELETE_CONFIRM_WORD })).toBe(true);
    expect(isConfirmed({ confirm: 'delete' })).toBe(false);
    expect(isConfirmed({})).toBe(false);
    expect(isConfirmed(null)).toBe(false);
  });

  it('is refused while the player is seated in any live room, lobby or game', () => {
    const rooms = [room('AAAA', ['u1', null]), room('BBBB', ['u2'], false)];
    expect(blockingRoomFor(rooms, 'u1')).toBe('AAAA');
    expect(blockingRoomFor(rooms, 'u2')).toBe('BBBB');
    expect(blockingRoomFor(rooms, 'u3')).toBeNull();
  });

  it('every reference to users either cascades or is set null (nothing blocks the DELETE)', () => {
    const dir = join(process.cwd(), 'server/db/migrations');
    const refs = readdirSync(dir).filter((f) => f.endsWith('.sql'))
      .flatMap((f) => readFileSync(join(dir, f), 'utf8').match(/REFERENCES users\(id\)[^,\n]*/gi) ?? []);
    expect(refs.length).toBeGreaterThan(0);
    for (const r of refs) expect(r, r).toMatch(/ON DELETE (CASCADE|SET NULL)/i);
  });

  it('the API routes DELETE /api/me to the handler', () => {
    expect(read('server/api.ts')).toMatch(/path === '\/api\/me' && method === 'DELETE'[\s\S]{0,120}handleDeleteMe/);
  });

  it('the privacy policy exists, is linked from Profile and explains deletion in both languages', () => {
    const html = read('public/privacy.html');
    expect(html).toContain('Видалити акаунт');
    expect(html).toContain('Delete account');
    expect(read('src/ui/menu/ProfilePanel.tsx')).toContain('href="/privacy.html"');
    expect(read('server/httpStatic.ts')).toContain("pathname === '/privacy'");
  });
});
