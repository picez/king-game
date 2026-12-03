// Stage 51.8 — source-shape checks for the Capacitor Android project + app build.
import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain .mjs build helper, no type declarations
import { dropPngTwins } from '../scripts/app-assets.mjs';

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

  it('Stage 52.1: native plugins, Midnight splash, phone-only portrait lock', () => {
    const pkg = JSON.parse(read('mobile/package.json')).dependencies as Record<string, string>;
    for (const n of ['@capacitor/share', '@capacitor/splash-screen', '@capacitor/push-notifications',
      '@capacitor-community/keep-awake', '@capawesome/capacitor-app-update']) {
      expect(pkg[n], n).toBeTruthy();
    }
    expect(read('mobile/capacitor.config.ts')).toMatch(/SplashScreen:\s*\{[^}]*#0B0E15/);
    const styles = read('mobile/android/app/src/main/res/values/styles.xml');
    expect(styles).toContain('windowSplashScreenBackground">@color/splash_bg');
    expect(styles).toContain('windowSplashScreenAnimatedIcon">@drawable/splash_icon');
    expect(read('mobile/android/app/src/main/AndroidManifest.xml')).not.toContain('screenOrientation');
    const main = read('mobile/android/app/src/main/java/com/cardmajlis/app/MainActivity.java');
    expect(main).toMatch(/smallestScreenWidthDp < 600[\s\S]*SCREEN_ORIENTATION_PORTRAIT/);
    const entry = read('src/main.tsx');
    expect(entry).toContain("nativePlugin<{ hide(): Promise<void> }>('SplashScreen')");
    expect(entry).not.toContain('@capacitor');
    expect(main).toContain('registerPlugin(InAppReviewPlugin.class)');
    expect(read('mobile/android/app/src/main/java/com/cardmajlis/app/InAppReviewPlugin.java')).toContain('name = "InAppReview"');
  });

  it('Stage 52.6: drops PNGs only when a WebP twin exists and rewrites references', () => {
    const d = mkdtempSync(join(tmpdir(), 'appassets-'));
    try {
      mkdirSync(join(d, 'cards/faces'), { recursive: true });
      mkdirSync(join(d, 'visual/icons'), { recursive: true });
      mkdirSync(join(d, 'assets'), { recursive: true });
      for (const f of ['cards/faces/spades-a.png', 'cards/faces/spades-a.webp', 'visual/finish-frame.png',
        'visual/icons/game-king.png', 'visual/felt-tile.png', 'visual/felt-tile.webp']) writeFileSync(join(d, f), 'x');
      writeFileSync(join(d, 'assets/a.css'), "a{background:url('/visual/felt-tile.png') ,url(/visual/finish-frame.png)}");
      const r = dropPngTwins(d);
      expect(r.dropped.sort()).toEqual(['cards/faces/spades-a.png', 'visual/felt-tile.png']);
      expect(r.dangling).toEqual([]);
      expect(existsSync(join(d, 'cards/faces/spades-a.png'))).toBe(false);
      expect(existsSync(join(d, 'visual/finish-frame.png'))).toBe(true); // no twin: kept
      expect(existsSync(join(d, 'visual/icons/game-king.png'))).toBe(true);
      const css = readFileSync(join(d, 'assets/a.css'), 'utf8');
      expect(css).toContain('/visual/felt-tile.webp');
      expect(css).toContain('/visual/finish-frame.png');
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('Stage 52.6: build-app.mjs drops twins and fails on dangling references', () => {
    const s = read('scripts/build-app.mjs');
    expect(s).toContain('dropPngTwins');
    expect(s).toMatch(/dangling/);
  });
});
