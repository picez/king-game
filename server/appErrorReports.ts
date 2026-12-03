// ---------------------------------------------------------------------------
// App crash reports (Stage 52.5). The store app POSTs { message, stack, screen } to
// /api/app/error; it lands in the SAME `server_errors` table as server errors, marked
// by `"where"` = `app:<screen>@<version>`. The fingerprint is computed HERE (never the
// client's): `app:` + hash(top stack frame + message), so it groups across app
// versions/screens and cannot collide with a server fingerprint.
// ---------------------------------------------------------------------------

import { errorFingerprint, maskErrorText } from '../src/net/admin';
import type { ErrorBatchItem } from './admin/store';

export const APP_ERROR_BODY_MAX = 8 * 1024;
const MESSAGE_MAX = 500;
const STACK_MAX = 4096;
const SCREENS = new Set(['menu', 'online', 'local', 'solitaire']);

/** Masks personal data and drops URL query strings / fragments (room codes, tokens). */
function clean(s: string): string {
  return maskErrorText(s.replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g, '$1'));
}

/** First "at …" frame (or second line) of a stack, reduced to function + file basename. */
function topFrame(stack: string): string {
  const lines = stack.split('\n');
  const f = lines.find((l) => /^\s*at\s/.test(l)) ?? lines[1] ?? '';
  return f.trim().replace(/https?:\/\/[^\s)]*\//g, '').replace(/[?#][^\s)]*/g, '');
}

/** Validates + shapes one report; null when there is nothing usable. */
export function sanitizeAppErrorReport(body: Record<string, unknown>, appVersion: string): ErrorBatchItem | null {
  if (typeof body.message !== 'string' || body.message.trim() === '') return null;
  const message = clean(body.message).slice(0, MESSAGE_MAX);
  const rawStack = typeof body.stack === 'string' ? body.stack : '';
  const stack = rawStack ? clean(rawStack).slice(0, STACK_MAX) : null;
  const screen = typeof body.screen === 'string' && SCREENS.has(body.screen) ? body.screen : 'other';
  const ver = appVersion.replace(/[^\w.+-]/g, '').slice(0, 20) || '0';
  return {
    fingerprint: errorFingerprint('app', `${topFrame(rawStack)}|${message}`),
    where: `app:${screen}@${ver}`,
    message,
    stack,
    count: 1,
  };
}

// ── limiters: 30 reports / 10 min / IP, plus 200 / 10 min across all IPs ──
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 30;
const MAX_GLOBAL = 200;
const MAX_TRACKED = 10_000;
const hits = new Map<string, number[]>();
let globalHits: number[] = [];

export function allowAppErrorReport(ip: string, now: number = Date.now()): boolean {
  globalHits = globalHits.filter((t) => t > now - WINDOW_MS);
  if (globalHits.length >= MAX_GLOBAL) return false;
  const recent = (hits.get(ip) ?? []).filter((t) => t > now - WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) { hits.set(ip, recent); return false; }
  recent.push(now);
  hits.delete(ip); // re-insert so Map order stays oldest-activity-first
  hits.set(ip, recent);
  globalHits.push(now);
  // Overflow evicts the oldest entries (never fails closed for real players).
  while (hits.size > MAX_TRACKED) {
    const oldest = hits.keys().next().value;
    if (oldest === undefined) break;
    hits.delete(oldest);
  }
  return true;
}

export function resetAppErrorLimiter(): void { hits.clear(); globalHits = []; }
export const APP_ERROR_LIMITS = { MAX_PER_WINDOW, MAX_GLOBAL, MAX_TRACKED, WINDOW_MS } as const;
