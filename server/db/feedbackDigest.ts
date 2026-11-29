// ---------------------------------------------------------------------------
// feedback:digest — the start-of-day read of what players reported (READ-ONLY).
//
//   npm run feedback:digest            (prod, via .env.production.local)
//   npm run feedback:digest -- --all   (also resolved items from the last 7 days)
//
// Prints open player_feedback (bug / suggestion / complaint), newest first, and
// unresolved server_errors. Never writes: resolving and replying stay in /admin.
// Player text is printed only to this terminal — never paste it anywhere public.
// ---------------------------------------------------------------------------

type Sql = {
  unsafe: (query: string, args?: unknown[]) => Promise<Array<Record<string, unknown>>>;
  end: (opts?: { timeout?: number }) => Promise<void>;
};

const KIND_ORDER = ['bug', 'suggestion', 'complaint'] as const;
const KIND_LABEL: Record<string, string> = { bug: '🐞 Баги', suggestion: '💡 Побажання', complaint: '⚠️ Скарги' };

const day = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? '')).slice(0, 16).replace('T', ' ');

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error('[King] feedback:digest — DATABASE_URL is not set.'); process.exit(1); }
  const all = process.argv.includes('--all');
  const postgres = (await import('postgres')).default;
  const sql = postgres(url, { max: 1, connect_timeout: 30, onnotice: () => {} }) as unknown as Sql;
  try {
    const feedback = await sql.unsafe(
      `SELECT kind, status, text, author_label, about_player, room_code, game_type, reply, created_at
         FROM player_feedback
        WHERE status = 'open' OR ($1::boolean AND created_at > now() - interval '7 days')
        ORDER BY created_at DESC`,
      [all],
    );
    const errors = await sql.unsafe(
      `SELECT "where", message, count, first_at, last_at
         FROM server_errors WHERE status = 'new' ORDER BY last_at DESC LIMIT 30`,
    );

    console.log(`\n=== Card Majlis — відгуки гравців (${new Date().toISOString().slice(0, 10)}) ===`);
    console.log(`Відкритих: ${feedback.filter((f) => f.status === 'open').length}, нових серверних помилок: ${errors.length}\n`);
    for (const kind of KIND_ORDER) {
      const rows = feedback.filter((f) => f.kind === kind);
      console.log(`${KIND_LABEL[kind]} (${rows.length})`);
      for (const f of rows) {
        const meta = [f.game_type, f.room_code && `кімната ${f.room_code}`, f.about_player && `про: ${f.about_player}`]
          .filter(Boolean).join(', ');
        console.log(`  • [${day(f.created_at)}] ${f.status === 'open' ? '' : '(resolved) '}${f.author_label ?? '—'}${meta ? ` · ${meta}` : ''}`);
        console.log(`    ${String(f.text).replace(/\s+/g, ' ').trim()}`);
        if (f.reply) console.log(`    ↳ відповідь: ${String(f.reply).replace(/\s+/g, ' ').trim()}`);
      }
      console.log('');
    }
    console.log(`🔥 Серверні помилки (${errors.length})`);
    for (const e of errors) {
      console.log(`  • ×${e.count} [${day(e.last_at)}] ${e.where}: ${String(e.message).slice(0, 200)}`);
    }
    console.log('');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => { console.error('[King] feedback:digest failed:', err instanceof Error ? err.message : err); process.exit(1); });
