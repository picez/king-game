// ---------------------------------------------------------------------------
// Stage 52.7 — game push notifications for the store app ("your turn", friend invite).
//
// OFF unless env FCM_SERVICE_ACCOUNT holds a Firebase service-account JSON (and the DB
// is on, since tokens live in Postgres). Off = every call is a cheap no-op; one line is
// logged at startup either way. The decisions (who gets a push, when) are pure helpers
// so they are unit-tested without sockets.
// ---------------------------------------------------------------------------

import { createFcmClient, isUsablePrivateKey, parseServiceAccount, type FcmClient, type PushMessage } from './fcm';

/** At most one "your turn" push per player per this window. */
export const TURN_PUSH_COOLDOWN_MS = 60 * 1000;
/** At most one invite push per sender → friend pair per this window. */
export const INVITE_PUSH_COOLDOWN_MS = 30 * 1000;

type PushLang = 'uk' | 'en' | 'de' | 'ar';

/** Every push text lives here (the server can't use the client dictionaries). */
export const PUSH_TEXT: Record<PushLang, { title: string; turn: string; invite: string }> = {
  uk: { title: 'Card Majlis', turn: 'Ваш хід у кімнаті {code}', invite: '{name} запрошує вас у кімнату {code}' },
  en: { title: 'Card Majlis', turn: 'Your turn in room {code}', invite: '{name} invites you to room {code}' },
  de: { title: 'Card Majlis', turn: 'Du bist dran in Raum {code}', invite: '{name} lädt dich in Raum {code} ein' },
  ar: { title: 'Card Majlis', turn: 'دورك في الغرفة {code}', invite: '{name} يدعوك إلى الغرفة {code}' },
};

/** The player's saved language, else Ukrainian. */
export function pushLang(saved: string | null | undefined): PushLang {
  return saved === 'en' || saved === 'de' || saved === 'ar' || saved === 'uk' ? saved : 'uk';
}

function cleanName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const n = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 32);
  return n || 'Card Majlis';
}

export function turnMessage(lang: PushLang, roomCode: string): PushMessage {
  const t = PUSH_TEXT[lang];
  return { title: t.title, body: t.turn.replace('{code}', roomCode), data: { kind: 'turn', room: roomCode }, tag: `room-${roomCode}` };
}

export function inviteMessage(lang: PushLang, fromName: string, roomCode: string): PushMessage {
  const t = PUSH_TEXT[lang];
  return {
    title: t.title,
    body: t.invite.replace('{name}', cleanName(fromName)).replace('{code}', roomCode),
    data: { kind: 'invite', room: roomCode },
    tag: `invite-${roomCode}`,
  };
}

/**
 * "Your turn" push decision for the player now on the clock. Only an identified human
 * whose app is not looking at the table: no open socket in this room, or the app said it
 * went to the background. At most once per TURN_PUSH_COOLDOWN_MS per player.
 */
export function shouldPushTurn(i: {
  isHuman: boolean;
  userId: string | null | undefined;
  socketOpen: boolean;
  background: boolean;
  lastSentAt: number | undefined;
  now: number;
}): boolean {
  if (!i.isHuman || !i.userId) return false;
  if (i.socketOpen && !i.background) return false;
  return i.lastSentAt === undefined || i.now - i.lastSentAt >= TURN_PUSH_COOLDOWN_MS;
}

/** Invite push decision: the friend has no live socket, or every one is in the background. */
export function shouldPushInvite(socketBackground: readonly boolean[]): boolean {
  return socketBackground.length === 0 || socketBackground.every(Boolean);
}

export interface PushDeps {
  client: FcmClient | null;
  listTokens(userId: string): Promise<string[]>;
  deleteDeadToken(token: string): Promise<void>;
  userLang(userId: string): Promise<string | null>;
  now(): number;
}

export interface PushNotifier {
  enabled(): boolean;
  /** Turn push if `shouldPushTurn` allows it (cooldown tracked here). Resolves to pushes sent. */
  notifyTurn(i: { userId: string | null | undefined; isHuman: boolean; socketOpen: boolean; background: boolean; roomCode: string }): Promise<number>;
  notifyInvite(userId: string, fromName: string, roomCode: string, fromUserId: string): Promise<number>;
  /** Whether the user has at least one stored token (an offline friend can still be invited). */
  hasTokens(userId: string): Promise<boolean>;
}

export function createPushNotifier(deps: PushDeps): PushNotifier {
  const lastTurnAt = new Map<string, number>();
  const lastInviteAt = new Map<string, number>(); // `${from}>${to}`
  const prune = (m: Map<string, number>, now: number, window: number) => {
    if (m.size > 5000) for (const [k, at] of m) if (now - at >= window) m.delete(k);
  };

  async function deliver(userId: string, build: (lang: PushLang) => PushMessage): Promise<number> {
    const client = deps.client;
    if (!client) return 0;
    try {
      const tokens = await deps.listTokens(userId);
      if (tokens.length === 0) return 0;
      const msg = build(pushLang(await deps.userLang(userId).catch(() => null)));
      let sent = 0;
      for (const token of tokens) {
        const r = await client.send(token, msg);
        if (r === 'ok') sent++;
        else if (r === 'invalid') await deps.deleteDeadToken(token).catch(() => {});
      }
      return sent;
    } catch {
      return 0; // best-effort: a push failure never touches gameplay
    }
  }

  return {
    enabled: () => deps.client !== null,
    async notifyTurn(i) {
      if (!deps.client || !i.userId) return 0;
      const now = deps.now();
      if (!shouldPushTurn({ ...i, lastSentAt: lastTurnAt.get(i.userId), now })) return 0;
      lastTurnAt.set(i.userId, now);
      prune(lastTurnAt, now, TURN_PUSH_COOLDOWN_MS);
      return deliver(i.userId, (lang) => turnMessage(lang, i.roomCode));
    },
    async notifyInvite(userId, fromName, roomCode, fromUserId) {
      if (!deps.client) return 0;
      const now = deps.now();
      const key = `${fromUserId}>${userId}`;
      const last = lastInviteAt.get(key);
      if (last !== undefined && now - last < INVITE_PUSH_COOLDOWN_MS) return 0;
      lastInviteAt.set(key, now);
      prune(lastInviteAt, now, INVITE_PUSH_COOLDOWN_MS);
      return deliver(userId, (lang) => inviteMessage(lang, fromName, roomCode));
    },
    async hasTokens(userId) {
      if (!deps.client) return false;
      try { return (await deps.listTokens(userId)).length > 0; } catch { return false; }
    },
  };
}

let singleton: PushNotifier | null = null;

/**
 * The process-wide notifier, built once from env. Logs ONE line: enabled (with the
 * project id) or disabled (why). `dbEnabled` false also disables it (no token store).
 */
export function initPush(dbEnabled: boolean, env: NodeJS.ProcessEnv = process.env): PushNotifier {
  if (singleton) return singleton;
  const raw = env.FCM_SERVICE_ACCOUNT;
  const sa = parseServiceAccount(raw);
  let client: FcmClient | null = null;
  if (!raw) console.log('[King] push notifications: disabled (FCM_SERVICE_ACCOUNT not set)');
  else if (!sa) console.log('[King] push notifications: disabled (FCM_SERVICE_ACCOUNT is not a valid service-account JSON)');
  else if (!isUsablePrivateKey(sa.privateKey)) console.log('[King] push notifications: disabled (invalid key)');
  else if (!dbEnabled) console.log('[King] push notifications: disabled (no database for push tokens)');
  else {
    client = createFcmClient(sa);
    console.log(`[King] push notifications: enabled (FCM project ${sa.projectId})`);
  }
  const repo = () => import('../db/pushTokens');
  singleton = createPushNotifier({
    client,
    listTokens: async (u) => (await repo()).listPushTokens(u),
    deleteDeadToken: async (t) => (await repo()).deleteDeadPushToken(t),
    userLang: async (u) => (await repo()).userLang(u),
    now: Date.now,
  });
  return singleton;
}

/** The notifier, or a disabled one before initPush ran (tests, tools). */
export function pushNotifier(): PushNotifier {
  return singleton ?? DISABLED;
}

const DISABLED: PushNotifier = {
  enabled: () => false,
  notifyTurn: async () => 0,
  notifyInvite: async () => 0,
  hasTokens: async () => false,
};

/** Test-only. */
export function resetPushForTests(): void { singleton = null; }
