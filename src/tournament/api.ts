// ---------------------------------------------------------------------------
// Tournaments (Stage 59) — wire shapes, defensive parsers and client calls.
// ---------------------------------------------------------------------------

import { isTournamentGame, type TournamentGame } from './bracket';

export const TOURNAMENT_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
export const normalizeTournamentCode = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const c = v.trim().toUpperCase();
  return TOURNAMENT_CODE_RE.test(c) ? c : null;
};

export type TournamentStatus = 'open' | 'running' | 'finished' | 'cancelled';
export type Visibility = 'public' | 'club';

export interface TPerson { name: string | null; avatar: string | null; self: boolean; bot: boolean; absent: boolean }
export interface TTableView { seats: TPerson[]; status: 'waiting' | 'playing' | 'done'; winner: number | null; byLot: boolean; mine: boolean }
export interface TRoundView { tables: TTableView[] }
export interface TournamentView {
  code: string; game: TournamentGame; size: number; visibility: Visibility; status: TournamentStatus;
  owner: boolean; joined: boolean; players: TPerson[]; rounds: TRoundView[]; totalRounds: number;
  champion: TPerson | null; championXp: number;
  /** The caller's live table, when they still have one to play. */
  myTable: { round: number; status: 'waiting' | 'playing'; deadlineInMs: number } | null;
}
export interface TournamentListItem { code: string; game: TournamentGame; size: number; players: number; status: TournamentStatus; visibility: Visibility; joined: boolean; owner: boolean }

const str = (v: unknown, max = 64): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null);
const nat = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const STATUSES = new Set(['open', 'running', 'finished', 'cancelled']);
const status = (v: unknown): TournamentStatus => (STATUSES.has(v as string) ? v as TournamentStatus : 'open');
const vis = (v: unknown): Visibility => (v === 'club' ? 'club' : 'public');

function person(v: unknown): TPerson {
  const o = (v ?? {}) as Record<string, unknown>;
  return { name: str(o.name), avatar: str(o.avatar, 16), self: o.self === true, bot: o.bot === true, absent: o.absent === true };
}

export function parseTournament(raw: unknown): TournamentView | null {
  const o = (raw as { tournament?: unknown } | null)?.tournament as Record<string, unknown> | undefined;
  if (!o || typeof o !== 'object' || !isTournamentGame(o.game)) return null;
  const code = str(o.code, 8);
  if (!code) return null;
  const rounds = (Array.isArray(o.rounds) ? o.rounds : []).slice(0, 8).map((r): TRoundView => ({
    tables: (Array.isArray((r as { tables?: unknown })?.tables) ? (r as { tables: unknown[] }).tables : []).slice(0, 16).map((t): TTableView => {
      const x = (t ?? {}) as Record<string, unknown>;
      const seats = (Array.isArray(x.seats) ? x.seats : []).slice(0, 6).map(person);
      const w = typeof x.winner === 'number' && x.winner >= 0 && x.winner < seats.length ? x.winner : null;
      const st = x.status === 'playing' || x.status === 'done' ? x.status : 'waiting';
      return { seats, status: st, winner: w, byLot: x.byLot === true, mine: x.mine === true };
    }),
  }));
  const mt = o.myTable as Record<string, unknown> | null | undefined;
  return {
    code, game: o.game, size: nat(o.size), visibility: vis(o.visibility), status: status(o.status),
    owner: o.owner === true, joined: o.joined === true,
    players: (Array.isArray(o.players) ? o.players : []).slice(0, 16).map(person),
    rounds, totalRounds: nat(o.totalRounds), champion: o.champion ? person(o.champion) : null, championXp: nat(o.championXp),
    myTable: mt && typeof mt === 'object' ? { round: nat(mt.round), status: mt.status === 'playing' ? 'playing' : 'waiting', deadlineInMs: nat(mt.deadlineInMs) } : null,
  };
}

export function parseTournamentList(raw: unknown): TournamentListItem[] {
  const list = (raw as { tournaments?: unknown } | null)?.tournaments;
  return (Array.isArray(list) ? list : []).slice(0, 50).flatMap((r): TournamentListItem[] => {
    const o = (r ?? {}) as Record<string, unknown>;
    const code = str(o.code, 8);
    if (!code || !isTournamentGame(o.game)) return [];
    return [{ code, game: o.game, size: nat(o.size), players: nat(o.players), status: status(o.status), visibility: vis(o.visibility), joined: o.joined === true, owner: o.owner === true }];
  });
}

// ── client calls (never throw) ──────────────────────────────────────────────

export type TournamentError = 'bad_request' | 'not_found' | 'full' | 'not_open' | 'not_owner' | 'club_only' | 'no_club' | 'too_many' | 'unavailable' | 'guest' | 'error';
export type TCall<T> = { ok: true; data: T } | { ok: false; error: TournamentError };
const KNOWN = new Set<TournamentError>(['bad_request', 'not_found', 'full', 'not_open', 'not_owner', 'club_only', 'no_club', 'too_many']);

async function call<T>(base: string, path: string, body: unknown, parse: (d: unknown) => T): Promise<TCall<T>> {
  try {
    const res = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'include',
      headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data: unknown = null;
    try { data = await res.json(); } catch { /* empty */ }
    if (res.ok) return { ok: true, data: parse(data) };
    const e = (data as { error?: unknown } | null)?.error;
    if (typeof e === 'string' && KNOWN.has(e as TournamentError)) return { ok: false, error: e as TournamentError };
    return { ok: false, error: res.status === 403 ? 'guest' : res.status === 503 || res.status === 404 ? 'unavailable' : 'error' };
  } catch { return { ok: false, error: 'error' }; }
}

export const fetchTournaments = (base: string) => call(base, '/api/tournaments', undefined, parseTournamentList);
export const fetchTournament = (base: string, code: string) => call(base, `/api/tournaments/view?code=${encodeURIComponent(code)}`, undefined, parseTournament);
export const createTournament = (base: string, game: TournamentGame, size: number, visibility: Visibility) => call(base, '/api/tournaments/create', { game, size, visibility }, parseTournament);
export const joinTournament = (base: string, code: string) => call(base, '/api/tournaments/join', { code }, parseTournament);
export const leaveTournament = (base: string, code: string) => call(base, '/api/tournaments/leave', { code }, parseTournament);
export const startTournament = (base: string, code: string) => call(base, '/api/tournaments/start', { code }, parseTournament);
