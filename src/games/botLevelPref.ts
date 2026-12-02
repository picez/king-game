// The player's chosen bot difficulty (Stage 46.0) — a device preference shared by the local
// setup and the host sheet. Missing/garbage → 'normal' (the bots everyone knew before).
import { normalizeBotLevel, type BotLevel } from './botSearch';

const KEY = 'cardmajlis.botLevel.v1';

export function loadBotLevel(): BotLevel {
  try { return normalizeBotLevel(globalThis.localStorage?.getItem(KEY)); } catch { return 'normal'; }
}

export function saveBotLevel(level: BotLevel): void {
  try { globalThis.localStorage?.setItem(KEY, level); } catch { /* private mode */ }
}
