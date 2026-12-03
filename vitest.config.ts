import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  test: {
    environment: 'node',
    // `scripts/**` holds the QA gates' PURE logic — matrix selection, CDP command lifetime,
    // the post-navigation proof validator. They are plain .mjs and browser-free, so CI runs
    // them with everything else; the browser-driven halves stay in `npm run layout:*`.
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    // uk/de/ar dictionaries are lazy chunks in the app; tests need them synchronously.
    setupFiles: ['src/i18n/testSetup.ts'],
  },
});
