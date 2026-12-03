// Stage 51.8 — source-shape checks for the Capacitor Android project + app build.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('Capacitor app build (Stage 51.8)', () => {
  it('capacitor.config.ts targets the app id and the app-mode build dir', () => {
    const cfg = read('mobile/capacitor.config.ts');
    expect(cfg).toContain("appId: 'com.cardmajlis.app'");
    expect(cfg).toContain("webDir: '../dist-app'");
    expect(cfg).toContain("androidScheme: 'https'");
    // Light status-bar icons on the navy bar regardless of the device theme.
    expect(cfg).toMatch(/SystemBars:\s*\{\s*style:\s*'DARK'\s*\}/);
    expect(cfg).not.toContain('insetsHandling');
  });

  it('build-app.mjs sets the native env and strips the three paths', () => {
    const s = read('scripts/build-app.mjs');
    expect(s).toContain('VITE_APP_TARGET');
    expect(s).toContain('wss://king-game-cqgd.onrender.com/ws');
    for (const p of ['chat-media', 'cards/preview', 'sw.js']) expect(s).toContain(p);
    expect(read('package.json')).toContain('"build:app": "node scripts/build-app.mjs"');
  });

  it('root lockfile stays untouched by mobile/ deps', () => {
    const lock = read('package-lock.json');
    expect(lock).not.toContain('@capacitor');
    expect(lock.match(/"libc"/g)?.length ?? 0).toBe(0);
  });
});
