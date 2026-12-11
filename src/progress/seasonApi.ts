// Client call for the monthly season table (Stage 55). Never throws.

import type { Loadable } from '../net/statsApi';
import { parseSeasonBoard, type SeasonBoard } from './seasons';

export async function fetchSeasonBoard(base: string): Promise<Loadable<SeasonBoard>> {
  let status = 0;
  let data: unknown = null;
  try {
    const res = await fetch(`${base}/api/seasons/current`, { credentials: 'include' });
    status = res.status;
    try { data = await res.json(); } catch { /* empty body */ }
  } catch { return { state: 'error' }; }
  const board = status === 200 ? parseSeasonBoard(data) : null;
  if (board) return { state: 'ok', data: board };
  return status === 503 || status === 404 ? { state: 'unavailable' } : { state: 'error' };
}
