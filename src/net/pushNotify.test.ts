// Stage 52.7 — push decisions, disabled mode, dead-token cleanup, language table.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import {
  createPushNotifier, shouldPushTurn, shouldPushInvite, pushLang, turnMessage, inviteMessage,
  initPush, resetPushForTests, PUSH_TEXT, TURN_PUSH_COOLDOWN_MS, INVITE_PUSH_COOLDOWN_MS,
} from '../../server/push/notify';
import type { FcmClient } from '../../server/push/fcm';

const base = { isHuman: true, userId: 'u1', socketOpen: true, background: false, lastSentAt: undefined, now: 1_000_000 };

describe('turn push decision', () => {
  it('connected and in the foreground → no push', () => {
    expect(shouldPushTurn(base)).toBe(false);
  });
  it('app in the background → push', () => {
    expect(shouldPushTurn({ ...base, background: true })).toBe(true);
  });
  it('no open socket in the room → push', () => {
    expect(shouldPushTurn({ ...base, socketOpen: false })).toBe(true);
  });
  it('bots and anonymous seats never', () => {
    expect(shouldPushTurn({ ...base, socketOpen: false, isHuman: false })).toBe(false);
    expect(shouldPushTurn({ ...base, socketOpen: false, userId: null })).toBe(false);
  });
  it('60 s per-player cooldown', () => {
    const b = { ...base, socketOpen: false };
    expect(shouldPushTurn({ ...b, lastSentAt: b.now - TURN_PUSH_COOLDOWN_MS + 1 })).toBe(false);
    expect(shouldPushTurn({ ...b, lastSentAt: b.now - TURN_PUSH_COOLDOWN_MS })).toBe(true);
  });
});

describe('invite push decision', () => {
  it('no socket or every socket in the background → push; any foreground socket → none', () => {
    expect(shouldPushInvite([])).toBe(true);
    expect(shouldPushInvite([true, true])).toBe(true);
    expect(shouldPushInvite([true, false])).toBe(false);
  });
});

describe('texts', () => {
  it('saved language else Ukrainian', () => {
    expect(pushLang('de')).toBe('de');
    expect(pushLang(null)).toBe('uk');
    expect(pushLang('fr')).toBe('uk');
  });
  it('every language has every string with its placeholders', () => {
    for (const t of Object.values(PUSH_TEXT)) {
      expect(t.turn).toContain('{code}');
      expect(t.invite).toContain('{code}');
      expect(t.invite).toContain('{name}');
    }
  });
  it('messages carry the room in data; names are cleaned and capped', () => {
    expect(turnMessage('en', 'AB12')).toEqual({ title: 'Card Majlis', body: 'Your turn in room AB12', data: { kind: 'turn', room: 'AB12' }, tag: 'room-AB12' });
    const m = inviteMessage('uk', `Ann\u0007${'x'.repeat(60)}`, 'AB12');
    expect(m.data).toEqual({ kind: 'invite', room: 'AB12' });
    expect(m.body).not.toContain('\u0007');
    expect(m.body.startsWith(`Ann${'x'.repeat(29)} `)).toBe(true);
  });
});

function setup(results: Record<string, 'ok' | 'invalid' | 'error'> = {}) {
  let now = 5_000_000;
  const sent: Array<{ token: string; body: string }> = [];
  const client: FcmClient = { send: vi.fn(async (token, msg) => { sent.push({ token, body: msg.body }); return results[token] ?? 'ok'; }) };
  const deleted: string[] = [];
  const tokens: Record<string, string[]> = { u1: ['t1', 't2'], u2: [] };
  const n = createPushNotifier({
    client,
    listTokens: async (u) => tokens[u] ?? [],
    deleteDeadToken: async (t) => { deleted.push(t); },
    userLang: async (u) => (u === 'u1' ? 'en' : null),
    now: () => now,
  });
  return { n, sent, deleted, advance: (ms: number) => { now += ms; } };
}

describe('notifier', () => {
  const turn = { userId: 'u1', isHuman: true, socketOpen: false, background: false, roomCode: 'ROOM' };

  it('sends to every device in the saved language and keeps the cooldown', async () => {
    const { n, sent, advance } = setup();
    expect(await n.notifyTurn(turn)).toBe(2);
    expect(sent.map((s) => s.body)).toEqual(['Your turn in room ROOM', 'Your turn in room ROOM']);
    expect(await n.notifyTurn(turn)).toBe(0); // cooldown
    advance(TURN_PUSH_COOLDOWN_MS);
    expect(await n.notifyTurn(turn)).toBe(2);
  });

  it('a foreground player gets nothing (and no cooldown is spent)', async () => {
    const { n, sent } = setup();
    expect(await n.notifyTurn({ ...turn, socketOpen: true })).toBe(0);
    expect(await n.notifyTurn(turn)).toBe(2);
    expect(sent).toHaveLength(2);
  });

  it('deletes a token FCM reports as dead, keeps one that merely failed', async () => {
    const { n, deleted } = setup({ t1: 'invalid', t2: 'error' });
    expect(await n.notifyInvite('u1', 'Ann', 'ROOM', 'sender')).toBe(0);
    expect(deleted).toEqual(['t1']);
  });

  it('invite text falls back to Ukrainian; hasTokens reflects the store', async () => {
    const { n } = setup();
    expect(await n.hasTokens('u1')).toBe(true);
    expect(await n.hasTokens('u2')).toBe(false);
    expect(await n.notifyInvite('u2', 'Ann', 'ROOM', 'sender')).toBe(0);
  });

  it('invite pushes: 30 s cooldown per sender → friend pair', async () => {
    const { n, advance } = setup();
    expect(await n.notifyInvite('u1', 'Ann', 'ROOM', 's1')).toBe(2);
    expect(await n.notifyInvite('u1', 'Ann', 'ROOM', 's1')).toBe(0);
    expect(await n.notifyInvite('u1', 'Bob', 'ROOM', 's2')).toBe(2); // another sender is its own pair
    advance(INVITE_PUSH_COOLDOWN_MS);
    expect(await n.notifyInvite('u1', 'Ann', 'ROOM', 's1')).toBe(2);
  });

  it('disabled mode is a no-op', async () => {
    const listTokens = vi.fn(async () => ['t']);
    const n = createPushNotifier({ client: null, listTokens, deleteDeadToken: async () => {}, userLang: async () => null, now: () => 0 });
    expect(n.enabled()).toBe(false);
    expect(await n.notifyTurn(turn)).toBe(0);
    expect(await n.notifyInvite('u1', 'A', 'R', 's')).toBe(0);
    expect(await n.hasTokens('u1')).toBe(false);
    expect(listTokens).not.toHaveBeenCalled();
  });
});

describe('initPush', () => {
  afterEach(() => { resetPushForTests(); vi.restoreAllMocks(); });
  it('without FCM_SERVICE_ACCOUNT: disabled, exactly one log line', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const n = initPush(true, {});
    expect(n.enabled()).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain('disabled (FCM_SERVICE_ACCOUNT not set)');
  });
  it('a broken value or no database also stays disabled', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(initPush(true, { FCM_SERVICE_ACCOUNT: '{bad' }).enabled()).toBe(false);
    resetPushForTests();
    const badKey = JSON.stringify({ project_id: 'p', client_email: 'e@x', private_key: 'k' });
    expect(initPush(true, { FCM_SERVICE_ACCOUNT: badKey }).enabled()).toBe(false);
    expect(String(log.mock.calls[1][0])).toContain('disabled (invalid key)');
    resetPushForTests();
    const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const sa = JSON.stringify({ project_id: 'p', client_email: 'e@x', private_key: pem });
    expect(initPush(false, { FCM_SERVICE_ACCOUNT: sa }).enabled()).toBe(false);
    resetPushForTests();
    expect(initPush(true, { FCM_SERVICE_ACCOUNT: sa }).enabled()).toBe(true);
    expect(log).toHaveBeenCalledTimes(4);
  });
});
