// Invite sharing (Stage 52.2): the app uses the native share sheet; the web keeps navigator.share / copy.
import { isNativeApp, nativePlugin } from './native';

export type ShareResult = 'shared' | 'copied' | 'failed';

interface ShareApi { share(o: { title?: string; text?: string; url?: string; dialogTitle?: string }): Promise<unknown>; }

/** True when a share sheet is available (always in the app). */
export function canShareInvite(): boolean {
  if (isNativeApp() && nativePlugin<ShareApi>('Share')) return true;
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

/** A cancelled share counts as 'shared' (silent), exactly like the web path. */
export async function shareInvite(o: { url: string; text: string; title?: string }): Promise<ShareResult> {
  const plugin = isNativeApp() ? nativePlugin<ShareApi>('Share') : null;
  if (plugin) {
    try { await plugin.share({ title: o.title, text: o.text, url: o.url, dialogTitle: o.title }); return 'shared'; }
    catch { return 'shared'; } // user cancelled
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try { await navigator.share({ title: o.title, text: o.text, url: o.url }); return 'shared'; }
    catch { return 'shared'; }
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(o.url);
      return 'copied';
    }
  } catch { /* fall through */ }
  return 'failed';
}
