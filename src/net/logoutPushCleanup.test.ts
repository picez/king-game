// Stage 52 final review: a failing push-token cleanup must never turn a logout into a 500.
import { describe, it, expect, vi } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';

const revokeSession = vi.fn(async () => {});
const deletePushTokensForSession = vi.fn(async () => { throw new Error('db down'); });
vi.mock('../../server/db/client', async (orig) => ({ ...(await orig<object>()), isDbEnabled: () => true }));
vi.mock('../../server/db/sessions', () => ({ revokeSession }));
vi.mock('../../server/db/pushTokens', () => ({ deletePushTokensForSession }));

describe('POST /api/logout (app)', () => {
  it('still answers 200 when the push-token cleanup throws', async () => {
    process.env.SESSION_SECRET = 'logout-test-pepper';
    const { handleApiRequest } = await import('../../server/api');
    const r = Readable.from([]) as unknown as IncomingMessage;
    Object.assign(r, {
      method: 'POST', url: '/api/logout',
      headers: { 'x-app-version': '1.0.0', origin: 'https://localhost', authorization: 'Bearer abcdefghijklmnopqrstuvwxyz012345' },
      socket: { remoteAddress: '127.0.0.1' },
    });
    let status = 0;
    const res = {
      headersSent: false,
      setHeader() {},
      writeHead(s: number) { status = s; return res; },
      end() {},
    } as unknown as ServerResponse;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handleApiRequest(r, res);
    spy.mockRestore(); warn.mockRestore();
    expect(revokeSession).toHaveBeenCalled();
    expect(deletePushTokensForSession).toHaveBeenCalled();
    expect(status).toBe(200);
  });
});
