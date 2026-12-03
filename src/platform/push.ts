// ---------------------------------------------------------------------------
// Push notifications in the store app (Stage 52.7). App only; a no-op on the website.
//
// Available only when the app was built with Firebase config (scripts/build-app.mjs sets
// VITE_PUSH=1 when mobile/android/app/google-services.json exists): without it the
// native register() call would crash the app, so it is never made.
//
//  • permission is asked the first time the player enters an online room (never at launch);
//  • the device token is sent to POST /api/app/push-token (bearer session);
//  • Profile «Сповіщення»: off → DELETE the token + remember "off"; on → register again;
//  • when the sign-in changes (login, logout → guest, guest → Google) the device registers
//    again, so the token is re-owned by the new identity under the new bearer;
//  • a DELETE that failed is retried (app start / next online room) while the token is kept;
//  • a tap with data.room goes through the invite pipeline (Join sheet prefill), unless the
//    saved online session is already that room (the app resumes it / offers Resume).
// ---------------------------------------------------------------------------
import { loadSession } from '../net/session';
import { openInviteCode } from './inviteLinks';
import { isNativeApp, nativePlugin, onAppTokenChange, SERVER_HTTP } from './native';

type PermissionState = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';
interface ListenerHandle { remove(): Promise<void> | void }
export interface PushApi {
  checkPermissions(): Promise<{ receive: PermissionState }>;
  requestPermissions(): Promise<{ receive: PermissionState }>;
  register(): Promise<void>;
  addListener(name: 'registration', cb: (t: { value: string }) => void): Promise<ListenerHandle>;
  addListener(name: 'registrationError', cb: (e: unknown) => void): Promise<ListenerHandle>;
  addListener(name: 'pushNotificationActionPerformed', cb: (a: { notification?: { data?: Record<string, unknown> } }) => void): Promise<ListenerHandle>;
}

export type PushPreference = 'on' | 'off';
const PREF_KEY = 'cardMajlis.pushPref';
const TOKEN_KEY = 'cardMajlis.pushToken';
const ENDPOINT = `${SERVER_HTTP}/api/app/push-token`;

function ls(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}
function get(key: string): string | null { try { return ls()?.getItem(key) ?? null; } catch { return null; } }
function put(key: string, v: string | null): void {
  try { if (v === null) ls()?.removeItem(key); else ls()?.setItem(key, v); } catch { /* non-fatal */ }
}

function plugin(): PushApi | null {
  if (!isNativeApp() || import.meta.env.VITE_PUSH !== '1') return null;
  return nativePlugin<PushApi>('PushNotifications');
}

/** True in an app build that can receive pushes (Profile shows the toggle). */
export function pushAvailable(): boolean {
  return plugin() !== null;
}

/** The player's choice; null = never asked yet. */
export function pushPreference(): PushPreference | null {
  const v = get(PREF_KEY);
  return v === 'on' || v === 'off' ? v : null;
}

async function sendToken(method: 'POST' | 'DELETE', token: string): Promise<boolean> {
  try {
    const res = await fetch(ENDPOINT, {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }),
    });
    return res.ok;
  } catch { return false; }
}

/** The tap on a notification: open the room through the invite pipeline. */
export function routePushTap(data: Record<string, unknown> | undefined | null): void {
  const room = typeof data?.room === 'string' ? data.room.trim().toUpperCase() : '';
  if (!room) return;
  // Already that room (the app is on its table, or the menu offers Resume) → just foreground.
  if (loadSession()?.roomCode?.toUpperCase() === room) return;
  openInviteCode(room);
}

let installed = false;
let stopTokenWatch: (() => void) | null = null;

/** Installs the native listeners once at startup (app only). */
export function installPush(): void {
  const p = plugin();
  if (!p || installed) return;
  installed = true;
  const listen = (fn: () => Promise<unknown>) => { try { void fn().catch(() => {}); } catch { /* non-fatal */ } };
  listen(() => p.addListener('registration', (t) => {
    const token = t?.value;
    if (typeof token !== 'string' || !token || pushPreference() === 'off') return;
    void sendToken('POST', token).then((ok) => { if (ok) put(TOKEN_KEY, token); });
  }));
  listen(() => p.addListener('registrationError', () => { /* no Firebase / no Play services: stay silent */ }));
  listen(() => p.addListener('pushNotificationActionPerformed', (a) => routePushTap(a?.notification?.data)));
  // A new sign-in identity: register again so the server re-owns the token under the new bearer.
  stopTokenWatch = onAppTokenChange((bearer) => {
    registeredThisRun = false;
    if (bearer && pushPreference() === 'on') void registerIfGranted(p);
  });
  void retryPendingDelete();
}

let registeredThisRun = false;

/** "Off" with a token still stored = a DELETE that has not reached the server yet. */
async function retryPendingDelete(): Promise<void> {
  const token = get(TOKEN_KEY);
  if (pushPreference() !== 'off' || !token) return;
  if (await sendToken('DELETE', token)) put(TOKEN_KEY, null);
}

async function registerIfGranted(p: PushApi): Promise<void> {
  try {
    if (!(await ensurePermission(p, false))) return;
    registeredThisRun = true;
    await p.register();
  } catch { /* non-fatal */ }
}

async function ensurePermission(p: PushApi, ask: boolean): Promise<boolean> {
  const cur = (await p.checkPermissions()).receive;
  if (cur === 'granted') return true;
  if (!ask || cur === 'denied') return false;
  return (await p.requestPermissions()).receive === 'granted';
}

/**
 * Called when the player enters an online room. The first time, asks for permission
 * (a refusal is remembered as "off", so it never nags); afterwards, while "on", makes
 * sure this run registered the device (the token follows the current sign-in).
 */
export async function onOnlineRoomEntered(): Promise<void> {
  const p = plugin();
  if (!p) return;
  const pref = pushPreference();
  if (pref === 'off') { await retryPendingDelete(); return; }
  if (registeredThisRun) return;
  try {
    const granted = await ensurePermission(p, pref === null);
    if (pref === null) put(PREF_KEY, granted ? 'on' : 'off');
    if (!granted) return;
    registeredThisRun = true;
    await p.register();
  } catch { /* non-fatal: no notifications this run */ }
}

/** Profile toggle. Resolves to the resulting state ('denied' = the OS blocks it). */
export async function setPushEnabled(enabled: boolean): Promise<PushPreference | 'denied'> {
  const p = plugin();
  if (!p) return 'off';
  if (!enabled) {
    put(PREF_KEY, 'off');
    const token = get(TOKEN_KEY);
    if (token && await sendToken('DELETE', token)) put(TOKEN_KEY, null);
    return 'off';
  }
  try {
    if (!(await ensurePermission(p, true))) { put(PREF_KEY, 'off'); return 'denied'; }
    put(PREF_KEY, 'on');
    registeredThisRun = true;
    await p.register();
    return 'on';
  } catch {
    return 'off';
  }
}

/** Test-only reset. */
export function resetPushForTests(): void {
  stopTokenWatch?.();
  stopTokenWatch = null;
  installed = false;
  registeredThisRun = false;
}
