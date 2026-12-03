# Card Majlis next-session memory

Use this file as the first read of a new session. It is intentionally short: per-stage history lives in `CHANGELOG.md` and `docs/archive/NEXT_SESSION_STAGES_37-40.md`.

## Product state
- Repo: `C:\ClaudeCode\builder-agent\projects\king-game`, branch `main`, direct push workflow.
- Current release: `v0.9.0` (2026-12-02; Hearts as the 8th table game with friends, profile levels with 10 kinds of cosmetic rewards (frames, colours, badges, titles, avatars, card backs, felts, victory effects and tunes, card trails), bot difficulty Easy/Normal/Hard, voice over Cloudflare TURN with a «who is talking» chip, a «time played» clock, the 51 bot takes table jokers back; migrations 0017+0018, applied). Previous: `v0.8.0` (2026-12-01; the 🃏 Solitaire section — seven solitaires + Hearts vs bots with verified leaderboards and guides, the admin panel + player feedback, 51 for 2–6 players with places by elimination order, database backups, a much lighter first load, reports from inside a game; migrations 0015+0016, applied). Previous: `v0.7.1` (2026-10-22; Stages 42.2–42.6: card backs follow the theme, the installed app and Android TWA wear the Midnight colours, real finishing places in Durak and Poker, tutorial ✓ progress + Practice with bots, translated tutorial scene labels; no migration). Previous: `v0.7.0` (2026-10-22; Stages 41.1–42.1: Midnight theme default + Classic, one MatchResult end screen for all 7 games, Preferans/Tarneeb host options + tutorials + achievements 56, Durak 6p + «Погоны», poker phone table, your-turn sound, per-IP HTTP rate limits; no migration). **Owner sign-off:** theme checked on a phone; the owner runs manual checks live with players daily, so the §0 / D1–D7 owner pass is CLOSED by owner decision. Previous: `v0.6.1` (2026-10-14; floating chat, GameInfoBar in all 7 top bars, emoji into text, voice reconnect recovery, opaque invite toast, Stage 40.0–40.1; no migration). Previous: `v0.6.0` (2026-10-12; the table redesign, Stages 39.0–39.6 — all seven tables on `src/styles/table-shell.css`, gate `npm run layout:fold`). NOT verified on a physical phone: the pass is `QA_CHECKLIST.md` → "Game tables fit one screen". Previous: `v0.5.0` (2026-10-12; packages Stages 37.3–38.0.19). Owner-only manual smoke checks (≥1700px desktop, phone, Arabic, two chip accounts) were NOT RUN before the tag — owner decision; still owed. Previous: `v0.4.8` (Stage 37.1), commit `3b67876`.
- Product: Card Majlis, **7 released games**: King, Durak, Deberc, Tarneeb, Preferans, Syrian 51, **Poker (No-Limit Texas Hold'em, Stage 37.4, released in v0.5.0)**. Poker is 2–6 players (the shared room cap `MAX_PLAYERS` rose 5→6); local+online+bots+redaction+stats+leaderboard+favorite+4 achievements+tutorial+PNG emblem; achievements catalog 48→52; All-Rounder now needs all 7 games; no DB migration; `POKER_RULES.md`/`POKER_PLAN.md`.
- Latest DB migration: **`0018_user_looks_more`** (Stage 46.1: `user_looks.more` jsonb for the 7 newer reward slots); `0017_user_looks` (Stage 45 profile levels: worn looks only, XP is derived); `0016_solitaire` (solitaire section: server-verified wins for the leaderboards); `0015_admin` (Stage 44.0 — admin panel, bans, player feedback, inbox, announcements, audit log, `admin_adjust` ledger reason); `0014_online_matches` = online participation tracker; `0013_poker_rebuy` widens the ledger `reason` CHECK; `0012_poker_matches` = durable match record; `0011_poker_settlement` = payout/refund gate; `0010_poker_wallet` = wallet + ledger. **19 files, `0000`–`0018`.** The runner keeps NO ledger — its own transcript is the only authoritative record of what was applied. Do not add migrations casually.
- Dependencies are intentionally stable; do not run `npm install` unless explicitly approved. `package-lock.json` must keep `"libc"` count `0`.

## Current feature baseline
- Achievements: **74 total** (+4 Hearts badges — `hearts-winner`, `hearts-moon-shooter`, `hearts-queen-dodger`, `hearts-clean-sweep`, Unreleased; +14 solitaire-section badges, group `solitaire`, local stats; 34 released + 14 Stage 37.3 + 4 Poker badges Stage 37.4 + 4 host-option rule badges Stage 41.8, Unreleased), grouped by Global + each game; **no `All` tab**; default group is Global; styled horizontal chip scroll. The Stage 37.3 pack is backed by real per-round/per-hand/per-game telemetry added to the JSONB stats (no DB migration); 51 telemetry lives on `FiftyOneState.telemetry`.
- Recent reconnect work: 5-minute orphan room TTL, same-user cross-device room discovery/reclaim via `FIND_MY_ROOMS -> MY_ROOMS -> RECLAIM_ROOM`.
- Syrian 51: released local+online+stats+achievement; configurable elimination score 210/310/410/510; Count cards calculator; discard-to-open; joker replacement; meld cards use uniform slots.
- Tutorials: scripted tutorials for 7 games (Poker added in Stage 37.4), not live practice; Hearts has a hub placeholder until phase 2. Hearts is now the 8th table game — All-Rounder needs all 8 games.
- Android: TWA in `android-twa/`; a signed release APK/AAB (0.7.1) opens full-screen (server serves `assetlinks.json` for the release key). Google Play needs the Play App-Signing SHA-256 in `ANDROID_CERT_SHA256`.
- iOS: PWA-only for now; no native wrapper yet.

## Important rules / gotchas
- Always read the relevant `*_RULES.md` before changing game rules.
- King/Deberc/Tarneeb/51 rules have many owner corrections; do not infer from generic card-game rules.
- Deberc display term is `Paltina` / `Палтіна`; internal stats field may still be `platina`.
- Tarneeb scoring: exact bid doubles; overbid scores actual tricks; fail is negative bid. Target score is configurable.
- 51 deck: 2 players = 1 deck + 2 jokers; 3-4 players = 2 decks + 2 jokers. Opening 51 is once, then free meld/layoff. Joker in hand penalty = 25.
- Online state must remain server-authoritative and redacted; never leak hands, reconnect tokens, user ids, or private auth data in room lists.
- **Poker Host routing fixed (Stage 37.6):** picking Poker used to create a KING room — `StartMenu.host()` added `gameType` only via per-game conditional spreads and had no Poker branch, so `CREATE_ROOM` omitted `gameType` and the server defaulted to `?? 'king'`. Now `host()` builds the intent via a shared pure `buildCreateIntent()` (in `src/net/online.ts`) that ALWAYS carries the selected `gameType` for all 7 games; options stay per-game. Regression: `src/net/hostRouting.test.ts` (7-game matrix + full path to PokerState). No Poker rules/engine change.
- **Turn timer is authoritative (Stage 37.5):** the room owns `turnDeadlineAt` + `turnTimerRevision` (persisted); minted ONLY on a real gameplay transition (`beginTurnDeadline`), never on connection events. Every `STATE_UPDATE` carries `RoomTimerInfo {deadlineAt, revision, serverNow}`; the client derives remaining from the deadline vs `Date.now()` (skew-safe, no local per-second decrement). Server arms ONE absolute-deadline `setTimeout` with a revision guard (no stale double-move); `resolveHumanFireAt` handles the room-timer-vs-substitute precedence (substitute is server-only, starts on disconnect, cancels on reconnect, never extends the room timer). Reload/reconnect never resets/extends. `applyTimeoutAction` audited across all 7 games (no botAction null-gap; Durak defence got a `TAKE_CARDS` fallback).


## Open / likely next work
- Daily: start with `npm run feedback:digest` (open bugs/wishes/complaints + server errors from prod) and fix those first.
- Owner backlog of 2026-12-02 is done (bot difficulty, levels part 2, Hearts with people). Stages 48–49 are Unreleased — ship them in the next release.
- Owner-only checks on real phones: victory tune after a match, voice «Приглушати фон», admin watch of a live game, solitaire drag & drop.

## Workflow reminders
- When the owner asks only for a “prompt”, write the prompt and do not edit files.
- Otherwise act directly: read code, patch, test, commit, push to `origin/main`.
- Run `npm run verify` for runtime changes; `git diff --check`; confirm `libc=0`.
- Do not push while the owner says players are mid-game (Render redeploy restarts rooms).
- Do not bump version/tag unless doing an explicit release stage.
- Stage history (37.7 – 40.1): `docs/archive/NEXT_SESSION_STAGES_37-40.md`; later stages: `CHANGELOG.md`.
