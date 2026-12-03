// Stage 51.6 — the update-required gate for old app builds.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isBelowMinVersion, markUpdateRequired, isUpdateRequired, onUpdateRequired } from './appVersion';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('isBelowMinVersion', () => {
  it('compares semver numerically', () => {
    expect(isBelowMinVersion('1.0.0', '1.0.1')).toBe(true);
    expect(isBelowMinVersion('1.2.0', '1.1.9')).toBe(false);
    expect(isBelowMinVersion('1.10.0', '1.9.0')).toBe(false);
    expect(isBelowMinVersion('1.0.0', '1.0.0')).toBe(false);
    expect(isBelowMinVersion('0.9.9', '1.0.0')).toBe(true);
  });
  it('empty / invalid min never gates; invalid app version does', () => {
    expect(isBelowMinVersion('1.0.0', '')).toBe(false);
    expect(isBelowMinVersion('1.0.0', 'nope')).toBe(false);
    expect(isBelowMinVersion('garbage', '1.0.0')).toBe(true);
  });
});

describe('update-required signal', () => {
  it('notifies subscribers once and latches', () => {
    const cb = vi.fn();
    const off = onUpdateRequired(cb);
    expect(isUpdateRequired()).toBe(false);
    markUpdateRequired();
    markUpdateRequired();
    expect(cb).toHaveBeenCalledTimes(1);
    expect(isUpdateRequired()).toBe(true);
    off();
  });
});

describe('wiring (source shape)', () => {
  it('server/api.ts gates only requests that carry an app version, after OPTIONS', () => {
    const api = read('server/api.ts');
    expect(api).toMatch(/const appVersion = appVersionFrom\(req\);\s*\n\s*if \(appVersion !== null && isBelowMinVersion\(appVersion, process\.env\.MIN_APP_VERSION \?\? ''\)\)/);
    expect(api).toContain("error: 'update_required'");
    expect(api.indexOf("method === 'OPTIONS'")).toBeLessThan(api.indexOf("error: 'update_required'"));
  });
  it('server/index.ts gates the WS by appVersionFrom and closes 4426', () => {
    const idx = read('server/index.ts');
    expect(idx).toContain("t: 'UPDATE_REQUIRED'");
    expect(idx).toContain('4426');
    expect(idx).toContain('appVersionFrom(request)');
  });
  it('client raises the flag from fetch 426 and the WS message', () => {
    expect(read('src/platform/appFetch.ts')).toContain('426');
    expect(read('src/net/transport.ts')).toContain("'UPDATE_REQUIRED'");
    expect(read('src/net/messages.ts')).toContain("{ t: 'UPDATE_REQUIRED' }");
    expect(read('src/App.tsx')).toContain('UpdateRequired');
  });
});
