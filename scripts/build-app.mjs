// ---------------------------------------------------------------------------
// App build (Stage 51.8): `npm run build:app` builds the web bundle the Capacitor
// Android app ships (dist-app/). Native-target env, no service worker, no chat-media
// samples, no card preview sheet. The root `build` script is untouched.
// ---------------------------------------------------------------------------
import { spawnSync } from 'node:child_process';
import { rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { dropPngTwins } from './app-assets.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'dist-app';
const WS = 'wss://king-game-cqgd.onrender.com/ws';

const vite = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
// Stage 52.7: push notifications need Firebase config in the native project; without it
// the plugin's register() would crash the app, so the web side only enables push when
// the (git-ignored) google-services.json is present at build time.
const PUSH = existsSync(join(ROOT, 'mobile', 'android', 'app', 'google-services.json')) ? '1' : '';
console.log(`[build-app] push notifications: ${PUSH ? 'on (google-services.json found)' : 'off (no google-services.json)'}`);
const res = spawnSync(process.execPath, [vite, 'build', '--outDir', OUT, '--mode', 'app'], {
  cwd: ROOT,
  stdio: 'inherit',
  // VITE_WS_URL is what the client's connection layer reads (net/online defaultServerUrl);
  // VITE_SERVER_URL is kept for the platform seam. Inside the app the page origin is
  // https://localhost, so without VITE_WS_URL the socket would point at the wrong host.
  env: { ...process.env, VITE_APP_TARGET: 'native', VITE_SERVER_URL: WS, VITE_WS_URL: WS, VITE_PUSH: PUSH },
});
if (res.status !== 0) process.exit(res.status ?? 1);

const strip = ['chat-media', 'cards/preview', 'sw.js'];
for (const p of strip) rmSync(join(ROOT, OUT, p), { recursive: true, force: true });
const left = strip.filter((p) => existsSync(join(ROOT, OUT, p)));
if (left.length) {
  console.error(`[build-app] FAILED: still present in ${OUT}: ${left.join(', ')}`);
  process.exit(1);
}
console.log(`[build-app] ${OUT} ready (stripped ${strip.join(', ')})`);

// Stage 52.6: the WebView always renders WebP, so PNGs with a WebP twin are dead weight.
const { dropped, dangling } = dropPngTwins(join(ROOT, OUT));
if (dangling.length) {
  console.error(`[build-app] FAILED: dropped PNGs still referenced: ${dangling.join(', ')}`);
  process.exit(1);
}
console.log(`[build-app] dropped ${dropped.length} PNGs that have a WebP twin`);
