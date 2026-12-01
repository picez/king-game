// Opens the "complaints & suggestions" sheet from anywhere (a game's top bar), so a
// player never has to leave the table to report something. One sheet lives in App.

export interface FeedbackSheetContext { gameType?: string; screen: string }

let current: FeedbackSheetContext | null = null;
const listeners = new Set<() => void>();
const set = (v: FeedbackSheetContext | null) => { current = v; listeners.forEach((l) => l()); };

export const openFeedbackSheet = (ctx: FeedbackSheetContext): void => set(ctx);
export const closeFeedbackSheet = (): void => set(null);
export const feedbackSheet = (): FeedbackSheetContext | null => current;
export function subscribeFeedbackSheet(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }
