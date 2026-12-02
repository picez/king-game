// Unit + safety tests for the server-side voice ICE config (server/voiceIce.ts, Stage 25.6):
// STUN-only default, runtime env override, secret-free MODE for diagnostics, and a redaction
// helper that never leaks credentials.
import { describe, it, expect, afterEach } from 'vitest';
import {
  parseIceServers, iceMode, configuredIceServers, iceConfigPayload, redactIceServers,
  cloudflareTurnConfig, cloudflareIceServers, parseCloudflareIceServers, resetCloudflareTurnCache, voiceIceMode,
  DEFAULT_ICE_SERVERS, turnRestConfig, mintTurnCredential, TURN_TTL_DEFAULT_SECONDS,
} from '../../server/voiceIce';
import { createHmac } from 'node:crypto';

const ORIG = process.env.VOICE_ICE_SERVERS;
afterEach(() => {
  if (ORIG === undefined) delete process.env.VOICE_ICE_SERVERS;
  else process.env.VOICE_ICE_SERVERS = ORIG;
  delete process.env.VOICE_TURN_URLS;
  delete process.env.VOICE_TURN_SECRET;
  delete process.env.VOICE_TURN_TTL_SECONDS;
});

describe('short-lived TURN credentials (Stage 40.1)', () => {
  const cfg = { urls: ['turn:t.example.com:3478', 'turns:t.example.com:5349'], secret: 's3cret', ttlSeconds: 600 };

  it('needs BOTH a relay URL and a secret; a stun: URL does not count', () => {
    expect(turnRestConfig({})).toBeNull();
    expect(turnRestConfig({ VOICE_TURN_URLS: 'turn:t:3478' })).toBeNull();
    expect(turnRestConfig({ VOICE_TURN_SECRET: 'x' })).toBeNull();
    expect(turnRestConfig({ VOICE_TURN_URLS: 'stun:s:3478', VOICE_TURN_SECRET: 'x' })).toBeNull();
    expect(turnRestConfig({ VOICE_TURN_URLS: ' turn:t:3478 , stun:s:1, turns:t:5349', VOICE_TURN_SECRET: ' x ' }))
      .toEqual({ urls: ['turn:t:3478', 'turns:t:5349'], secret: 'x', ttlSeconds: TURN_TTL_DEFAULT_SECONDS });
  });

  it('clamps the lifetime to 5 minutes – 24 hours, and ignores nonsense', () => {
    const ttl = (v: string) => turnRestConfig({ VOICE_TURN_URLS: 'turn:t:1', VOICE_TURN_SECRET: 'x', VOICE_TURN_TTL_SECONDS: v })!.ttlSeconds;
    expect(ttl('1')).toBe(300);
    expect(ttl('999999')).toBe(86400);
    expect(ttl('1800')).toBe(1800);
    expect(ttl('abc')).toBe(TURN_TTL_DEFAULT_SECONDS);
    expect(ttl('-5')).toBe(TURN_TTL_DEFAULT_SECONDS);
  });

  it('mints the TURN REST pair: "<expiry>:label" and base64(HMAC-SHA1(secret, username))', () => {
    const s = mintTurnCredential(cfg, 1_700_000_000_000);
    expect(s.urls).toEqual(cfg.urls);
    expect(s.username).toBe('1700000600:cardmajlis');
    expect(s.credential).toBe(createHmac('sha1', 's3cret').update('1700000600:cardmajlis').digest('base64'));
    // The secret itself is never part of what the browser receives.
    expect(JSON.stringify(s)).not.toContain('s3cret');
  });

  it('a later request gets a different credential; the old one simply expires', () => {
    expect(mintTurnCredential(cfg, 1_000_000).credential).not.toBe(mintTurnCredential(cfg, 2_000_000).credential);
  });

  it('configured → appended to the served list, mode turn_configured, secret not served', async () => {
    process.env.VOICE_TURN_URLS = 'turn:t.example.com:3478';
    process.env.VOICE_TURN_SECRET = 'top-secret-value';
    const servers = configuredIceServers(1_700_000_000_000);
    expect(servers[0]).toEqual(DEFAULT_ICE_SERVERS[0]);
    expect(servers[1].username).toBe(`${1_700_000_000 + TURN_TTL_DEFAULT_SECONDS}:cardmajlis`);
    expect(iceMode(servers)).toBe('turn_configured');
    expect(JSON.stringify(await iceConfigPayload())).not.toContain('top-secret-value');
    expect(JSON.stringify(redactIceServers(servers))).not.toContain(servers[1].credential as string);
  });

  it('not configured → exactly the previous behaviour', () => {
    expect(configuredIceServers()).toEqual(DEFAULT_ICE_SERVERS);
  });
});

describe('parseIceServers — STUN default + runtime override', () => {
  it('falls back to STUN on unset / empty / malformed / non-array / no-valid', () => {
    for (const raw of [undefined, null, '', '   ', 'nope', '{}', '42', '[]', '[{"urls":"http://x"}]']) {
      expect(parseIceServers(raw)).toEqual(DEFAULT_ICE_SERVERS);
    }
    expect(DEFAULT_ICE_SERVERS[0].urls).toBe('stun:stun.l.google.com:19302');
  });

  it('parses a STUN + TURN array and keeps the credential (browser needs it to auth)', () => {
    const raw = '[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:t.example.com:3478","username":"u","credential":"secret"}]';
    expect(parseIceServers(raw)).toEqual([
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'turn:t.example.com:3478', username: 'u', credential: 'secret' },
    ]);
  });

  it('drops entries with a non-stun/turn scheme', () => {
    expect(parseIceServers('[{"urls":"ftp://x"},{"urls":"turns:ok:5349"}]')).toEqual([{ urls: 'turns:ok:5349' }]);
  });
});

describe('iceMode — secret-free summary', () => {
  it('stun_only vs turn_configured', () => {
    expect(iceMode(DEFAULT_ICE_SERVERS)).toBe('stun_only');
    expect(iceMode([{ urls: 'turn:t:3478', username: 'u', credential: 'x' }])).toBe('turn_configured');
    expect(iceMode([{ urls: ['stun:a:3478', 'turns:b:5349'] }])).toBe('turn_configured');
  });
});

describe('configuredIceServers / iceConfigPayload — read the runtime env', () => {
  it('unset env → STUN-only payload', async () => {
    delete process.env.VOICE_ICE_SERVERS;
    expect(configuredIceServers()).toEqual(DEFAULT_ICE_SERVERS);
    expect(await iceConfigPayload()).toEqual({ iceServers: DEFAULT_ICE_SERVERS });
  });

  it('env with TURN → payload includes the TURN server WITH its credential (by design)', async () => {
    process.env.VOICE_ICE_SERVERS = '[{"urls":"turn:t:3478","username":"u","credential":"secret"}]';
    const payload = await iceConfigPayload();
    expect(payload.iceServers[0]).toEqual({ urls: 'turn:t:3478', username: 'u', credential: 'secret' });
    expect(iceMode(configuredIceServers())).toBe('turn_configured');
  });

  it('malformed env → safe STUN fallback (never throws)', () => {
    process.env.VOICE_ICE_SERVERS = 'not json at all';
    expect(configuredIceServers()).toEqual(DEFAULT_ICE_SERVERS);
    expect(iceMode(configuredIceServers())).toBe('stun_only');
  });
});

describe('redactIceServers — for safe logging', () => {
  it('exposes only urls + hasCredential, never the secret', () => {
    const redacted = redactIceServers([{ urls: 'turn:t:3478', username: 'u', credential: 'secret' }]);
    expect(redacted).toEqual([{ urls: 'turn:t:3478', hasCredential: true }]);
    const s = JSON.stringify(redacted);
    expect(s).not.toContain('secret');
    expect(s).not.toContain('username');
  });
});

describe('Cloudflare Realtime TURN (Stage 45.1)', () => {
  const CF_BODY = {
    iceServers: [
      { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
      {
        urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'],
        username: 'cf-user', credential: 'cf-cred',
      },
    ],
  };
  const cfg = { keyId: 'key123', apiToken: 'cf-api-token-secret', ttlSeconds: 4 * 3600 };
  const okFetch = () => {
    const calls: Array<{ url: string; init: { headers: Record<string, string>; body: string } }> = [];
    const f = async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, init });
      return { ok: true, status: 201, json: async () => CF_BODY };
    };
    return { f, calls };
  };

  afterEach(() => {
    resetCloudflareTurnCache();
    delete process.env.VOICE_CF_TURN_KEY_ID;
    delete process.env.VOICE_CF_TURN_API_TOKEN;
  });

  it('config needs both the key id and the token', () => {
    expect(cloudflareTurnConfig({ VOICE_CF_TURN_KEY_ID: 'k' })).toBeNull();
    expect(cloudflareTurnConfig({ VOICE_CF_TURN_API_TOKEN: 't' })).toBeNull();
    expect(cloudflareTurnConfig({ VOICE_CF_TURN_KEY_ID: 'bad/id', VOICE_CF_TURN_API_TOKEN: 't' })).toBeNull();
    expect(cloudflareTurnConfig({ VOICE_CF_TURN_KEY_ID: 'k', VOICE_CF_TURN_API_TOKEN: 't' })).toEqual({ keyId: 'k', apiToken: 't', ttlSeconds: TURN_TTL_DEFAULT_SECONDS });
  });

  it('parses both response shapes and drops browser-blocked port 53', () => {
    const servers = parseCloudflareIceServers(CF_BODY);
    expect(servers[0].urls).toEqual(['stun:stun.cloudflare.com:3478']);
    expect(servers[1]).toEqual({ urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'cf-user', credential: 'cf-cred' });
    expect(parseCloudflareIceServers({ iceServers: CF_BODY.iceServers[1] })).toHaveLength(1);
    expect(parseCloudflareIceServers(null)).toEqual([]);
  });

  it('calls the API with the token and ttl, caches the credential, never leaks the token', async () => {
    const { f, calls } = okFetch();
    const a = await cloudflareIceServers(cfg, 1_000, f as never);
    const b = await cloudflareIceServers(cfg, 1_000 + 60_000, f as never);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/key123/credentials/generate-ice-servers');
    expect(calls[0].init.headers.authorization).toBe('Bearer cf-api-token-secret');
    expect(JSON.parse(calls[0].init.body)).toEqual({ ttl: 4 * 3600 });
    expect(b).toBe(a);
    expect(JSON.stringify(a)).not.toContain('cf-api-token-secret');
    // refreshes once 3/4 of the lifetime has passed
    await cloudflareIceServers(cfg, 1_000 + 3 * 3600 * 1000 + 1, f as never);
    expect(calls).toHaveLength(2);
  });

  it('API failure → empty (STUN stays), retried only after 60s', async () => {
    {
      let n = 0;
      const bad = async () => { n++; return { ok: false, status: 401, json: async () => ({}) }; };
      expect(await cloudflareIceServers(cfg, 0, bad as never)).toEqual([]);
      expect(await cloudflareIceServers(cfg, 30_000, bad as never)).toEqual([]);
      expect(n).toBe(1);
      await cloudflareIceServers(cfg, 61_000, bad as never);
      expect(n).toBe(2);
    }
  });

  it('diagnostics mode reports turn_configured when the key is set', () => {
    delete process.env.VOICE_ICE_SERVERS;
    expect(voiceIceMode()).toBe('stun_only');
    process.env.VOICE_CF_TURN_KEY_ID = 'k';
    process.env.VOICE_CF_TURN_API_TOKEN = 't';
    expect(voiceIceMode()).toBe('turn_configured');
  });
});
