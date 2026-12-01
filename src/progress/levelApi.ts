// Client calls for the profile level (Stage 45). Never throw.

import { parseMyLevel, type Looks, type MyLevel } from './levels';

export type LevelResult = { state: 'ok'; data: MyLevel } | { state: 'unauthenticated' | 'unavailable' | 'error' };

async function call(base: string, path: string, init: RequestInit = {}): Promise<{ status: number; data: unknown }> {
  try {
    const res = await fetch(`${base}${path}`, { credentials: 'include', headers: { 'content-type': 'application/json' }, ...init });
    let data: unknown = null;
    try { data = await res.json(); } catch { /* empty body */ }
    return { status: res.status, data };
  } catch { return { status: 0, data: null }; }
}

export async function fetchMyLevel(base: string): Promise<LevelResult> {
  const { status, data } = await call(base, '/api/me/level');
  const level = status === 200 ? parseMyLevel(data) : null;
  if (level) return { state: 'ok', data: level };
  return { state: status === 401 ? 'unauthenticated' : status === 404 || status === 503 ? 'unavailable' : 'error' };
}

/** True when the server stored the look. */
export async function saveMyLooks(base: string, looks: Looks): Promise<boolean> {
  return (await call(base, '/api/me/looks', { method: 'PATCH', body: JSON.stringify(looks) })).status === 200;
}
