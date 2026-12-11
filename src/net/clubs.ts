// ---------------------------------------------------------------------------
// Clubs («Меджліси», Stage 58) — the shared rules, wire shapes and client calls.
// A club is a named group of signed-in accounts that joins by an invite code;
// one club per account. Rewards stay cosmetic: a club only gathers people and
// adds up its members' season XP.
// ---------------------------------------------------------------------------

export const CLUB_MAX_MEMBERS = 30;
export const CLUB_EMBLEMS = ['🏛️', '🕌', '🐪', '🦅', '🦁', '🐺', '🌙', '⭐', '🔥', '🌹', '♠️', '♥️', '♦️', '♣️', '👑', '🎴'] as const;
export const CLUB_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;

/** Trimmed, single-spaced, 3–24 visible characters, no control characters; null when unusable. */
export function sanitizeClubName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
  const len = [...s].length;
  return len >= 3 && len <= 24 ? s : null;
}

export const isClubEmblem = (v: unknown): v is string => typeof v === 'string' && (CLUB_EMBLEMS as readonly string[]).includes(v);
export const normalizeClubCode = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const c = v.trim().toUpperCase();
  return CLUB_CODE_RE.test(c) ? c : null;
};

// ── wire ────────────────────────────────────────────────────────────────────

export interface ClubMember { userId: string; displayName: string | null; avatar: string | null; owner: boolean; online: boolean; points: number; self: boolean }
export interface MyClub { name: string; emblem: string; code: string; owner: boolean; members: ClubMember[]; points: number; rank: number | null }
export interface ClubBoardRow { name: string; emblem: string; members: number; points: number; mine: boolean }

const str = (v: unknown, max = 64): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export function parseMyClub(raw: unknown): MyClub | null {
  const o = (raw as { club?: unknown } | null)?.club as Record<string, unknown> | null | undefined;
  if (!o || typeof o !== 'object') return null;
  const name = str(o.name, 40), emblem = str(o.emblem, 16), code = str(o.code, 8);
  if (!name || !emblem || !code) return null;
  const members = (Array.isArray(o.members) ? o.members : []).slice(0, CLUB_MAX_MEMBERS).flatMap((m): ClubMember[] => {
    if (!m || typeof m !== 'object') return [];
    const r = m as Record<string, unknown>;
    const userId = str(r.userId, 64);
    if (!userId) return [];
    return [{ userId, displayName: str(r.displayName), avatar: str(r.avatar, 16), owner: r.owner === true, online: r.online === true, points: num(r.points), self: r.self === true }];
  });
  return { name, emblem, code, owner: o.owner === true, members, points: num(o.points), rank: num(o.rank) || null };
}

export function parseClubBoard(raw: unknown): ClubBoardRow[] {
  const list = (raw as { board?: unknown } | null)?.board;
  return (Array.isArray(list) ? list : []).slice(0, 50).flatMap((r): ClubBoardRow[] => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>;
    const name = str(o.name, 40), emblem = str(o.emblem, 16);
    return name && emblem ? [{ name, emblem, members: num(o.members), points: num(o.points), mine: o.mine === true }] : [];
  });
}

// ── client calls (never throw) ──────────────────────────────────────────────

export type ClubError = 'name_taken' | 'bad_name' | 'bad_code' | 'not_found' | 'full' | 'already_in_club' | 'not_owner' | 'unavailable' | 'guest' | 'error';
export type ClubCall<T> = { ok: true; data: T } | { ok: false; error: ClubError };

async function call(base: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
  try {
    const res = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'include',
      headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data: unknown = null;
    try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, data };
  } catch { return { status: 0, data: null }; }
}

const KNOWN = new Set<ClubError>(['name_taken', 'bad_name', 'bad_code', 'not_found', 'full', 'already_in_club', 'not_owner']);
function fail(status: number, data: unknown): { ok: false; error: ClubError } {
  const e = (data as { error?: unknown } | null)?.error;
  if (typeof e === 'string' && KNOWN.has(e as ClubError)) return { ok: false, error: e as ClubError };
  if (status === 403) return { ok: false, error: 'guest' };
  if (status === 503 || status === 404) return { ok: false, error: 'unavailable' };
  return { ok: false, error: 'error' };
}

/** My club (null = not in one). */
export async function fetchMyClub(base: string): Promise<ClubCall<MyClub | null>> {
  const { status, data } = await call(base, '/api/clubs/me');
  return status === 200 ? { ok: true, data: parseMyClub(data) } : fail(status, data);
}
export async function fetchClubBoard(base: string): Promise<ClubCall<ClubBoardRow[]>> {
  const { status, data } = await call(base, '/api/clubs/board');
  return status === 200 ? { ok: true, data: parseClubBoard(data) } : fail(status, data);
}
async function act(base: string, path: string, body: unknown): Promise<ClubCall<MyClub | null>> {
  const { status, data } = await call(base, path, body);
  return status === 200 ? { ok: true, data: parseMyClub(data) } : fail(status, data);
}
export const createClub = (base: string, name: string, emblem: string) => act(base, '/api/clubs/create', { name, emblem });
export const joinClub = (base: string, code: string) => act(base, '/api/clubs/join', { code });
export const leaveClub = (base: string) => act(base, '/api/clubs/leave', {});
export const removeClubMember = (base: string, userId: string) => act(base, '/api/clubs/remove', { userId });
