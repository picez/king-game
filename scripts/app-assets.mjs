// Stage 52.6 — shrink the app package: the Android WebView always renders WebP, so a PNG
// under cards/ or visual/ that has a same-name .webp twin is dropped from dist-app and
// every emitted reference is pointed at the twin. Pure fs helpers, unit-tested.
import { readdirSync, readFileSync, writeFileSync, rmSync, existsSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SCAN_ROOTS = ['cards', 'visual'];

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** Posix-style paths (relative to dist) of every PNG that has a .webp twin. */
export function findPngTwins(dist) {
  const found = [];
  for (const root of SCAN_ROOTS) {
    for (const f of walk(join(dist, root))) {
      if (f.endsWith('.png') && existsSync(f.replace(/\.png$/, '.webp'))) {
        found.push(relative(dist, f).split(sep).join('/'));
      }
    }
  }
  return found;
}

/** Rewrites `/path/x.png` -> `/path/x.webp` for the dropped files in emitted CSS/JS/HTML. */
export function rewriteRefs(dist, dropped) {
  const files = walk(dist).filter((f) => /\.(css|js|html)$/.test(f));
  for (const f of files) {
    let text = readFileSync(f, 'utf8');
    const before = text;
    for (const png of dropped) text = text.split(png).join(png.replace(/\.png$/, '.webp'));
    if (text !== before) writeFileSync(f, text);
  }
}

/** Dropped PNG paths still mentioned by emitted CSS/JS/HTML (should be empty). */
export function findDanglingRefs(dist, dropped) {
  const files = walk(dist).filter((f) => /\.(css|js|html)$/.test(f));
  const bad = [];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const png of dropped) if (text.includes(png)) bad.push(`${png} <- ${relative(dist, f)}`);
  }
  return bad;
}

/** Drops twin PNGs, rewrites references, returns { dropped, dangling }. */
export function dropPngTwins(dist) {
  const dropped = findPngTwins(dist);
  rewriteRefs(dist, dropped);
  for (const png of dropped) rmSync(join(dist, png), { force: true });
  return { dropped, dangling: findDanglingRefs(dist, dropped) };
}
