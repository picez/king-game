// ---------------------------------------------------------------------------
// App crash reports (Stage 52.5). In the store app, uncaught errors, unhandled promise
// rejections and React render errors are POSTed to our own server (/api/app/error →
// admin panel). No third-party service. Per session: duplicates (message + first frame)
// are dropped and at most MAX_PER_SESSION reports go out. Only { message, stack, screen,
// appVersion } is sent: URL query strings are stripped; no chat text or player names are
// ever read. On the website nothing is installed.
// ---------------------------------------------------------------------------

import { APP_VERSION, SERVER_HTTP, isNativeApp } from './native';

export const MAX_PER_SESSION = 5;
const MESSAGE_MAX = 500;
const STACK_MAX = 4096;

export interface CrashPayload { message: string; stack: string; screen: string; appVersion: string }

let screen = 'menu';
/** Which part of the app is on screen: menu | online | local | solitaire. */
export function setCrashScreen(s: string): void { screen = s; }

function stripQueries(s: string): string {
  return s.replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/g, '$1').replace(/([\w/.-]+\.(?:js|ts|tsx|mjs))[?#][^\s:)]*/g, '$1');
}

function firstFrame(stack: string): string {
  return stack.split('\n').find((l) => /^\s*at\s|@/.test(l))?.trim() ?? '';
}

/** A short text for a non-Error rejection: type + up to 5 key names only, never values (privacy). */
function describeReason(reason: unknown): string {
  let keys = '';
  try {
    if (reason !== null && typeof reason === 'object') {
      keys = Object.keys(reason).slice(0, 5).map((k) => k.slice(0, 30)).join(',');
    }
  } catch { /* exotic proxies */ }
  return `Non-error rejection (${reason === null ? 'null' : typeof reason}) ${keys}`.trim();
}

export interface CrashReporterDeps {
  send: (p: CrashPayload) => void;
  screen: () => string;
  version: string;
}

export function createCrashReporter(deps: CrashReporterDeps) {
  const seen = new Set<string>();
  let sent = 0;
  return {
    report(reason: unknown): void {
      try {
        if (sent >= MAX_PER_SESSION) return;
        const err = reason instanceof Error ? reason : null;
        const message = stripQueries(err ? err.message : typeof reason === 'string' ? reason : describeReason(reason)).slice(0, MESSAGE_MAX);
        const stack = stripQueries(err?.stack ?? '').slice(0, STACK_MAX);
        const key = `${message}|${firstFrame(stack)}`;
        if (seen.has(key)) return;
        seen.add(key);
        sent += 1;
        deps.send({ message, stack, screen: deps.screen(), appVersion: deps.version });
      } catch { /* reporting must never break the app */ }
    },
  };
}

function post(p: CrashPayload): void {
  void fetch(`${SERVER_HTTP}/api/app/error`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(p),
    keepalive: true,
  }).catch(() => { /* offline: the report is simply lost */ });
}

let reporter: ReturnType<typeof createCrashReporter> | null = null;

/** Reports one error (e.g. from the React boundary). No-op until installed. */
export function reportCrash(reason: unknown): void { reporter?.report(reason); }

/** App mode only; idempotent. */
export function installCrashReports(): void {
  if (!isNativeApp() || reporter) return;
  reporter = createCrashReporter({ send: post, screen: () => screen, version: APP_VERSION });
  window.addEventListener('error', (e) => reporter?.report(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reporter?.report(e.reason));
}

export function resetCrashReportsForTests(): void { reporter = null; screen = 'menu'; }
