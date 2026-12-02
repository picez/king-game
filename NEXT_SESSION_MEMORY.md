# Card Majlis next-session memory

Use this file as the first read after archiving this chat. It is intentionally short.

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
- Android: TWA config/build path exists; debug APK was built and launched in emulator as Custom Tab. Fullscreen TWA still needs custom domain + Play App-Signing SHA-256 + real `assetlinks.json`.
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

## Stage 37.7 — Poker bankroll/economy + real table UI (COMPLETE, Unreleased)
- **Migration `0010_poker_wallet`**: `poker_wallets` (BIGINT balance CHECK≥0 + last_claim_date)
  + immutable `poker_ledger` (reason/delta/balance_after/unique idempotency_key/match+room refs).
- **Wallet + daily claim**: 1,000,000 chips once/UTC-day, atomic + idempotent (`FOR UPDATE`
  lock + ledger-insert-as-gate — the race fix; balance mutates ONLY when this tx wins the
  key). `GET/POST /api/me/poker-wallet[/daily-claim]` (non-guest). `PokerWalletPanel` on Profile.
- **Escrow** (`server/pokerEscrow.ts`): human-only/no-bot/no-dup/≥2 validation; atomic
  all-or-nothing buy-in debit at START_GAME (async, re-entrancy guarded); payout of final
  stacks at finish (conserves escrow); refund on orphan/teardown; payout/refund mutually
  exclusive via a `settling` transient; escrow persisted in room JSON (restart-safe). Wired
  in wsHandlers START_GAME + ADD_BOT reject, index.ts maybeRecordFinished (payout) +
  cleanupRooms/handleLeave (`deleteRoomWithSettlement`).
- **Config**: 8 stakes presets + buy-in=100×BB (`src/games/poker/stakes.ts`, server whitelist);
  blind growth every N (off-by-one in `currentBlinds`, hands 1..N base, N+1 ×2, 2N+1 ×4);
  threaded intent→CREATE_ROOM→ServerRoom→snapshot/summary→serialize→buildPokerStartAction.
  Local starting-stack selector (PokerSetup, mode local_free, NO wallet).
- **UI**: oval table `PokerGameScreen` (2–6 seats via pure `pokerSeatLayout`, viewer bottom,
  RTL-stable), `PokerShowdownReview` (exact-5 highlight from evaluator `HandScore.cards` →
  `winningFiveBySeat`; server-paced ~7s/2.5s), `PokerHandRankings` help, collapsible log,
  `PokerStakesPicker` host UX, Lobby stakes display. **Screenshots rendered + reviewed** (SSR
  harness `scripts/poker-shots.tsx` + headless Edge; seat-clip/width bugs fixed).
- Commits: `c6ba07c` (wallet race fix), `d7d6d78` (config/engine/escrow), `bac3d62` (UI),
  + wallet foundation `eeb47d5`/`f3f2b0a`. Game count **7**, achievements **52**, migration
  **0010**, no dep/version bump. Stage 37.5 timer + 37.6 routing intact.
- **DB integration tests NOT RUN** (no TEST_DATABASE_URL): wallet + escrow integration suites
  are SKIPPED; deterministic guard/fake-tx/unit coverage stands in. Manual prod smoke owed.

### Stage 37.7.1 — bankroll lifecycle hardening (COMPLETE, Unreleased)
- **Migration `0011_poker_settlement`** (`poker_match_settlements`): DB-authoritative payout↔refund
  mutual-exclusion gate (`settleMatchTx` claims the row in the SAME tx as the wallet mutation).
- **Online Poker is bankroll-only**: CREATE rejects no-DB / no-stakes / guest (async `getAccountUserId`
  awaits session resolution + non-guest). No free online table; local stays free.
- **Rematch = new paid match** (`debitRematch`): prev escrow must be resolved; mints new matchId;
  atomic fresh debit; stale settled escrow never reused; insufficient → no restart/charge.
- **Per-room serialization** (`withRoomLock`/`isRoomBusy`): start/debit/rematch/payout/refund/teardown
  serialized; leave/kick/set-timer refused for a bankroll table while busy; debit-then-start-fail → refund.
- **Crash reconciliation** (`reconcileEscrow` on restore): transient pending/settling reconciled vs
  ledger/settlement; committed debit→funded, uncommitted→dropped; committed settlement→settled/cancelled.
- **Payout conservation** (`validatePayoutConservation`): Σ final stacks == Σ buy-ins + safe-int/≥0, else fail closed.
- Tests: `pokerEscrowHardening.test.ts` (conservation/settlement-decision/lock), `wsHandlers.poker.test.ts`
  (CREATE gate), extended `pokerEscrow.integration.test.ts` (payout/refund mutex, rematch, reconcile).
  verify PASS 2795; libc 0; latest migration 0011; game count 7; achievements 52; no version bump.

### Stage 37.7.2 — crash durability + authenticated seat gate (COMPLETE, Unreleased)
- **Migration `0012_poker_matches`** (`match_id` PK, room_code, buy_in, seats jsonb): durable
  ACTIVE-match record written in the SAME tx as the buy-in debits (`recordMatchTx` in `performDebit`).
- **FAIL 1 crash durability:** `reconcileOrphanedDebits(activeMatchIds)` at bootstrap scans
  `poker_matches` LEFT JOIN settlements → refunds orphaned committed matches (no active room) once,
  independent of room JSON. `reconcileCorruptRoom` refunds by room_code.
- **FAIL 2 seat gate:** `addMember` takes `userId`; bankroll player seat requires non-guest account
  (stamped atomically), one seat per account, guest spectator allowed. JOIN awaits `getAccountUserId`.
- **FAIL 3 async cancel:** per-connection `lifecycle` (navSeq+socketOpen) → `beginNav`/`isCurrentNav`.
- **FAIL 4 nav lock:** `navWouldBreakBankroll` guards CREATE/JOIN/LEAVE while `isRoomBusy`.
- **FAIL 5 strict escrow:** `deserializePokerEscrow(v, playerCount)` → `{escrow|corrupt}`; malformed →
  `room.pokerEscrowCorrupt` (blocks deletion, alerts). `validatePayoutConservation` also validates escrow.
- **FAIL 6 idempotent repeat:** `adjustWalletTx` checks the ledger key BEFORE `computeNextBalance`.
- **Real PostgreSQL used** (Docker `postgres:16-alpine` :55432): ALL poker DB/integration/concurrency
  suites RAN GREEN (65 tests, incl. crash-sim + concurrent same-key). verify PASS 2820; libc 0; latest
  migration 0012; game count 7; achievements 52; no version bump. Re-run: `docker run -d --name kg-pg-test
  -e POSTGRES_PASSWORD=test -e POSTGRES_DB=kingtest -p 55432:5432 postgres:16-alpine`, then
  `DATABASE_URL=postgres://postgres:test@localhost:55432/kingtest npm run db:migrate`, then
  `TEST_DATABASE_URL=... npx vitest run src/net/pokerWallet.integration.test.ts src/net/pokerEscrow.integration.test.ts`.

## Open / likely next work
- **NEXT (owner decision 2026-10-12): full game-table redesign.** Players complain about small screens, 51 most of all. Measured on the layout harness: the 51 table is 1.94 screens tall at 360×640, 3.44 at 667×375 (hand starts at 944px, action bar at 1185px). Root cause: every game screen is a `min-height:100vh` flow column with nothing pinned, breakpoints by width only. Plan: one shared no-scroll table shell (`100dvh`; pinned hand + action bar; the table is the only flexible zone), pilot on 51 with a new "hand + actions inside the viewport" gate at 360×640 / 667×375 / 390×844, then roll out to the other six games.
- Owner may bring real bug reports from daily play; fix those before speculative polish.
- Manual smoke still most valuable: same-user phone reconnect, 5-minute bot reconnect, achievements mobile/RTL, 51 calculator/meld layout.
- The owner-requested achievement pack is now **fully implemented (Stage 37.3, catalog 34→48)** with real
  telemetry — King perfect-negatives/trump-sweep/trump-fewest, Durak win/lose-by-sixes, Deberc
  no-Бейт-win/negative-final/no-meld, Tarneeb clean-contract/bid-13-win, 51 first-move/never-opened/
  two-jokers/no-100. Durak "sixes" = final bout all-sixes taken by the fool (owner-confirmed, no rule
  existed). Deberc «Бейт» = об'яз under-score = internal `hvTeam` (labels swapped, DEBERC_RULES §7).
  Details in `ACHIEVEMENTS_PLAN.md §8`. No badges are deferred now.

## Workflow reminders
- User often asks for “prompt”; when they do, provide only a Claude prompt and do not edit files.
- If user asks to implement, act directly: read code, patch, test, commit, push.
- Use `rg` first. Use `apply_patch` for edits.
- Run `npm run verify` for runtime changes; `git diff --check`; confirm `libc=0`.
- Commit and push to `origin/main` unless user says otherwise.
- Do not bump version/tag unless doing an explicit release stage.

### Stage 37.7.3 — target-room JOIN serialization + durable fail-closed (COMPLETE, Unreleased)
- No new migration (poker_matches 0012 reused). All fixes verified on real PostgreSQL (Docker).
- **FAIL 1:** `finishJoin` re-checks `isRoomBusy(target)` before addMember (player seats);
  START_GAME verifies `escrowMatchesRoomSeats(room)` before startGame (refund+abort on divergence).
- **FAIL 2:** `finishJoin` checks `ctx.rooms.get(reqCode) === room` before+after addMember; rollback
  membership on a vanished room → no ghost member/session/welcome.
- **FAIL 3:** `parseDurableMatch` is all-or-nothing; `listUnsettledMatches` → `{ valid, corrupt }`;
  reconciliation never settles a corrupt record (operator alert).
- **FAIL 4:** `recordMatchTx` throws `DurableMatchConflictError` (rolls back tx) on matchId with
  different roomCode/buyIn/canonical-seats; exact repeat idempotent.
- **FAIL 5:** bootstrap cancels (gameState cleared → lobby) or FREEZES (corrupt durable) a bankroll
  room with a game state but no live funded escrow; `pokerMatchCancelled`/`pokerFrozen` flags block
  rescheduleAdvance + ACTION_REQUEST + START; `hasUnsettledEscrow` keeps frozen rooms.
- **FAIL 6:** `beginNav()` now also on RECONNECT/RECLAIM/LEAVE (+ socket close) → cancels pending async CREATE/JOIN.
- **FAIL 7:** `createRoom` host option takes `userId`; Poker CREATE stamps host account id atomically.
- `validatePayoutConservation` also validates seat range + exact escrow-seat==player-seat set.
- Real PostgreSQL: verify PASS 2844; DB-focused run 139 poker tests, 0 skipped. libc 0; latest
  migration 0012; game count 7; achievements 52; no version bump.

### Stage 37.7.4 — recovery-state reset + no-DB fail-closed (COMPLETE, Unreleased)
- No new migration. All fixes verified on real PostgreSQL (Docker; 164 poker DB tests, 0 skipped).
- **FAIL 1:** `pokerMatchCancelled` cleared ONLY after a successful debit+startGame (START_GAME) or
  restartGame (rematch); failed paid start → refund once + safe cancelled lobby. Integration test
  (`pokerRecovery.integration.test.ts`) proves the new match is debited once, flag cleared, action
  accepted, advance unblocked, and pays out.
- **FAIL 2:** `bankrollEconomyUnavailable(room)` (isBankrollRoom && !isDbEnabled && hasUnsettledEscrow)
  → fail closed: no rescheduleAdvance; ACTION_REQUEST/START/rematch → `ECONOMY_UNAVAILABLE`; bootstrap
  else-branch no longer advances (keeps escrow+state for a DB-backed restart).
- **FAIL 3:** `parseDurableMatch` seat range 0..5.
- **FAIL 4:** `recordMatchTx` validates fresh metadata → `InvalidDurableMatchError` + rollback.
- **FAIL 5:** async CREATE checks `isCurrentNav` before `sendError` (JOIN already did) → silent on cancel/close.
- **UX:** `RoomSnapshot.pokerRecovery` ('cancelled'|'frozen', public-only, no economy metadata); cleared on new start.
- verify PASS 2852; libc 0; latest migration 0012; game count 7; achievements 52; no version bump.

### Stage 37.7.5 — recovery retry + real recovery UI (COMPLETE, Unreleased)
- No new migration. Real PostgreSQL (Docker): 176 poker DB tests, 0 skipped.
- **FAIL 1:** ROOT CAUSE — START used `debitBuyIns` which rejects any non-pending/funded escrow
  ("already settled"), so a normal START after a refund (escrow cancelled) failed. FIX: new
  `debitFreshStart(room)` (used by START_GAME) mints a NEW matchId + escrow over a TERMINAL
  (settled/cancelled) or absent escrow, runs a fresh atomic debit; funded → idempotent; pending/
  settling → rejected; frozen → rejected; clears terminal escrow only when resolved. debitBuyIns kept
  (initial-only idempotency for tests). Integration: cancelled/settled escrow → fresh start new matchId,
  one new debit, old refund ledger intact, payout once; injected-failure retry; frozen fails closed;
  concurrent duplicate START → one match/one debit (withRoomLock + started/gameState guard).
- **FAIL 2:** rematch restart-failure → refund once + persisted broadcast CANCELLED lobby (pokerMatchCancelled,
  state cleared, rematch reset) → fresh START works.
- **FAIL 3:** `PokerRecoveryBanner` (src/ui/poker) rendered in Lobby + OnlineGame poker branch; reads
  `RoomSnapshot.pokerRecovery` ('cancelled'|'frozen'); frozen disables Start. Behavioral render test
  (renderToStaticMarkup) + 360/RTL screenshot verified. EN/UK/DE/AR keys `poker.recovery.*`.
- verify PASS 2858; libc 0; latest migration 0012; game count 7; achievements 52; no version bump.

### Stage 37.7.6 — refund-failure safety + read-only recovery table + Poker rematch (COMPLETE, Unreleased)
- Worked from HEAD `bc84723`. No new migration; no version bump. Real PostgreSQL (Docker): all 3 poker
  DB suites (29 tests) 0 skipped; verify PASS 2846.
- **FAIL 1 — refund result was ignored.** `refundBuyIns` returns boolean (`true`=confirmed/already-terminal,
  `false`=NOT committed, escrow stays `funded`). All start/rematch failure paths now BRANCH on it: only
  `true` sets `pokerMatchCancelled` + public "refunded"; `false` keeps funded, mints NO new matchId, refuses
  START/ACTION/REMATCH, persists+broadcasts an honest **settlement-pending** state. `debitFreshStart` no longer
  treats a `funded` escrow as idempotent-ok — a funded escrow at START is an **orphan**: it refunds first, or
  returns `{ok:false, settlementPending:true}` (START handler → `SETTLEMENT_PENDING`, fail closed). New
  `settlementPending(room)` = bankroll + funded escrow + no gameState; `pokerRecoveryBlocked(room)` = frozen ∨
  pending ∨ economy-unavailable. `retrySettlementPending()` in `cleanupRooms` sweeps + completes the refund once
  after DB recovery, then flips to cancelled lobby.
- **`settlement_pending` is DERIVED — no persisted field/migration.** `serverCore.snapshot()` derives
  `pokerRecovery: 'settlement_pending'`; `RoomSnapshot.pokerRecovery` union grew to include it; redactor still
  leaks no escrow/economy. New ErrorCode `SETTLEMENT_PENDING` + `poker.recovery.settlementPending` (EN/UK/DE/AR).
- **FAIL 2 — read-only recovery table.** `PokerGameScreen` gained `readOnly`; `PokerOnlineGame` sets
  `readOnly=(recovery==='frozen'||'settlement_pending')`, hiding ALL action controls + next-hand, showing a
  paused note. Behavioral render test proves the actor sees no controls + dispatch never fires.
- **FAIL 3 — Poker rematch wired.** `OnlineGame`→`PokerOnlineGame`→`PokerFinished` pass shared `rematchUi`;
  `PokerFinished` renders shared `RematchControls` (online) / local Play Again; suppressed under any recovery;
  new paid match only after prior settles. Behavioral render tests cover online/local/frozen.
- **FAIL 4 — testable seam.** `__setRefundFailure(v)` in `server/pokerEscrow.ts` injects a transient refund
  failure deterministically. Regression: `pokerEscrow.integration.test.ts` (orphan refund-fail→pending→retry→
  fresh, one net debit, old ledger intact, payout once) + `pokerRecovery.integration.test.ts` (START handler:
  SETTLEMENT_PENDING + honest snapshot, no new match; retry→fresh) + `pokerRecoveryUi.test.ts` (FAIL 2/3 UI).
- verify PASS 2846; libc 0; latest migration 0012; game count 7; achievements 52; version 0.4.8 (no bump).

### Stage 37.7.7 — payout-failure recovery + verified rematch lifecycle (COMPLETE, Unreleased)
- Worked from HEAD `e622989`. No new migration; no version bump. Real PostgreSQL (Docker): all poker DB
  suites 0 skipped; verify PASS (stable rerun, **0 worker crashes**).
- **FAIL 1 — payout had no recovery lifecycle.** `payoutStacks` now returns `PayoutResult`
  (`paid`|`already_paid`|`already_refunded`|`retry_pending`|`invalid`), not void. Transient failure →
  `retry_pending` (escrow left `funded`); `already_refunded` → honest cancelled table (never paid). New
  `payoutPending(room)` = bankroll + escrow funded/settling + FINISHED game; `pokerRecoveryBlocked` covers it;
  `snapshot()` derives `pokerRecovery:'payout_pending'` (checked before settlement_pending). Sweep unified into
  `retryPendingSettlements()` (refund for settlement-pending, PAYOUT for payout-pending, exactly once).
  `maybeRecordFinished` broadcasts the payout result; a Ready press while pending broadcasts the honest snapshot
  (no silent reset). Distinguish LIVE (funded+unfinished, untouched) / refund-pending (funded+no game) /
  payout-pending (funded/settling+finished). Test seam `__setPayoutFailure(v)`.
- **FAIL 2 — rematch lifecycle now testable + verified.** Extracted `server/pokerRematch.ts`
  `runBankrollRematch(room, deps)` (DI: debitRematch/refundBuyIns/restartGame + broadcast/persist/advance
  callbacks); `handleRematch` calls it. Real-PG tests: success (fresh matchId, one debit each, broadcast/advance/
  persist, dedup), debit_rejected (previous unsettled → no charge, honest broadcast), restart-fail+refund-fail
  → settlement_pending (not false cancelled) → retry → fresh start different matchId. NOTE: `REMATCH_READY` is
  routed in `server/index.ts` (NOT `wsHandlers.handleClientMessage`), so drive rematch via the helper, not that fn.
- **FAIL 3 — duplicate recovery banner removed.** Banner now owned by `PokerOnlineGame` (active table) +
  `PokerFinished` (finish screen); `OnlineGame` poker branch no longer renders its own. UI test counts exactly one.
- **FAIL 4 — test-count explained.** 37.7.6's `2846` was a flaky forks-pool run with 2 "worker exited
  unexpectedly" crashes (dropped ~17 tallies). Clean baseline at e622989 = **2863 passed | 54 skipped (2917)**;
  after 37.7.7 = **2870 passed | 59 skipped (2929)** (+7 UI passed, +5 DB-gated skipped). Never accept a
  worker-crash run — rerun until 0 crashes.
- New keys `poker.recovery.payoutPending` (EN/UK/DE/AR); `PokerRecoveryStatus`/`RoomSnapshot.pokerRecovery`
  gained `'payout_pending'`. verify PASS 2870/59; libc 0; migration 0012; games 7; achievements 52; v0.4.8.

### Stage 37.7.8 — settlement-before-stats + permanent invalid freeze + real rematch request handler (COMPLETE, Unreleased)
- Worked from HEAD `d100808`. No new migration; no version bump. Real PostgreSQL (Docker): all poker DB suites
  0 skipped (73 poker tests green); verify PASS **2885 passed | 64 skipped (2949)**, 0 worker crashes.
- **FAIL 1 — stats could beat payout.** Old `maybeRecordFinished` ran payout (fire-and-forget) + stats
  (fire-and-forget) in PARALLEL. Extracted `server/pokerFinish.ts`: `settleAndRecordBankrollPokerFinish(room,
  state, deps)` runs payout THEN stats as ONE serialized flow under `withRoomLock`; `recordConfirmedPokerStats`
  (human-only gate + `pokerFinishSignature` dedup + seatUsers) records ONLY on `paid`/`already_paid`.
  `retry_pending`→stats deferred to the sweep; `already_refunded`→cancel table, no stats; `invalid`→freeze, no
  stats. Bankroll poker returns BEFORE the generic pre-payout stats block (which stays for the other 6 games +
  non-bankroll poker; keeps `gt==='poker'`/`recordFinishedPokerGame`/`pokerFinishSignature` strings in index.ts
  so pokerStatsWiring test passes). `retryPendingSettlements` payout branch now also uses settle+record (a
  retry that finally pays out records stats).
- **FAIL 2 — `invalid` is PERMANENT, not transient.** `freezeRoomForOperator(room, reason)` sets `pokerFrozen`
  (logs room code + safe reason ONCE). `payoutPending`/`settlementPending` now return **false** when
  `room.pokerFrozen` → sweep never re-attempts the impossible payout (no 45s spam). `deleteRoomWithSettlement`
  keeps a frozen room (no auto pay/refund/purge). Frozen already blocks START/ACTION (wsHandlers) + REMATCH
  (`pokerRecoveryBlocked`); snapshot exposes only public `frozen`; survives serialize/restore.
- **FAIL 3 — real request handler extracted.** `server/pokerRematch.ts` `handleRematchRequest(session, decline,
  deps)`; `handleRematch` in index.ts just wires real deps. Spy tests: seated-human auth (spectator/AI/unknown
  no-op), first-ready progress, last-ready → one `runBankrollRematch` under lock, no-double-restart re-check,
  decline, recovery-blocked → honest broadcast. Real-PG: READY → genuine new paid match (one debit/seat).
- **FAIL 4 — seam reset.** `afterEach` resets `__setRefundFailure(false)`+`__setPayoutFailure(false)` in every
  suite using them (pokerEscrow/pokerRecovery/pokerRematch.lifecycle/pokerFinish/pokerRematchRequest).
- New files: `server/pokerFinish.ts`, tests `pokerFinish.integration.test.ts` (FAIL1, DB), `pokerFrozenInvalid.test.ts`
  (FAIL2, pure), `pokerRematchRequest.test.ts` (FAIL3, spies + 1 DB). No i18n/schema change. libc 0; migration 0012;
  games 7; achievements 52; v0.4.8.

### Stage 37.7.9 — finish/rematch correctness hardening (COMPLETE, Unreleased)
- Worked from HEAD `c19d823`. No new migration (pokerStatsPending is a persisted room-JSON field, not a schema
  change); no version bump. Real PostgreSQL (Docker): all poker suites 0 skipped (**220 poker tests green**);
  verify PASS **2894 passed | 67 skipped (2961)**, 0 worker crashes (rerun; first run had 5 flaky forks crashes).
  3 FAILs reproduced RED first, then fixed.
- **FAIL 1 — same-room same-outcome stats collision.** `games.game_key` was content-only (room+winner+hands+winners)
  → two identical-outcome paid matches/rematches collided, 2nd silently dropped. FIX: `gameKey(roomCode, summary,
  matchId?)` → `sha256('poker|match|<matchId>')` for bankroll (stable escrow matchId; hash only, never exposed);
  content fallback for non-bankroll. `recordFinishedPokerGame(...,matchId?)`; `recordConfirmedPokerStats` uses
  `room.pokerEscrow.matchId` for BOTH the durable key and the in-memory marker.
- **FAIL 2 — transient stats failure after paid lost forever.** Escrow already `settled` → payoutPending false →
  sweep never revisited. FIX: `recordConfirmedPokerStats`→ 4-way `StatsResult` (recorded/already_exists/skipped/
  failed); a `failed` write after paid sets **persisted `room.pokerStatsPending`** (serialize/restore). New
  `statsPending(room)` predicate feeds `pokerRecoveryBlocked` (blocks new paid rematch, NEVER re-pays) + derived
  public `pokerRecovery:'stats_pending'` (money out → not payout_pending; no leak). `retryPendingSettlements`
  stats-pending branch retries ONLY the stats write until resolved → clears flag; `deleteRoomWithSettlement`
  flushes owed stats before purge. Durable `game_key` = exactly-once even with a fresh marker. i18n key
  `poker.recovery.statsPending` ×4 + banner + PokerOnlineGame blocked + CSS.
- **FAIL 3 — queued-rematch TOCTOU.** `handleRematchRequest` checked readiness/recovery before `withRoomLock`,
  re-checked only `isRoomFinished` inside. FIX: re-validate UNDER the lock — finished + `!pokerRecoveryBlocked`
  + `allHumansReady`; a decline/disconnect/recovery-change while queued aborts `runRematch` (no new debit) with an
  honest broadcast; two queued last-Ready → lifecycle at most once.
- New files: `server/pokerFinish.ts` (StatsResult), tests `pokerStatsIdentity.integration.test.ts`,
  `pokerStatsPending.test.ts` (pure), `pokerStatsPending.integration.test.ts`, extended `pokerRematchRequest.test.ts`
  (deferred-lock TOCTOU). Updated `pokerFinish.integration.test.ts` to the `.stats` contract. libc 0; migration 0012;
  games 7; achievements 52; v0.4.8. HEAD after commit: see git log (Stage 37.7.9).

### Stage 37.7.10 — paid-finish recovery + teardown correctness (COMPLETE, Unreleased)
- Worked from HEAD `894ad6e`. No new migration; no version bump. Real PostgreSQL (Docker): all poker suites 0 skipped
  (**238 poker tests green**); verify PASS **2902 passed | 77 skipped** on the STABLE rerun (first run had 9 flaky
  forks worker-crashes — NOT a PASS; rerun 0 crashes, E2E PASS). All 3 FAILs reproduced RED first.
- **FAIL 1 — bootstrap wiped a restored PAID finish.** index.ts recovery pass (d) treated any non-funded/settling
  escrow (INCLUDING `settled`) as a refund → `pokerMatchCancelled`+gameState=null → stats lost; crash-window
  (persisted `settling` + durable payout) also mis-cancelled after reconcile→settled. FIX: new `server/pokerBootstrap.ts`
  `classifyBootstrapRecovery(room, isFinished)` (pure) + `applyBootstrapRecovery`; index.ts pass (d) uses them.
  `settled`+finished → `paid_finish` (keep state; index sets `pokerStatsPending` → sweep finalizes stats idempotently,
  NO re-payout); `cancelled` only for refunded/absent escrow. `payout_pending`/`live`/`frozen` distinguished.
- **FAIL 2 — teardown raw payout→purge bypass.** `deleteRoomWithSettlement` ran raw `payoutStacks`→purge (no stats).
  FIX: `server/pokerFinish.ts` `settleRoomForDeletion(room, deps)` runs the SAME `settleAndRecordBankrollPokerFinish`
  for a finished match; purges ONLY when escrow terminal + not frozen + no owed stats; transient `failed` → `keep`
  (persist, retry, payout never repeated). Delete guard now also enters the lock for any finished bankroll game.
- **FAIL 3 — stats attribution from current members lost after LEAVE.** `handleLeave` empties members BEFORE teardown
  → `recordConfirmedPokerStats` saw <2 humans → `skipped` (cleared owed flag). FIX: for a bankroll room it derives
  `seatUsers` + participant policy from IMMUTABLE `pokerEscrow.seats` (seat→userId, ≥2, no bots by construction) and
  identity from escrow `matchId`; missing/malformed escrow → `failed` (retryable), never silent `skipped`. Non-bankroll
  keeps the membership fallback. Also: paid branch computes stats + sets final recovery flag BEFORE the single
  broadcast (no rematch-enabled flicker).
- New files: `server/pokerBootstrap.ts`; tests `pokerBootstrap.test.ts` (pure), `pokerBootstrapRecovery.integration.test.ts`,
  `pokerTeardown.integration.test.ts`, `pokerStatsAttribution.integration.test.ts`. No i18n/schema change; `pokerStatsPending`
  already persisted (37.7.9). libc 0; migration 0012; games 7; achievements 52; v0.4.8.
- **CORRECTION (made in 37.7.11):** that stage's `pokerBootstrapRecovery.integration.test.ts` did NOT drive the production
  bootstrap path — it re-created the reconcile→classify→apply sequence inside a local `recover()` helper. That is why it
  missed the early `rescheduleAdvance` in the restore loop and the `settled`+unfinished misclassification.

### Stage 37.7.11 — fail-closed recovery of incoherent paid matches (COMPLETE, Unreleased)
- Worked from HEAD `d5af053`. No new migration; no version bump. Real PostgreSQL (Docker): all poker suites 0 skipped.
  Both FAILs reproduced RED first (9 failing probes against the unpatched code).
- **FAIL 1 — already-paid but UNFINISHED room resumed as `live`.** `classifyBootstrapRecovery` returned `live` for a
  `settled` escrow + unfinished state (crash window: finish → payout commits → room JSON still pre-finish → crash →
  `reconcileEscrow` promotes settling→settled). FIX: new classification **`incoherent_paid`** → clear timers + **permanent
  `pokerFrozen`** (logged once, safe reason), state kept as evidence, NOT `pokerMatchCancelled`. Blocks START/ACTION/REMATCH,
  excluded from every sweep predicate, `hasUnsettledEscrow` true (never purged), survives restore, public snapshot only
  `frozen`. Restore loop now defers the advance for **every** bankroll room via pure `shouldDeferBootstrapAdvance(room)`
  (previously only `hasUnsettledEscrow`), so nothing advances before classification. `settleRoomForDeletion` keeps a frozen
  room and freezes+keeps a settled-but-unfinished one; `deleteRoomWithSettlement`'s sync fast-path guard widened from
  "finished game" to **any carried game state**.
- **FAIL 2 — a settled payout skipped structural validation before stats.** `payoutStacks` short-circuited `settled` →
  `already_paid` with no checks, and the stats recorder only checked escrow-exists/≥2 seats/matchId/non-empty userIds.
  FIX: new **`server/pokerParticipants.ts` `validatePaidMatchParticipants(escrow, state)`** — the ONE strict validator
  (matchId, safe buyIn, 2–6 seats, in-range/unique seats, unique accounts, `amount===buyIn`, playerCount vs players vs
  stacks, exact escrow-seat == player-seat set, no `ai` seat, participant winner). `validatePayoutConservation` delegates
  its structural half to it; `recordConfirmedPokerStats` builds `seatUsers` from it; `payoutStacks` validates a `settled`
  escrow before returning `already_paid`. New **`StatsResult: 'invalid'`** = permanent (freeze, owed flag kept, no write,
  no retry), distinct from transient `failed` / durable `already_exists` / policy `skipped`; handled in
  `settleAndRecordBankrollPokerFinish` and the index stats sweep. NOTE: 37.7.10's malformed-escrow cases that returned
  `failed` now return `invalid` (still never `skipped`).
- **Production orchestration seam:** `server/pokerBootstrap.ts` **`recoverRestoredBankrollRoom(room, deps)`** (reconcile →
  classify → apply/persist/advance) is called by `server/index.ts` pass (d) under `withRoomLock` AND by the integration
  suite — tests can no longer re-implement the branching.
- Synthetic payout fixtures in older suites (`{stacksBySeat}` only) were given real player lists — the strict validator
  now checks the STATE side too. New file `server/pokerParticipants.ts`; new test `pokerParticipants.test.ts` (20-case
  malformed matrix); extended `pokerBootstrap.test.ts`, `pokerBootstrapRecovery.integration.test.ts` (production helper +
  incoherent-paid case), `pokerTeardown.integration.test.ts` (incoherent + structurally-invalid teardown).
  libc 0; migration 0012; games 7; achievements 52; v0.4.8.

### Stage 37.7.12 — durable gameState ↔ escrow-generation binding (COMPLETE, Unreleased)
- Worked from HEAD `1d6e21f`. No new migration (reuses the room JSON), no version bump, other 6 games untouched.
  Both FAILs reproduced RED first on the unpatched code.
- **RED proof (FAIL 1).** Real-PG probe: settle M0 → keep its finished state → durable debit M1 (as a rematch) →
  persist the crash snapshot (escrow M1 + M0's state) → production bootstrap/reconcile/sweep ⇒
  `recovery=payout_pending`, **`table_payout` rows for M1 = 1**, `refund` rows for M1 = 0, `games` = 2 (M0's result
  recorded a second time under M1's identity). Root cause: `performDebit` swaps `room.pokerEscrow` to M1 BEFORE the
  DB debit resolves and long before `restartGame`, and the socket close handler persists WITHOUT the room lock.
- **FIX.** Server-only persisted **`ServerRoom.pokerGameMatchId`** + new **`server/pokerBinding.ts`**
  (`escrowGameBinding` → `not_bankroll|no_game|no_escrow|bound|unbound|unknown`, `gameBoundToEscrow`,
  `bindGameToEscrow` — only for a **funded** escrow with a state, `clearGameBinding`, `resolveUnboundEscrowGame`).
  Bound at exactly 2 sites: `wsHandlers` START and `runBankrollRematch`, each AFTER a successful debit AND a
  successful start/restart. Cleared with the state everywhere. Serialized/restored (non-empty string only); NEVER in
  `RoomSnapshot`/`RoomSummary`/messages; never logged. **The room lock is not a substitute** — it serializes inside
  one process; the binding survives the crash boundary.
- **Gate `pokerGameMatchId === pokerEscrow.matchId` added to:** `payoutPending`, `settleAndRecordBankrollPokerFinish`
  (new `FinishResult` value **`unbound_state`**, no wallet touched), `recordConfirmedPokerStats` (→ `invalid`),
  `classifyBootstrapRecovery`, `settleRoomForDeletion`, and bootstrap **`activeMatchIds`** (an unbound durable debit is
  deliberately NOT active → the orphan scan refunds it once instead of protecting it).
- **Unbound lifecycle:** new `unboundEscrowGame(room)` (in `pokerRecoveryBlocked` → no timers/actions/rematch) +
  `resolveUnboundEscrowGame` (drop stale state+binding, clear timers, idempotent `refundBuyIns` → `refunded` ⇒
  `pokerMatchCancelled` honest lobby, or `settlement_pending` ⇒ funded escrow + no state, retried by the sweep, never
  purged). Callers: `recoverRestoredBankrollRoom` (classification **`unbound_debit`**), `retryPendingSettlements`,
  `settleRoomForDeletion` (`purge` only after a CONFIRMED refund).
- **Fail-closed:** **`unknown_binding`** (legacy save: state + live escrow, no marker) → **frozen**, generation never
  guessed; `settled` + `unbound` → frozen; a `pending` escrow surviving reconcile → `cancelled` (nothing charged).
- **Six crash windows all green** (`src/net/pokerRematchCrash.integration.test.ts`, real PG): pending-uncommitted →
  0/0/0; pending-committed → 1 refund, 0 payout, 0 stats; funded + old state → 1 refund, balances back to pre-rematch,
  then a fresh **M2 starts and finishes normally**; bound live state → `live`; bound finished state → payout+stats
  exactly once; missing binding → frozen, nothing written. M0's payout/stats never duplicated.
- **FAIL 2 — strict FINISHED paid-state validation.** `validatePaidMatchParticipants` tightened (`stacksBySeat.length`
  **exactly** `playerCount`; POSITIVE `type === 'human'` instead of `!== 'ai'`, which let `undefined`/`'bot'`/unknown
  through; unique non-empty player ids) and new **`validateFinishedPaidMatch`** adds the finished-only invariants
  (`phase === 'game_finished'`, exactly one participant `winnerSeat`, winner stack == Σ buy-ins, all other stacks 0).
  Both `validatePayoutConservation` and `recordConfirmedPokerStats` delegate to it → payout and stats can never
  disagree; the layer split keeps live gameplay validation untouched. Every malformed shape ⇒ `invalid`: no payout,
  no stats/games/game_players/user_stats row, permanent freeze, no repeat payout/refund, teardown `keep`.
- New files: `server/pokerBinding.ts`, `src/net/pokerBinding.test.ts` (pure binding/classification/privacy matrix),
  `src/net/pokerRematchCrash.integration.test.ts` (real-PG crash windows). Extended: `pokerBootstrap.test.ts`,
  `pokerDurableParse.test.ts`, `pokerEscrowHardening.test.ts`, `pokerFinish/Recovery/Teardown/StatsAttribution/
  StatsPending/Escrow*.integration` suites, `pokerRematch.lifecycle.test.ts`, `pokerRematchRequest.test.ts`.
- **Gates:** real Docker PostgreSQL — **29 poker suites / 267 tests, 0 skipped**; `npm run verify` run twice stably
  (**288 files / 3040 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check` clean; libc 0; no package/lock
  drift; migration stays **0012**; v0.4.8; games 7; achievements 52.
- **CORRECTED by 37.7.13:** the claim "unknown binding freezes without payout/refund" did NOT hold in production —
  the startup orphan scan ran BEFORE classification and refunded such a room first.

### Stage 37.7.13 — bootstrap settlement ordering + ambiguous pending recovery (COMPLETE, Unreleased)
- Worked from HEAD `5c7b535`. No new migration (room JSON only), no version bump, other 6 games untouched.
  Both FAILs reproduced RED first (a temporary probe replaying the OLD index.ts ordering verbatim).
- **RED (FAIL 1).** Legacy room = live poker state + funded durable escrow + NO `pokerGameMatchId`. Old
  `server/index.ts` order: reconcile → `activeMatchIds` from a room SHAPE test (funded|settling + gameState +
  `gameBoundToEscrow`) → `reconcileOrphanedDebits` → classify/apply. `unknown` binding fails the shape test ⇒ NOT
  protected ⇒ the global scan refunded it (**`table_cancel_refund` = 2**) seconds before recovery froze it ⇒ room
  `funded` + `pokerFrozen` in memory while the DB says refunded. 37.7.12's test missed it (it drove only the per-room
  helper, never the global scan).
- **RED (FAIL 2).** A PARTIAL durable debit (one seat's ledger row deleted) survives reconcile as `pending`;
  `classifyBootstrapRecovery` mapped `pending` → **`cancelled`**, wiping gameState + binding and setting
  `pokerMatchCancelled` while the durable outcome was UNKNOWN.
- **FIX 1 — one shared pipeline.** `server/pokerBootstrap.ts` **`runBootstrapEconomyRecovery(rooms, deps)`**: reconcile
  (keeping the explicit outcome) → classify → **`settlementProtectedMatchId(room, recovery, reconcile)`** → orphan scan
  → corrupt-room pass → apply (`recoverRestoredBankrollRoom(room, deps, reconciled)` reuses the SAME reconciliation).
  `server/index.ts` and `pokerBootstrapOrdering.integration.test.ts` both call it — a test can no longer skip the scan.
  PROTECTED = live / payout_pending / paid_finish / incoherent_paid / unknown_binding / recovery_pending /
  corrupt_debit / frozen + any `pending`|`settling` escrow or `retry_pending`|`corrupt_partial` reconciliation (even
  with NO gameState). NOT protected = `unbound_debit` (explicitly stale → failed-start refund once), resolved escrow,
  plain funded orphan with no game.
- **FIX 2 — explicit reconciliation result.** `reconcileEscrow` now returns **`EscrowReconcileResult`** =
  `noop|funded|settled|cancelled|proven_uncommitted|retry_pending|corrupt_partial` (was `void`). New classifications
  **`recovery_pending`** (unproven → keep state+binding+escrow, clear timers only, NOT cancelled, NOT frozen, retried)
  and **`corrupt_debit`** (partial debit → permanent freeze). `cancelled` now needs durable proof (a `cancelled` escrow
  or `proven_uncommitted`). New predicate **`escrowUnresolved(room)`** → in `pokerRecoveryBlocked`, guards
  `rescheduleAdvance` + `ACTION_REQUEST` (`SETTLEMENT_PENDING`); teardown returns `keep` (never purge/settle) and
  freezes `corrupt_partial`; `snapshot` reports the opaque `settlement_pending`. Test seam `__setReconcileFailure`.
- **Regression matrix** (`src/net/pokerBootstrapOrdering.integration.test.ts`, real PG, full pipeline): A unknown
  binding → protected, frozen, 0 refund/payout/stats, balances still debited, no settlement row, teardown keep, WS
  START/ACTION rejected, repeat boot idempotent, freeze logged once, snapshot leak-free; B explicit unbound → refunded
  exactly once, old state never a paid finish, repeat boot idempotent; C bound live → protected, resumes once;
  D transient pending → nothing cleared/declared/settled, protected, no advance, actions rejected, teardown keep, then
  the retry restores it `live`; E proven zero debit → the ONLY path to `cancelled`; F partial debit → frozen,
  0 settlement, idempotent; G ordering spies → the scan runs ONCE, AFTER classification, with exactly
  {bound, unknown, unproven} and NOT the unbound match; only the classified live match advances.
- **Test-suite isolation (pre-existing flake, now fixed).** `reconcileOrphanedDebits` is cluster-wide, so one
  integration FILE's scan refunded another concurrently-running file's in-flight match — reproduced on the 37.7.12
  baseline (1 failure in 6 poker runs). New `src/net/pokerDbSuite.testutil.ts`: `withPokerDbSuiteLock(beforeAll,
  afterAll)` (Postgres ADVISORY lock on a RESERVED connection → serializes across vitest workers, self-releasing) added
  to all 13 poker DB files, + `scopedOrphanScan` (protects every match the suite doesn't own). `pokerRematchCrash`'s
  hand-rolled activeMatchIds rule replaced by the production `settlementProtectedMatchId`.
- **Gates:** real Docker PostgreSQL — **30 poker suites / 275 tests, 0 skipped, 8/8 clean consecutive runs**;
  `npm run verify` twice stably (**289 files / 3048 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check`
  clean; libc 0; no package/lock drift; migration stays **0012**; v0.4.8; games 7; achievements 52.
- **CORRECTED by 37.7.14:** "retried on the next sweep/restart" was only true for RESTART — the periodic sweep never
  reconciled an unresolved escrow, so such a room stayed blocked for the life of the process.

### Stage 37.7.14 — runtime recovery sweep + settlement precedence + corrupt durable freeze (COMPLETE, Unreleased)
- Worked from HEAD `e87f27d`. No new migration, no version bump, other 6 games untouched. All 5 RED probes reproduced
  first by replaying the production sweep/bootstrap wiring verbatim.
- **RED evidence.** (1) bound `pending` after a transient boot failure: sweep branch = **`no_branch`**, escrow stays
  `pending`, room unplayable until restart. (2) `pending` + UNBOUND: sweep branch = `unbound` → `gameState = null`,
  `binding = undefined`, escrow STILL `pending` (refund refused) — evidence destroyed with nothing refunded.
  (3) `pending` + committed payout → `reconcileEscrow` returned **`funded`** (must be `settled`). (4) `pending` +
  committed `cancel_refund` → returned **`funded`** (must be `cancelled`). (5) bound funded room + malformed durable
  `poker_matches` row → `recovery = live`, `advanced = [room]`, `frozen = undefined`.
- **FIX 1 — `runRoomRecoverySweep(room, deps)`** in `server/pokerBootstrap.ts`, used by `server/index.ts` AND the tests.
  Under `withRoomLock`: frozen → no-op; escrow not transient → idle; else reconcile → `classifyBootstrapRecovery` →
  shared apply. Returns `{reconciled, recovery, changed}`; `changed=false` while unproven (no mutation, no 45s log
  spam). Entry guard is `escrowUnresolved(room)`, tested FIRST in `retryPendingSettlements` — reconciliation has
  PRECEDENCE over unbound/refund/payout/stats routing. `unboundEscrowGame` and `payoutPending` narrowed to **`funded`
  only**. A revived room stops matching once resolved ⇒ `rescheduleAdvance` fires exactly once.
- **FIX 2 — settlement precedence in `reconcileEscrow`.** A durable settlement row now wins for EVERY transient status:
  `payout` → `settled`, `cancel_refund` → `cancelled`; only with no row does the buy-in ledger decide (full → funded,
  zero → proven_uncommitted, partial → corrupt_partial; settling+no row → funded).
- **FIX 3 — corrupt DURABLE match freezes its room.** `reconcileOrphanedDebits` gained **`corruptRoomCodes`** (room
  codes only) and `runBootstrapEconomyRecovery` step (e2) freezes those rooms BEFORE apply (classification then
  short-circuits to `frozen`). Distinct from `pokerEscrowCorrupt` (malformed room JSON) — this is a VALID room escrow
  with a malformed `poker_matches` row. No advance/refund/payout/stats/purge; all evidence kept; log once; snapshot
  `frozen`. `BootstrapEconomyReport.corruptDurableRooms` exposes it to tests only.
- **New tests:** `src/net/pokerRuntimeSweep.integration.test.ts` (10 real-PG cases through BOTH production entry
  points — incl. non-regression for live/payout_pending/stats_pending/unbound and for non-poker + LOCAL poker) and a
  pure `runRoomRecoverySweep` precedence/guard matrix in `pokerBootstrap.test.ts`. The suite lock now covers **14**
  poker DB files.
- **Gates:** real Docker PostgreSQL — **31 poker suites / 291 tests, 0 skipped** (6/6 clean consecutive runs measured
  at 285, before the 6 pure `runRoomRecoverySweep` guard tests were added; re-confirmed green at 291);
  `npm run verify` twice stably (**290 files / 3064 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check`
  clean; libc 0; no package/lock drift; migration stays **0012**; v0.4.8; games 7; achievements 52.
- **CORRECTED by 37.7.15:** corrupt-durable association was roomCode-only (froze healthy rooms that reused a 4-char
  code); bootstrap checked only that a durable row PARSED, not that it OWNED the escrow; and "operator log never
  contains a matchId" was false for five economy log lines.

### Stage 37.7.15 — exact durable ownership + collision-safe corrupt handling + secret-free logs (COMPLETE, Unreleased)
- Worked from HEAD `5bcbde6`/`ec1f539`. No new migration, no version bump, other 6 games untouched. All 3 FAILs
  reproduced RED first against the production pipeline.
- **RED.** (1) stale corrupt record for code `RQ1A` + a brand-new healthy table reusing it → `recovery = frozen`,
  `advanced = []` (permanent false-positive DoS). (2) deleted `poker_matches` row → `live`; row with another buyIn +
  swapped accounts → `live`; `pending` room whose buy-in ledger COUNT was right but one row moved to another account →
  `reconciled = funded` → `live`. (3) captured `[Poker] orphaned match corr-… is CORRUPT` and
  `[Poker] crash-recovery refund for orphaned match 2a1d0137-…`.
- **FIX 2 (ownership).** New `matchDurableEvidence(matchId)` (parsed durable row + EVERY `table_buy_in` row with
  userId/delta/idempotencyKey/roomCode + settlement) and PURE `server/pokerDurableOwnership.ts`
  `validateDurableOwnership` → `settled_payout|settled_refund|exact_funded|proven_uncommitted|missing_durable|
  corrupt_durable|metadata_mismatch|ledger_partial|ledger_mismatch`. Requires the row to exist/parse/match
  roomCode+buyIn+canonical seats AND exactly one correct buy-in row per participant (delta, roomCode, shared
  `buyInIdempotencyKey`, no extras). New `resolveEscrowEvidence(room)` covers pending/settling **and funded** and is
  injected by `bootstrapRecoveryDeps`; `reconcileEscrow` keeps the transient-only scope for teardown.
  `EscrowReconcileResult` +4 values, `isCorruptEvidence()` → the ONE `corrupt_debit` classification. `proven_uncommitted`
  drops only a PENDING escrow; a funded one with no trace is `missing_durable`.
- **FIX 1 (collision).** `reconcileOrphanedDebits` → `corruptRefs: {matchId, roomCode, reasonCode}[]` (internal only);
  step (e2) freezes by **matchId**, roomCode is audit context. `pokerEscrowCorrupt` keeps its roomCode path.
- **FIX 3 (logs).** All five poker economy logs → `room <code>: <bounded reason>`; regression test spies on the REAL
  console across scan/refund/invalid-payout/repeat-bootstrap.
- **New tests:** `pokerDurableOwnership.integration.test.ts` (10 real-PG cases incl. the full 12-point matrix) and
  `pokerDurableOwnership.test.ts` (7 pure contract cases). Suite lock now covers **15** poker DB files.
- **Gates:** real Docker PostgreSQL — **32 poker suites / 308 tests, 0 skipped, 6/6 clean consecutive runs**;
  `npm run verify` twice stably (**292 files / 3081 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check`
  clean; libc 0; no package/lock drift; migration stays **0012**; v0.4.8; games 7; achievements 52.
- **CORRECTED by 37.7.16:** the settlement row was checked FIRST and RETURNED, so it bypassed structural ownership
  entirely; `settled`/`cancelled` escrows were never validated at bootstrap; the proof ran at recovery but NOT
  atomically inside the payout/refund transaction; and the evidence loader composed three READ COMMITTED snapshots.

### Stage 37.7.16 — terminal settlement integrity + settlement-time guard + consistent snapshot (COMPLETE, Unreleased)
- Worked from HEAD `e2a03e8`. No new migration, no version bump, other 6 games untouched. All 4 FAILs reproduced RED.
- **RED.** (1) `settled` + payout row + finished state + DELETED `poker_matches` → `paid_finish` AND
  `recordConfirmedPokerStats` = **`recorded`** (a real games row attributed from the room escrow alone); `cancelled` +
  refund row + corrupt row → `cancelled` with the game state CLEARED. (2) room says `settled` with NO DB settlement →
  `paid_finish`; room says `cancelled` while the DB says PAYOUT → `cancelled` + state cleared. (3) deleting
  `poker_matches` after START then finishing → `paid`, 1 payout row, 1 settlement row. (4) replaying the loader's three
  statements around an atomic debit observed `{matchRowExists:false, buyIns:2}` → would be `missing_durable`.
- **FIX 1 — combined model.** `validateDurableOwnership` → `{ financial, structure }`, computed INDEPENDENTLY;
  `resolveEscrowEvidence` requires BOTH (`exact`+payout→settled, `exact`+refund→cancelled, `exact`→funded; anything
  else → the matching permanent value; `proven_uncommitted` WITH a settlement row → `corrupt_durable`).
  `recordConfirmedPokerStats` also refuses outright for a FROZEN bankroll room.
- **FIX 2 — terminal claims.** Bootstrap evidence filter → **`claimsEconomyMatch`** (escrow of ANY status / gameState /
  binding / owed stats); `resolveEscrowEvidence` covers terminal escrows; new **`terminal_unconfirmed`** and
  **`terminal_conflict`** (both in `isCorruptEvidence`); `settlementProtectedMatchId` protects corrupt-evidence rooms
  BEFORE its terminal early-return so an unconfirmed `settled` room isn't orphan-refunded before being frozen.
- **FIX 3 — atomic guard.** New `settleMatchWithOwnershipTx` (lock `poker_matches` FOR UPDATE → read ledger from the
  same snapshot → require `exact` → claim the settlement gate → mutate wallets); typed `DurableOwnershipError` rolls
  the whole transaction back. `payoutStacks` uses it (and re-proves before `already_paid`); `refundBuyIns` split into
  **`refundBuyInsResult`** (`resolved|retry_pending|invalid`) + a boolean wrapper; `settleRoomForDeletion` freezes on
  `invalid`.
- **FIX 4 — one snapshot.** `matchDurableEvidence` reads all three relations in ONE `REPEATABLE READ` read-only
  transaction (shared `readEvidence` with the guard). Test seam **`__setEvidenceReadGap`** awaited BETWEEN reads.
- **New tests:** `pokerSettlementIntegrity.integration.test.ts` (11 real-PG cases: A–H, guard 1–6, replays 7–10, the
  deterministic snapshot test, transient + non-poker/local non-regression); `pokerDurableOwnership.test.ts` rewritten
  for the two-axis contract (its old "settlement outranks everything" case had pinned the DEFECT). Suite lock covers
  **16** poker DB files.
- **Gates:** real Docker PostgreSQL — **34 poker suites / 319 tests, 0 skipped, 6/6 clean consecutive runs**;
  `npm run verify` twice stably (**293 files / 3092 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check`
  clean; libc 0; no package/lock drift; migration stays **0012**; v0.4.8; games 7; achievements 52.
- **CORRECTED by 37.7.17:** the atomic guard covered only the ROOM payout/refund — the GLOBAL orphan refund and
  `reconcileCorruptRoom` still used the unguarded `settleMatchTx`; escrowless claims were cancelled unconditionally;
  and the terminal `settled`/`cancelled` refund fast path answered `resolved` with no DB proof.

### Stage 37.7.17 — guarded orphan settlement + escrowless recovery claims (COMPLETE, Unreleased)
- Worked from HEAD `adf4cce`. No new migration, no version bump, other 6 games untouched. All 3 FAILs reproduced RED.
- **RED.** (1) an orphan missing ONE seat's buy-in row → `refunded: true`, 2 refund rows, the never-debited account back
  at **1,000,000 (minted chips)**, settlement = 1; same for an empty ledger and a wrong-account debit. (2) escrowless
  room + live state + binding → `cancelled` with state AND binding CLEARED, under a transient scan failure, under a
  durable PAYOUT, and with no binding at all. (3) `refundBuyInsResult` = `resolved` with 0 DB settlements.
- **FIX 1 — one guarded contract.** `refundDurableMatch` → `settleMatchWithOwnershipTx` (parsed record = EXPECTED
  metadata) returning `RefundResult`; `reconcileOrphanedDebits` counts only `resolved`, routes `invalid` to
  `corruptRefs` and adds a **`retryable`** array; `reconcileCorruptRoom` requires `resolved`. **`settleMatchTx` deleted**
  — no poker settlement API exists without an ownership proof.
- **FIX 2 — escrowless state machine.** `resolveEscrowlessClaim` (validates the durable record against ITSELF) →
  `cancelled` | `proven_uncommitted` | **`escrowless_unknown`** (no binding, or durable PAYOUT → frozen) |
  **`escrowless_unresolved`** (exact+unsettled → inert) | corrupt values | `retry_pending`. `classifyBootstrapRecovery`
  no longer maps `!esc` to `cancelled`. New predicate **`escrowlessClaim`** → `pokerRecoveryBlocked`, advance guard,
  ACTION guard, public `settlement_pending`, and `settleRoomForDeletion` keeps (never purges) such a room.
  Bootstrap step **(e3)** cancels an escrowless claim ONLY if its matchId is in the scan's confirmed `orphanRefunded`;
  step **(e4)** freezes an unprovable claim with no game state (owed stats without escrow).
- **FIX 3 — terminal fast path.** `refundBuyInsResult`'s terminal branch routes through `resolveEscrowEvidence`:
  transient → `retry_pending`, corrupt → `invalid` (teardown freezes + keeps), only DB-confirmed → `resolved`.
- **New tests:** `pokerGuardedSettlement.integration.test.ts` (8 real-PG tests). Updated: the pure `cancelled`-needs-
  proof matrix in `pokerBootstrap.test.ts` and 37.7.16's replay case 10 (a terminal claim over corrupt evidence is now
  `invalid`, not `resolved`). Suite lock covers **17** poker DB files.
- **Gates:** real Docker PostgreSQL — **35 poker suites / 327 tests, 0 skipped, 6/6 clean consecutive runs**;
  `npm run verify` twice stably (**294 files / 3100 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check`
  clean; libc 0; no package/lock drift; migration stays **0012**; v0.4.8; games 7; achievements 52.
- NOTE: the shared test Postgres accumulates rows when a run fails mid-test; truncate the poker/games/users tables
  before trusting a count-based assertion.

### Stage 37.7.18 — settlement outcome integrity + runtime orphan recovery (COMPLETE, Unreleased)
- Worked from HEAD `21d6d06`. No new migration, no version bump, other 6 games untouched. All 3 FAILs reproduced RED.
- **CORRECTS 37.7.17:** `resolved` mixed a real refund with `already_paid`; `reconcileCorruptRoom` auto-refunded by
  reusable roomCode; the global orphan scan ran only at bootstrap (transient failures needed a RESTART).
- **RED.** (1) a durably PAID match answered `resolved`, and the deterministic scan race put its matchId in
  `scan.refunded` while the settlement row said `payout` with 0 refund rows. (2) `reconcileCorruptRoom` = `true` with a
  `cancel_refund` settlement + 2 refund rows for a match it could not own. (3) after a transient guarded-refund failure
  the orphan stayed debited (995 000) and no runtime coordinator existed.
- **FIX 1.** `RefundResult` = `confirmed_refund | already_paid | nothing_to_refund | retry_pending | invalid` (both
  `refundBuyInsResult` and `refundDurableMatch`); scan reports `refunded` / `alreadyPaid` / `corrupt`+`corruptRefs` /
  `retryable`. Boolean `refundBuyIns` DELETED; `resolveUnboundEscrowGame` gained `paid_conflict` → freeze; the
  settlementPending sweep, `debitFreshStart`, rematch/failed-start and teardown all require `confirmed_refund`.
- **FIX 2.** `reconcileCorruptRoom` never settles by roomCode (freeze if any unsettled match names it; the flag clears
  only when none does), and `reconcileOrphanedDebits(protectedMatchIds, protectedRoomCodes)` fail-closed protects those
  codes in BOTH passes before the scan.
- **FIX 3.** `runRuntimeEconomyRecovery` + `runtimeEconomyRecovery()` on the cleanup interval, SINGLE-FLIGHT (shared with
  bootstrap). Protection-only classification for healthy rooms → no timer/advance re-arm on a tick.
- **New tests:** `pokerSettlementOutcomes.integration.test.ts` (6 real-PG tests). Migrated older suites to the precise
  outcomes; replaced 37.7.17's unsafe "exact orphan refunds via reconcileCorruptRoom" expectation. Suite lock: **18**
  poker DB files.
- **Gates:** real Docker PostgreSQL — **36 poker suites / 333 tests, 0 skipped, 6/6 clean consecutive runs**;
  `npm run verify` twice stably (**295 files / 3106 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check`
  clean; libc 0; no package/lock drift; migration stays **0012**; v0.4.8; games 7; achievements 52.
- **CORRECTED by 37.7.19:** "all production callers distinguish the outcome" was false — the failed-start,
  seat-divergence, rematch and runtime-unbound paths still collapsed `RefundResult` into a boolean and lost
  `already_paid`/`invalid`.

### Stage 37.7.19 — paid-conflict closure + terminal proof + debit/scan serialization (COMPLETE, Unreleased)
- Worked from HEAD `3adb9dc`. No new migration, no version bump, other 6 games untouched. All 3 FAILs reproduced RED.
- **RED.** (1) a funded room whose match was durably PAID answered `settlement_pending` while the escrow had already
  become `settled`; the retried START minted a NEW `poker_matches` row + buy-in. (2) a room claiming `cancelled` with
  NO settlement row — and one claiming `cancelled` while the DB said `payout` — both minted a fresh paid match.
  (3) a START committing inside the scan window had its LIVE match refunded (`cancel_refund` + refund ledger) while the
  room stayed funded+live.
- **FIX 1.** `applyRefundOutcome` → `cancelled | settlement_pending | frozen`, shared by both START cleanups, the
  settlement-pending sweep, `runBankrollRematch` (new **`paid_conflict`** outcome + `freeze` dep) and the runtime
  unbound branch. `WsContext.freezeRoom`, `DebitResult.paidConflict`, `debitRematch` refuses a frozen table, dead
  `refundTerminallyResolved` deleted.
- **FIX 2.** `proveTerminalBeforeReuse` runs `resolveEscrowEvidence` before either debit path clears a terminal escrow
  (outcome must match the claim, structure exact, a paid escrow needs no owed stats + any carried state BOUND).
- **FIX 3.** `withEconomyBarrier` (FIFO, in-process) wraps every `performDebit` transaction and every global scan; both
  coordinators rebuild protection INSIDE the barrier and fail-closed protect `pending`/`settling` escrows.
  **LOCK ORDER: `withRoomLock` → `withEconomyBarrier`** (never inverted; the scan takes no room lock while holding it).
  **DEPLOYMENT INVARIANT: single authoritative Node instance — the barrier is in-process, NOT cluster-wide.**
- **New tests:** `pokerPaidConflict.integration.test.ts` (8 real-PG tests incl. 2 concurrency/race cases). Rematch
  fixtures now bind their finished state (production does); the mid-debit crash snapshot waits for the `pending`
  marker. Suite lock: **19** poker DB files.
- **Gates:** real Docker PostgreSQL — **37 poker suites / 341 tests, 0 skipped, 6/6 clean consecutive runs**;
  `npm run verify` twice stably (**296 files / 3114 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check`
  clean; libc 0; no package/lock drift; migration stays **0012**; v0.4.8; games 7; achievements 52.
- **CORRECTED by 37.7.20:** the barrier did not yet protect funded-before-start or rooms outside the stale snapshot;
  the terminal proof did not cover `settled` + no state; and a failed debit did not restore the previous escrow.

### Stage 37.7.20 — reversible debit + complete scan protection + terminal no-state (COMPLETE, Unreleased)
- Worked from HEAD `ab6d7bf`. No new migration, no version bump, other 6 games untouched. All 3 FAILs reproduced RED.
- **RED.** (1) a rematch refused for insufficient chips left `pokerEscrow === undefined` beside the finished state +
  binding (an escrowless claim). (2) a match whose debit had committed but whose start had not bound yet (escrow
  `funded`, NO state) was refunded by the global scan; a room created after the coordinator snapshot was invisible.
  (3) `settled` + no state passed the terminal proof, classified `not_bankroll`, and was purged by the synchronous
  teardown fast path.
- **FIX 1.** `performDebit` deep-snapshots the previous escrow and restores it verbatim on every non-commit path;
  callers no longer pre-clear. Initial START → clean lobby; post-refund START → exact cancelled escrow restored.
- **FIX 2.** New `currentRooms()` dep; inside the barrier `protectLiveRoomMatches` protects EVERY live room's
  `pokerEscrow.matchId` (any status) + corrupt room codes. The global scan owns only roomless orphans and escrowless
  claims; funded/unbound/failed-start are settled by their per-room lifecycle. Lock order unchanged.
- **FIX 3.** `proveTerminalBeforeReuse` requires a FINISHED BOUND state for `settled`; `debitFreshStart` refuses a
  `settled` escrow outright; `classifyBootstrapRecovery` → `incoherent_paid` for `settled` + no state (applied by the
  stateless (e4) pass); `deleteRoomWithSettlement` routes EVERY economy claim through `resolveEscrowEvidence` and
  `settleRoomForDeletion` freezes-and-keeps any unconfirmed/contradicted terminal claim.
- **New tests:** `pokerDebitRollback.integration.test.ts` (6 real-PG tests incl. 2 concurrency cases). Older fixtures
  now bind their finished state while FUNDED (as a real START does) and use the production all-status teardown
  resolver. Suite lock: **20** poker DB files.
- **Gates:** real Docker PostgreSQL — **38 poker suites / 347 tests, 0 skipped, 6/6 clean consecutive runs**;
  `npm run verify` twice stably (**297 files / 3120 tests**, 0 worker crashes) + build + E2E PASS; `git diff --check`
  clean; libc 0; no package/lock drift; migration stays **0012**; v0.4.8; games 7; achievements 52.

### Stage 38.0.2 — Poker owner UX corrections (COMPLETE, Unreleased)
- Worked from HEAD `7b508be`. **UI/UX only**: no engine/evaluator/blind/wallet-amount/escrow/
  payout/refund/recovery/stats/server-timer/DB change, no migration (stays **0012**), no new
  dependency, no version bump (**0.4.8**), other 6 games untouched.
- **1 — wallet moved out of Profile.** `PokerWalletPanel` DELETED; new `src/ui/poker/PokerWalletCard.tsx`
  (presentational) + `src/ui/poker/usePokerWallet.ts` (the ONE store). `StartMenu` owns a single
  `usePokerWallet(account.base, account.signedIn, pane==='host' && gameType==='poker')` and passes it to
  BOTH the card and `PokerStakesPicker` — the picker no longer fetches (`fetchPokerWallet` removed from it),
  so a claim updates balance AND buy-in affordability (and the Create gate) in the same render. Card renders
  above the picker in the Poker host branch. `no_economy` still only from a real 503.
- **2 — lighter felt.** Poker-scoped tokens `--poker-felt-lit/-felt/-felt-edge/-rail/-rail-edge` on
  `.poker-screen` (shared `--felt-*` and the other games untouched; the old `var(--felt, #0b5d3b)` fallback
  was never a real global). Radial lit-centre gradient + 7px rail + softened inset; dark pill behind
  pot/street; clearer empty board slots; stronger `--acting`/`--me`. **Measured with Chrome device
  emulation** (2/4/6 + showdown × 360/390/1280 × LTR/RTL): 0 clipped pods, 0 overflow, geometry identical
  to HEAD. Also FIXED a pre-existing 360 overlap of the pot row with the mid-side pods (`@media
  (max-width:400px)` shrinks the plate). **Harness fix:** `scripts/poker-shots.tsx` now emits a
  `<meta viewport>` — without it Chrome emulation silently laid out at 980px, so earlier mobile captures
  were cropped/untruthful. Also emits 2/4/6-seat RTL pages.
- **3 — manual bet amount.** Pure `src/ui/poker/betAmount.ts` (`parseAmountInput` strict finite SAFE-INTEGER,
  decimals REFUSED; `clampAmount` incl. degenerate `max<=min` → all-in; `commitAmount` falls back to the last
  valid amount; `syncAmountToRange`; `wagerKindFor`). `PokerActions` holds one `amount` + a `draft` string;
  slider/presets/input all write through the helpers; blank allowed mid-edit; blur/Enter/button commit;
  Enter === button; `maxTo` → ALL_IN; a range change re-clamps. Reducer/server validation untouched.
- **4 — history next to chat.** New `src/ui/poker/PokerActionLog.tsx` + pure `src/ui/poker/actionLog.ts`
  (last 30, stable keys, unread rule). `PokerGameScreen` no longer renders any log. Online:
  `OnlineGame.renderSocial` gained a 4th `utilitySlot` arg; the poker branch passes `<PokerActionLog/>` →
  RoomSocial's EXISTING generic slot (RoomSocial keeps zero poker imports). Local: same component,
  `variant="standalone"` in a `.poker-local-utility` fixed cluster. Panel is absolutely anchored (never
  widens the row, never covers cards/actions, RTL via `inset-inline-end`).
- **5 — handover policy REWRITTEN (owner-confirmed).** The per-turn reset (`prevActor` ref +
  `setViewerSeat(null)` effect) is GONE. `passAndPlay.ts` gained `humanSeats`/`soloHumanSeat`;
  `needsHandover`/`viewerFor` take the LAST CONFIRMED seat: **1 human + bots → no handover ever, that human
  is the stable viewer (own cards visible through bot turns and between hands)**; **≥2 humans → the
  confirmation sticks to its seat** so A→bots→A never re-prompts while A→bots→B and A→B do, nothing is shown
  during a bot turn, and identity is by SEAT (duplicate names safe). Cleared on start/playAgain.
  **The old "bot → human ALWAYS re-prompts" tests were rewritten — that is no longer the requirement.**
- **Docs:** `POKER_RULES.md` §14 rewritten + new §16 I (action history) + §16 wallet location;
  `CHANGELOG.md` [Unreleased] → Changed; `QA_CHECKLIST.md` new "Poker UX corrections (Stage 38.0.2)"
  manual smoke block (7 owner items) + a note superseding the 37.7 "Profile → wallet" line.
- **New i18n key** `poker.amountRange` ×4 (EN/UK/DE/AR). No other key/API/protocol change.
- **New tests (all `.ts`, no DOM lib — vitest is `environment: 'node'`, `include: src/**/*.test.ts`):**
  `betAmount.test.ts` (23), `actionLog.test.ts` (14), `pokerWalletPlacement.test.ts` (11),
  `pokerTableTheme.test.ts` (12) + `passAndPlay.test.ts` rewritten (18). Interaction is covered by testing
  the PURE helpers + `renderToStaticMarkup` + source-wiring assertions (the repo's existing pattern).

### Stage 38.0.3 — Poker mobile layout FAILs fixed; rebuy NOT implemented (PARTIAL)
- Worked from HEAD `41a0f08`. **Layout half is COMPLETE; the between-hands REBUY feature
  (owner item 3) was NOT implemented — see the handoff below.** No version bump, no
  migration (stays **0012**), no dependency change, other 6 games untouched.
- **RED first, measured (not screenshots).** New `scripts/poker-layout-qa.mjs` +
  `scripts/layout-harness/` (dev-only, never bundled — the app build has a single
  `index.html` entry) mount the REAL PokerGameScreen + RoomSocial + timer/voice/chat/
  history + live action controls in a REAL browser and assert pairwise rectangle
  non-intersection. Baseline 41a0f08: **1484 violations / 186 checks** — 214 pod-over-board,
  12 pod-over-pot, 19 cluster-over-actions, 47 cluster-over-control, 44 panel-over-actions,
  50 panel-over-control, 4 sub-44px targets. After the fix: **186/186 ok, 0 violations**.
  Run it with `npm run layout:poker`.
- **FIX 1 (owner FAIL 1) — docked social cluster.** `RoomSocial` gained `variant='docked'`
  (a LAYOUT mode, still game-agnostic) + a CONTROLLED `openPanel`/`onPanelChange`
  (`none|reactions|chat|utility`) + `utilityPanelSlot`. Poker renders the whole cluster as
  an in-flow horizontal toolbar via the new `PokerGameScreen.socialSlot`, BETWEEN the table
  and the action row; open panels are normal-flow siblings that push the controls down;
  exactly one panel open at a time. `PokerActionLog` split into `PokerActionLogButton` +
  `PokerActionLogPanel` (+ `useLogUnread`) so the button and the panel can live in different
  slots. Local poker uses the same dock (the fixed `.poker-local-utility` is gone).
- **FIX 2 (owner FAIL 2) — centre safe zone.** `pokerSeatLayout.ts` now exports
  `CENTER_BAND {top:32,bottom:52}` + `POD_HALF_HEIGHT 11` + `clearsCenterBand()`, and every
  seat coordinate was moved OUT of that band (side seats separate from the board VERTICALLY,
  which is width-independent — the old side seats at top 47% shared the felt's middle with a
  board wider than the space beside them). Mobile `@media (max-width:400px)` shrinks pods,
  hole cards and board cards. POD_HALF_HEIGHT was 9 until a 4-player Arabic table with all
  four badges still clipped the board by 6px — measured, then raised to 11.
- **Tests:** `pokerSocialDock.test.ts` (18: dock ordering, docked vs floating, mutual
  exclusion matrix, wiring, CSS ergonomics), `pokerSeatLayout.test.ts` +14 (safe-zone +
  pairwise-overlap + felt bounds for 2..6). `pokerTableTheme.test.ts` bounds widened.
  Two Stage 38.0.2 tests updated: poker no longer mounts via `renderSocial` (6→5 timer
  mounts) and the local-utility assertions.
- **NOT DONE — between-hands rebuy (owner item 3, sections D–G).** Deliberately not
  started rather than half-shipped: it is a durable-economy change (chips in play, payout
  conservation, crash recovery), and a partial implementation can LOSE wallet chips.
  Verified prerequisite finding for the next session: **migration 0013 IS required** —
  `poker_ledger.reason` has a CHECK constraint `IN ('daily_claim','table_buy_in',
  'table_payout','table_cancel_refund')`, so a `table_rebuy` row cannot be written today;
  and reusing `table_buy_in` would break `validateDurableOwnership`, which requires exactly
  one buy-in row per participant and treats any extra as `ledger_mismatch` → corrupt
  evidence → freeze. The rest of the durable evidence can come from `poker_ledger` rows
  (immutable, UNIQUE `idempotency_key`, carries `match_id`/`user_id`/`delta`) read inside
  the existing REPEATABLE READ snapshot in `matchDurableEvidence`, so 0013 should be a
  one-line idempotent CHECK widening and nothing else. Design sketch: core amount is
  ALWAYS `state.options.startingStack` (local = chosen stack, online = buy-in), so the
  reducer never takes an amount from a client; the server must additionally assert it
  equals `room.pokerBuyIn` and fail closed on mismatch.

### Stage 38.0.3B — between-hands rebuy: ENGINE + LOCAL shipped, ONLINE still open (PARTIAL)
- Worked from HEAD `4aab82d`. **Migration 0013 + the pure rebuy state machine + the LOCAL
  free rebuy are COMPLETE.** The ONLINE wallet-backed rebuy (protocol, 20s window, durable
  evidence, recovery, PG suite, online UI) is **NOT implemented** — see the handoff below.
  No version bump; games 7; achievements 52; latest migration now **0013**.
- **RED (recorded, probe file deleted):** at 4aab82d a busted seat was eliminated inside
  `finishHand`; the reducer had no rebuy action; `src/net/messages.ts` had no POKER_REBUY
  intent; `poker_ledger.reason` CHECK listed only 4 values; `pokerDurableOwnership.ts`,
  `pokerParticipants.ts`, `pokerEscrow.ts` and `pokerBootstrap.ts` contained no "rebuy"
  at all. 7/7 probes green against the baseline.
- **Migration `0013_poker_rebuy.sql`** — widens the `poker_ledger.reason` CHECK with
  `table_rebuy`. Locates the constraint through `pg_constraint` (never a guessed name),
  drops every reason-CHECK it finds and re-adds a canonical one, so re-running converges.
  Verified on real PG: 0000–0013 apply, 0013 re-applies, all four legacy reasons still
  insert, `table_rebuy` inserts, an unknown reason is rejected (SQLSTATE 23514).
  **`table_buy_in` must NOT be reused** — `validateDurableOwnership` requires exactly one
  initial buy-in row per participant and reads any extra as `ledger_mismatch` → freeze.
- **Pure core (§17).** New phase **`rebuy_window`**; `PokerState.rebuyWindow`
  (`handNumber`, `eligibleSeats`, `decisionBySeat`) + `appliedRebuys[{handNumber,seat}]` —
  PUBLIC evidence only (no userId/matchId/balance/ledger key). Actions `REBUY {seat}`,
  `DECLINE_REBUY {seat}`, `CLOSE_REBUY_WINDOW`; the amount is ALWAYS
  `options.startingStack`, never from the action. `finishHand` no longer eliminates —
  `closeRebuyWindow` does, and only then does the match finish / the button move.
  `START_NEXT_HAND` is a no-op while a window is open. Every illegal/duplicate action
  returns the SAME state reference. `totalChips` = `startingStack × (playerCount +
  appliedRebuys.length)`; invariants also check window/`appliedRebuys` structure.
  All three rebuy actions are `isPokerLifecycleAction` → a seated ACTION_REQUEST can
  never drive them.
- **ONLINE IS SAFE MEANWHILE:** `serverCore.autoAdvance` closes a `rebuy_window`
  immediately for online rooms, which reproduces the pre-§17 behaviour byte-for-byte
  (busted seat eliminated). No wallet can be touched by this stage.
- **Local UI:** `PokerRebuyPanel` (presentational; derives nothing) + `PokerGameScreen.rebuySlot`
  rendered UNDER the hand review; `PokerLocalGame` makes EVERY busted seat actionable
  (human and bot) and closes with an explicit Continue. i18n `poker.rebuy.*` ×4 (14 keys,
  online strings included). Layout gate extended with 6 rebuy scenarios (+ a `--only`
  filter): **42/42 rebuy checks clean**, and the panel never overlaps table/toolbar/controls.
- **Tests:** `src/games/poker/rebuy.test.ts` (25) + `src/ui/poker/pokerRebuyLocal.test.ts` (12).
  Updated for the new phase: `ai.test.ts` soak + `engine.test.ts` finish + `pokerServerCore.test.ts`
  drive loop (all now close the window) and `pokerStatsWiring` migration list.
  verify PASS 3097/157; real-PG poker suites **38 files / 347 tests, 0 skipped**.

#### HANDOFF — what the ONLINE rebuy still needs (nothing of it is started)
1. **Protocol:** `POKER_REBUY_REQUEST` / `POKER_REBUY_DECLINE` in `src/net/messages.ts`,
   payload EMPTY (no amount/seat/userId/matchId/balance/roomCode). Server derives room from
   the session, userId from the non-guest account, seat from membership, matchId from the
   BOUND escrow (`room.pokerGameMatchId`), amount from `room.pokerBuyIn`, hand from the
   authoritative state; assert `state.options.startingStack === room.pokerBuyIn` and fail
   closed otherwise.
2. **Window:** 20s ABSOLUTE server deadline + revision keyed to (matchId, handNumber),
   persisted in room JSON; reconnect/reload must not extend; restore keeps the same
   deadline and closes an expired one; early close when every eligible human answered;
   timeout = decline. Keep it SEPARATE from the Stage 37.5 turn timer.
3. **Durable evidence:** key `rebuy:<matchId>:<handNumber>:<userId>`, reason `table_rebuy`,
   delta `-buyIn`. Extend `MatchDurableEvidence` with `rebuys` read in the SAME
   REPEATABLE READ snapshot in `readEvidence`; extend `validateDurableOwnership` with
   strict rebuy rules (key matches match/hand/user, user ∈ initial durable seats, delta
   exactly `-buyIn`, ≤1 per user per hand, exact roomCode; anything else → a new corrupt
   structure value). Funded total = initial buy-ins + confirmed rebuys; update
   `validateFinishedPaidMatch`/`validatePayoutConservation` (winner holds the FUNDED
   TOTAL), `payoutStacks` and `refundBuyInsResult` (refund = initial + that user's rebuys).
4. **Orchestration (ONE helper, e.g. `server/pokerRebuy.ts`):** room lock →
   `withEconomyBarrier` (lock order `withRoomLock` → `withEconomyBarrier`, never inverted)
   → tx {wallet row lock, balance check, insert ledger as the gate, debit} → after commit
   apply the pure `REBUY` → persist immediately → broadcast → only then let the window close.
5. **Crash recovery:** durable rebuy rows vs `state.appliedRebuys`; a durable row missing
   from the room state is applied EXACTLY once when the room is exact+bound and still in
   the same hand's window, else freeze; a room claiming a rebuy with no durable row →
   freeze; wrong seat/user/amount/hand/key → freeze; DB down → `retry_pending`, never
   decline/close. Protect an in-flight rebuy from the orphan scan, teardown, timeout close,
   payout, refund, rematch and purge.
6. **PG matrix (20 scenarios)** listed in the Stage 38.0.3B prompt section J, plus the
   online UI (own seat only, wallet balance, countdown, disabled/loading, insufficient
   message, aria-live) and the public-snapshot leak test.

### Stage 38.0.3C — ONLINE bankroll rebuy COMPLETE (Unreleased)
- Worked from HEAD `a23b78d`. The §17 handoff from 38.0.3B is now **fully implemented**;
  the temporary "online auto-closes the window" fallback is GONE for bankroll tables.
  No new migration (0013 already existed), version 0.4.8, games 7, achievements 52.
- **Protocol:** `POKER_REBUY_REQUEST` / `POKER_REBUY_DECLINE`, EMPTY payload. Server derives
  room/user/seat/match/hand/amount; refuses if `state.options.startingStack !== room.pokerBuyIn`.
  New ErrorCode `REBUY_NOT_ALLOWED`; `INSUFFICIENT_CHIPS` reused. Private reply
  `POKER_REBUY_RESULT {balance, applied}` goes ONLY to the requester.
- **Window:** `server/pokerRebuy.ts` owns it. `pokerRebuyDeadlineAt/Revision/MatchId/Hand`
  persisted; minted once per (match, hand); early close when all answered; timeout =
  decline; `pokerRebuyInFlight` (never persisted) blocks any close. Public snapshot exposes
  ONLY `pokerRebuyDeadlineAt`. `serverCore.autoAdvance` closes a rebuy window only for a
  NON-bankroll poker room; bankroll windows belong to index.ts (`syncRebuyWindow` /
  `resolveRebuyWindow`, both under `withRoomLock`).
- **Durable evidence:** `rebuyIdempotencyKey`/`parseRebuyKey` (FULL 4-segment parse),
  `MatchDurableEvidence.rebuys` read in the same REPEATABLE READ snapshot,
  `validateRebuyContributions` + new structure `rebuy_mismatch`, plus
  `fundedTotalFor`/`contributionForUser`. `settleMatchWithOwnershipTx` now passes the proven
  evidence into its mutator.
- **Conservation:** `fundedTotalOf(esc, state)` in pokerParticipants; the winner must hold
  the funded total; `payoutStacks` also cross-checks durable rebuy COUNT vs
  `state.appliedRebuys`; `refundBuyInsResult` credits `initial + that user's rebuys`.
- **Recovery:** `reconcileRebuys` — applies a committed-but-unapplied debit exactly once
  (exact + bound + same hand + seat still eligible), freezes on a claim without a row / any
  malformed/foreign/wrong-delta row, `retry_pending` on DB failure. Runs before every expiry
  close and for every restored room at bootstrap.
- **UI:** `PokerRebuyPanel` reused online via `PokerGameScreen.rebuySlot`; own seat only,
  countdown from the server deadline, private balance from `POKER_REBUY_RESULT`,
  disabled-while-pending, insufficient/refused states, aria-live.
- **Tests:** `src/net/pokerRebuy.integration.test.ts` (17 real-PG tests covering the
  20-scenario matrix) + `src/net/pokerRebuyProtocol.test.ts` (20 pure). Real PG: **62 poker
  files / 650 tests, 0 skipped**.

### Stage 38.0.4 — Fifty-One mobile meld layout + docked social (COMPLETE, Unreleased)
- Worked from HEAD `a8b9bbc`. UI/CSS only: no Poker/wallet/escrow/rebuy/payout/migration
  change, no new migration (latest stays 0013), version 0.4.8, games 7, achievements 52.
- **RED (measured, reproducible):** new `scripts/fiftyone-layout-qa.mjs` +
  `scripts/layout-harness/fiftyone.{html,tsx}` render the REAL FiftyOneGameScreen in a real
  browser. `--legacy` re-applies the pre-fix CSS, so the RED is reproducible on demand:
  **249 violations / 18 checks** — 42 card-clipped, 29 meld-inner-scroll, 12 touch-target,
  1 social-over-content. Concrete: at 360 a 4-card meld's last card spanned `278..350`
  inside a row ending at `318`, and its `scrollWidth 307 > 275` visible.
- **Root cause:** `.fiftyone-meld { max-width: min(100%, 18rem) }` (288px) versus four
  fixed 72px cards + three 6.4px gaps + 12.8px padding = ~320px, with
  `.fiftyone-meld__cards { flex-wrap: nowrap; overflow-x: auto }` hiding the remainder.
- **FIX 1 (melds):** the 18rem cap is gone (`flex: 1 1 16rem; max-width: 100%`), the row
  WRAPS (`flex-wrap: wrap`, no `overflow-x`), the card width is
  `clamp(52px, 17vw, 72px)` and the height is `calc(var(--f51-meld-card-w) * 1.5946)` so
  the 74×118 face aspect is exact. `direction: ltr` still protects run order under RTL;
  `.fiftyone-meld__ctrls button` gained 44px tap targets.
- **FIX 2 (social):** `FiftyOneGameScreen.socialSlot` (generic ReactNode) renders
  `.fiftyone-social-dock` between the melds and the prompt; `OnlineGame`'s fifty-one branch
  builds the SAME docked `RoomSocial` Poker uses (`variant="docked"` + controlled
  `openPanel`) and passes it through `FiftyOneOnlineGame`. It no longer calls
  `renderSocial` — four games still do (durak/deberc/tarneeb/preferans). Local 51 passes
  nothing. RoomSocial still has zero game imports.
- **Tests:** `src/ui/fiftyOne/fiftyOneMobileLayout.test.ts` (17). Updated for the new
  contract: the 30.14 CSS guard in `fiftyOneLocalWiring.test.ts` (inner scroll → wrap,
  fixed 72px → clamp), the three renderSocial mount counters (5 → 4), and the 51 UI
  isolation guard now ignores the `react-dom/server` SSR renderer (a rendering library,
  not transport). verify PASS 3134/174; `npm run layout:fiftyone` 24/24 clean.

### Stage 38.0.5 — permanent "Quit for good" for the six online non-Poker games (COMPLETE, Unreleased)
- Worked from HEAD `0995f2d`. New **migration 0014** (latest is now 0014); version stays 0.4.8;
  games 7; achievements 52. **Poker and all local play are untouched** (the only poker-path diff is a
  test FILTER refinement in `pokerStatsWiring.test.ts`: it now matches the `poker_` table prefix
  instead of the loose word "poker", because 0014 mentions Poker only to say it is out of scope).
- **The three exits are now genuinely three.** `LEAVE_ROOM` is LOBBY-ONLY: during a started game
  `wsHandlers` routes it to the new `ctx.detachSession` (keeps the member, marks it disconnected)
  instead of `handleLeave`. Before this, an active-game leave ran `removeMember` → `assignSeats`,
  which repointed every remaining player at a different `player-<n>` than the live `gameState` used.
  King's in-game ✕ used to send `LEAVE_ROOM` (`exitToMenu = net.leave()`); it now uses
  `leaveGameToMenu` like the other five games.
- **Protocol:** `LEAVE_GAME_PERMANENTLY` (client→server) / `PERMANENT_LEAVE_ACCEPTED` (server→client),
  BOTH payload-free; new retryable `ErrorCode 'PERMANENT_LEAVE_UNAVAILABLE'`. Routed in
  `server/index.ts` (NOT the wsHandlers switch — it is async and needs the socket + resolvedUserId),
  the same way `REMATCH_READY` and the rebuy intents are.
- **Frozen match metadata** — `src/net/onlineMatch.ts` + `ServerRoom.onlineMatch`, created once by
  `freezeOnlineMatch(room, randomUUID(), now)` at START (`ctx.beginOnlineMatch` from wsHandlers) and
  again for a rematch (`restartNonBankroll`). Holds matchId/gameType/roomCode/**category**
  (`human_only|with_bots`)/playerCount/startedAt/roster/forfeits/durable. The category is NEVER
  recomputed. Persisted in room JSON, strictly re-validated on restore, and absent from
  RoomSnapshot/RoomSummary/messages/logs (asserted).
- **Orchestration** — `server/permanentLeave.ts` `runPermanentLeave(code, clientId, userId, deps)`,
  called under `withRoomLock`. ORDER: validate → **commit the durable forfeit FIRST** → takeover (or
  close the room) → persist → broadcast → ACK. Transient DB failure or no DB for an ACCOUNT ⇒
  `retryable` with nothing changed; a durable record for a DIFFERENT match, a wrong account/seat, or
  a row already carrying another outcome ⇒ `refused`. A GUEST (no resolved userId) needs no account
  row — its durable write is best effort and the takeover stays authoritative.
- **`takeoverSeatWithAi`** (serverCore) replaces the member entry IN PLACE (same map position, same
  `seatIndex`) — it never calls `removeMember`/`assignSeats` and never touches `gameState`. Fresh
  clientId + token hash, `userId: null`, obviously-AI name/avatar, rematch consent dropped, host badge
  moved to a remaining HUMAN. The departed member is gone ⇒ RECONNECT / RECLAIM_ROOM / FIND_MY_ROOMS
  all stop working for it. The re-evaluation uses the CONNECTION-EVENT `broadcastAndAdvance(room)`
  (no `turnAdvanced`), so the turn deadline is untouched and exactly one bot action is armed.
  `planPermanentLeave` also refuses a FINISHED match (`already_finished`).
- **Migration 0014** — `online_matches` + `online_match_participants` (PK `(match_id, seat_index)`,
  CHECKs: category/status/player_count/finished-shape/seat range/member type/outcome, forfeit is
  ALWAYS a timestamped loss, a bot seat can hold no account and never forfeits; partial UNIQUE
  `(match_id, user_id)` = exactly-once account attribution; indexes for the 38.0.6 tracker). Additive,
  idempotent (constraints located via `pg_constraint`), touches NO existing table and no `poker_*`.
- **OWNERSHIP SPLIT (read this before Stage 38.0.6).** `online_match_participants.outcome` is the ONE
  canonical per-participant ONLINE result — written once per seat, at forfeit time for the leaver and
  at finish for everyone else, for BOTH categories. The legacy `games`/`game_players`/`rounds`/
  `user_stats` path keeps its own unchanged ownership of the RATING aggregate; the forfeit writes
  NOTHING there (deliberate: `user_stats` is a rebuildable cache — `rebuildUserStats` recomputes it
  from `games`, so a loss written only there would be erased). `maybeRecordFinished` now gates on
  `ratedByFrozenCategory(meta)` (live-membership rule survives only as the no-metadata fallback) and
  builds `seatUsers` via `finishSeatUsers(meta, liveUserBySeat)` — forfeited seats dropped.
- **Tests (195, 0 skipped):** `onlineMatch.test.ts` (28 pure), `permanentLeaveCore.test.ts` (66 —
  the six-game takeover matrix), `permanentLeaveOrchestration.test.ts` (22 — fake-dep ordering /
  failure matrix), `permanentLeaveConcurrency.test.ts` (11 — timeout / substitute / auto-advance /
  finish / duplicate / lost-ACK races), `permanentLeaveWiring.test.ts` (26 — protocol + LEAVE_ROOM
  scope + ownership + Poker/local audit), `permanentLeaveUi.test.ts` (24), and on REAL Postgres
  `onlineMatches.integration.test.ts` (8) + `permanentLeaveFlow.integration.test.ts` (10).
  Real PG: `docker run -d --name kg-pg-3805 -e POSTGRES_PASSWORD=test -e POSTGRES_DB=kingtest
  -p 55433:5432 postgres:16-alpine`, `DATABASE_URL=… npm run db:migrate`, `TEST_DATABASE_URL=… npx
  vitest run …`. 0014 verified to apply AND re-apply on a clean DB.
- **Known limitation (documented, owner's call):** the replacement AI's bot name/avatar appear in the
  ROOM snapshot, but the authoritative `gameState` is deliberately not mutated, so screens that read
  the player NAME from the game state still show the departed player's name at that seat. This follows
  the stage requirement "no game state or playerId change". Changing it would need a separate,
  explicit decision.
- **Next (Stage 38.0.6 profile tracker):** read `server/db/onlineMatches.ts`
  `getOnlineParticipationCounters(userId)` → `{gameType, category, matches, wins, losses, forfeits}`
  grouped rows. Overall + per-game, `human_only` vs `with_bots`, ONLINE only (local play never creates
  a match row). Do NOT derive it from `user_stats`.

### Stage 38.0.5.1 / 38.0.4.1 — permanent-leave race fix + Fifty-One table/menu redesign (COMPLETE, Unreleased)
- Worked from HEAD `d82dbde`. **No migration (latest stays 0014), no version bump (0.4.8), games 7,
  achievements 52, libc 0.** Poker source: **zero files touched** (the only "poker" lines in the diff
  are new assertions proving it is unchanged); `npm run layout:poker` still 228/228 OK.

#### A. Permanent-leave FINISH-DURING-DB-AWAIT race (code-review FAIL)
- **RED (probe replaying the 38.0.5 post-commit block verbatim, then deleted):**
  `result = {ok:true, kind:'already_left'}`, `member c1 alive = true`, `RECONNECT t1 → c1`,
  `RECLAIM u1 → c1`, `replacement AI = 0`. The ACK was sent, the client cleared its session, and the
  seat + reconnect token + account claim all survived.
- **ROOT CAUSE:** `runPermanentLeave` re-ran the FULL pre-commit contract (`planPermanentLeave`) after
  the DB await. A timer/auto-advance finishing the match in that window made the recheck answer
  `already_finished` → the code returned `already_left` and did NO teardown.
- **FIX — the validation is SPLIT at the commit.** Before the write: `planPermanentLeave` unchanged
  (match must be ACTIVE). After the write: new pure `planPermanentLeaveTakeover(room, clientId,
  {seatIndex, userId})` — IDENTITY ONLY (same clientId, human, seated, same seat, same account).
  New `takeoverSeatAfterForfeit()` shares `applySeatTakeover()` with `takeoverSeatWithAi()` (no
  `removeMember`/`assignSeats`, `gameState` untouched). Post-commit outcomes: room gone /
  `not_a_member` → `already_left` (identity already annulled); `seat_changed`/`account_changed`/
  `not_human`/`not_seated` → **`refused`, fail closed** (never tear down an innocent member; the DB
  gate makes a retry a no-op → no second loss); identity intact → takeover, or `closeRoom` when no
  human remains. `isRoomFinished(live)` is read ONCE, only to SKIP `deps.advance` — a finished match
  is never re-driven (no new deadline, no bot move after terminal); `broadcastRoom` still runs.
  `recordOnlineMatchFinish` already refuses to touch a `forfeited` row, so the finish cannot rewrite it.
- **CLIENT single-flight.** New pure `src/net/permanentLeaveClient.ts` (`planLeaveIntent` /
  `applyLeaveAccepted` / `applyLeaveRefusal`) + a SYNCHRONOUS `permanentLeaveRef` in `useNetworkGame`
  (React state is async — two presses before the next render both sent). The ACK is **absorbing**: a
  later `PERMANENT_LEAVE_UNAVAILABLE` is ignored once `accepted`. Server: `permanentlyLeftSockets`
  `WeakSet<WebSocket>` in index.ts — a duplicate `LEAVE_GAME_PERMANENTLY` **re-ACKs**, never `ERROR`.
- **Tests:** `src/net/permanentLeaveFinishRace.test.ts` (14 — finish/timeout/room-deleted/identity-
  replaced/seat-moved/member-vanished during the await, no-second-loss, room close, post-commit plan
  matrix), `src/net/permanentLeaveClient.test.ts` (12), + 2 new real-PG cases in
  `permanentLeaveFlow.integration.test.ts` (finish inside the real gated transition; serialize/restore).
  Real PG (Docker `kg-pg-38051`, port **55434**, migrations 0000–0014): `permanentLeaveFlow` +
  `onlineMatches` = **20 tests, 0 skipped**.

#### B. Fifty-One — honest RED first, then the redesign (owner FAILs 1–4)
- **The old harness was the reason 38.0.4 was green while the phone was not.** It mounted a PARTIAL
  table: no `dangerSlot`, no chat history, no open panel, no confirmation dialog, no card-face theme,
  no text scaling, ONE paint, and it measured only the `.fiftyone-meldcard` wrappers — never the inner
  `.card`, `.card__art`, the joker badge or the controls.
- **Rebuilt gate** (`scripts/fiftyone-layout-qa.mjs` + `scripts/layout-harness/fiftyone.tsx`): the
  PRODUCTION online branch (real `RoomSocial variant="sheet"` + real `PermanentLeaveControl` + timer +
  voice + seeded chat + unread badge), **54 checks** = 3 viewports (360/390/desktop) × 18 scenarios
  (2/3/4p, LTR + AR RTL, classic + clean faces, `fontScale=21`, collapsed / chat / reactions /
  confirmation-dialog-by-real-click, longest legal 13-run, jokers at start/middle/end, duplicate deck
  cards, 4 melds for one owner, add-to-meld update, empty table). Settles on `document.fonts.ready`
  + `decode()` of every visible image + 2 rAF + the harness's own `window.__f51ready`.
  `--legacy` reproduces the RED: **1078 violations** (369 card-clipped, 369 card-outside-meld,
  171 inner-scroll-x, 47 card-overlap, 47 no-gap, 33 touch-target, 31 social-over-content,
  2 screen-overflow-x). After the fix: **0 / 54**.
- **Real defects the new gate found (not just the old ones):** sheet controls at 39×35 / 64×35 / 42×30
  (fixed: `.social-sheet button { min-width/height: 44px }`); the top bar overflowing at browser text
  scaling and being silently swallowed by `.fiftyone-screen { overflow-x: hidden }` (fixed: the top bar
  WRAPS, its ghost buttons are square 44×44, the round label is the only flexible item); and — from the
  SCREENSHOTS, not the rectangles — `.social-sheet` and `.permleave-dialog` used the translucent
  `--surface`, so the table read straight through both (now opaque `--panel`).
- **Melds are GROUPED BY OWNER** (`.fiftyone-meldgroup` → header with the name ONCE + that owner's
  total → one `.fiftyone-meld` row per combination with a compact `Run · v` / `Set · v` label). Card
  width `clamp(46px, 15vw, 66px)` so 5 cards + gaps fit ONE row at 360; `flex: 1 1 100%` per group on a
  phone, `1 1 22rem` from 760px. Add/Replace are 44×44 ICON buttons in the combination's label row and
  render only while the action is legal. **`meld.cards` order is never re-sorted** (51_RULES §5/§6/§8).
- **Social is ONE launcher + a modal sheet.** New GENERIC `RoomSocial variant="sheet"` (launcher with
  the unread badge, backdrop, tabs Chat/Reactions, `social-sheet__body` with its own scroll, footer with
  voice + utility + `dangerSlot`); Escape/backdrop/✕ close it and focus returns to the launcher.
  `FiftyOneGameScreen` lost `socialSlot` and gained top-bar `menuSlot` + `timerSlot`; `.fiftyone-social-dock`
  is gone. **RoomSocial still has zero game imports** (a test strips comments and greps for any game name).
  Poker keeps `variant="docked"`; the other four keep `renderSocial(true, …)`.
- **New i18n ×4:** `social.menu`, `fiftyOne.typeRun`, `fiftyOne.typeSet`, `fiftyOne.meldTable`.
- **Tests:** `src/ui/online/roomSocialSheet.test.ts` (15) + rewritten `fiftyOneMobileLayout.test.ts` (24).
- **Screenshots reviewed** (360 collapsed / 360 chat / 360 confirm / 390 same-owner / 390 long-run after
  add-to-meld / 390 AR RTL / desktop): grouped melds read as cards on a table, one owner heading each,
  the 14-card run wraps 5+5+4 in order, RTL mirrors the chrome but not the run or the artwork, and the
  desktop lays three owner groups side by side because they genuinely fit.

#### Gotchas for next time
- Both layout gates leave their CDP sockets open; the 51 gate now calls `cdp.close()` + `process.exit()`.
  **`npm run layout:poker` still hangs after printing `LAYOUT OK` — read its output, don't wait for exit.**
- `--surface` is a TRANSLUCENT white wash; any modal must use `--panel` (opaque).
- The vitest env is `node` (no jsdom), so interaction behaviour is proved by the browser gate, not by
  unit tests; SSR (`renderToStaticMarkup`) + source contracts cover the structure.

### Stage 38.0.6 — ONLINE participation tracker (COMPLETE, Unreleased)
- Worked from HEAD `1d32de3`. **NO new migration (latest stays 0014)**, no version bump (0.4.8),
  games 7, achievements 52, libc 0. Read-only projection of the 0014 model — no write path, and
  `games`/`game_players`/`rounds`/`user_stats` are never touched.
- **RED (real PostgreSQL, probe deleted after use):** the 38.0.5
  `getOnlineParticipationCounters` used a bare `count(*)`, so ONE **active** match with nobody
  holding a result returned `[{gameType:'king', category:'human_only', matches:1, wins:0,
  losses:0, forfeits:0}]` — a match that had not been played, counted as played. It also had
  **no `draws` column** (`matches` could never equal `wins+losses+draws`), returned only the
  rows that happened to exist (no zero-filled matrix), and there was no aggregation module,
  API route, client adapter or UI (`src/net/onlineTracker.ts`, `online-tracker`,
  `fetchOnlineTracker`, `tracker` in ProfileMenu — all absent).
- **Semantics.** Tracked games = the SIX online non-Poker ones; Poker is excluded THREE times
  over (0014 never records it, the SQL filters `game_type IN (six)`, and `buildOnlineTracker`
  drops unknown games). Only TERMINAL participant outcomes count (`win|loss|draw`); `pending`
  is not a played match. A permanent leave is already terminal while the match runs, so it
  counts immediately. `human_only` / `with_bots` come from the FROZEN category and are never
  summed together.
- **Formulas (`src/net/onlineTracker.ts`, ONE module shared by server + client + tests):**
  `matches` is **RECOMPUTED** as `wins+losses+draws` (never trusted from the row),
  `forfeits = min(forfeits, losses)`, `winRate = matches>0 ? round(wins/matches*100) : null`
  (null → the UI shows `—`, never NaN/Infinity). All values are finite non-negative safe
  integers; unknown gameType/category is dropped FAIL CLOSED. `buildOnlineTracker` always
  returns the full matrix (overall + 6 games × 2 categories, zero-filled) and derives
  `overall` as the exact sum of the six games.
- **DB:** `getOnlineParticipationCounters` gained `draws`, `WHERE outcome IN ('win','loss',
  'draw')`, `member_type='human'` and `game_type IN TRACKED_ONLINE_GAMES`. Exactly-once is the
  schema's job (PK `(match_id, seat_index)` + partial UNIQUE `(match_id, user_id)`), so a
  retry/reconnect/restart replay cannot inflate anything.
- **API:** `GET /api/me/online-tracker`, `requireUser` (session cookie ONLY — no query/body
  parameter exists). Body is `{tracker:{overall, byGame}}` and nothing else; a key-allowlist
  test walks the payload. No DB → the API-wide 503 `db_disabled` (deliberately NOT a
  route-local code); a transient failure → the shared catch's 503 `db_error`. An empty matrix
  is never sent in place of a failure.
- **Client/UI:** `fetchOnlineTracker` + `parseTrackerPayload` (reads only known keys, zero-fills,
  re-derives `overall` locally). `OnlineTrackerPanel` = chip strip (Overall + 6 games, opens on
  Overall, no Poker) + TWO category cards (matches, win rate, wins, losses, draws, quit-for-good)
  + the online-only/local-excluded note. Mounted in ProfileMenu's `stats` tab ABOVE the game
  selector; fetched only when that tab is open (`trackerOnce` ref) with an extra
  `trackerInFlight` ref so a rerender cannot start a second parallel request; ↻ Refresh reloads
  the tracker AND the visible detailed panel. i18n `tracker.*` ×4 (11 keys).
- **New gate `npm run layout:tracker`** (`scripts/profile-tracker-qa.mjs` +
  `scripts/layout-harness/tracker.{html,tsx}`) mounts the REAL panel inside the REAL
  Profile→Statistics containers: **39 checks** = 360/390/desktop × 13 scenarios (overall,
  per-game, big numbers, empty, unauth, unavailable, fontScale 21, RTL ×3, de, uk). It found a
  real defect: short chips ("51" 38×44, Arabic "كينج" 43×44) → `min-width: 44px` added. Now 39/39.
- **Tests:** `onlineTracker.test.ts` (24 pure), `onlineTracker.api.test.ts` (12 auth/privacy/503),
  `onlineTracker.integration.test.ts` (**12 real-PG**, the exact 12-scenario matrix from the
  prompt), `onlineTrackerPanel.test.ts` (26 UI/a11y/CSS). Real PG (Docker `kg-pg-3806`, port
  **55435**, migrations 0000–0014): tracker + onlineMatches + permanentLeaveFlow = **32 tests,
  0 skipped**. verify PASS (287 files / 3424 tests).
- **Gotcha:** `--surface` is translucent (see 38.0.5.1); the tracker cards use `--surface-2`
  inside the already-opaque profile panel, so they are fine.

### Stage 38.0.8 — Poker anti-dumping A0+A1 (COMPLETE, Unreleased)
- Worked from HEAD `7532e7e`. Owner-selected model **A0+A1** from the 38.0.7 audit.
  **NO new migration (latest stays 0014)**, version 0.4.8, games 7, achievements 52, libc 0.
  It is a **MITIGATION, not a guarantee** — the docs say so explicitly and so does the code.
- **RED (real PG, probe deleted):** one seat took **5+** rebuys in one match (`appliedRebuys`
  5 long, no cap anywhere); the same pair could press rematch AND open a brand-new paid room
  immediately (both `{ok:true}`, and `DebitResult` had only the key `ok` — no shape could even
  express a refusal); six repeat matches of one pair all returned `recorded` and pushed B to
  `gamesWon 6`; `START_GAME` was payload-free with no unranked handshake; and local free Poker
  had no economy policy at all (recorded as the invariant to preserve).
- **New `server/pokerAntiDump.ts`** — pure decision + tx-scoped reads. Constants:
  `MAX_BANKROLL_REBUYS_PER_SEAT = 2` (re-exported from `src/games/poker/stakes.ts`, the
  ONLINE-bankroll config — deliberately NOT the shared pure engine, so local stays uncapped),
  `BANKROLL_PAIR_COOLDOWN_MS = 15 min`, `MAX_RANKED_BANKROLL_MATCHES_PER_PAIR_UTC_DAY = 3`.
- **NO TOCTOU:** `performDebit` calls `evaluatePairPolicyTx` INSIDE the same transaction that
  writes `poker_matches` + the buy-in debits, under the existing `withEconomyBarrier`. Lock
  order unchanged (`withRoomLock` → barrier → tx). A refusal THROWS in the transaction →
  atomic rollback: no ledger row, no matchId, previous escrow restored verbatim. Two
  concurrent fresh rooms of one pair (different room locks!) are proven blocked by a real-PG
  test.
- **Identity** = unordered pair of account ids from `poker_matches.seats` ⋈
  `poker_match_settlements.outcome = 'payout'`. Never a room code, never client history.
  `cancel_refund` + unsettled matches count for nothing.
- **Rebuy cap** enforced in `rebuyRequestAllowed` (fast refusal, pre-debit) AND by
  `countDurableRebuysTx` inside the rebuy transaction (authoritative: only COMMITTED ledger
  rows spend an allowance, so insufficient/transient/replay cost nothing and a concurrent race
  yields exactly one debit). A state claiming more rebuys than the ledger → refuse
  (`cap_reached`), never guess; `reconcileRebuys` still owns that disagreement.
- **Grandfathering:** SERVER-ONLY `PokerEscrow.antiDumpPolicy {version:1, statsEligible,
  decidedAt, rosterDigest}`, stamped by every post-deploy debit. No marker = legacy = uncapped
  + ranked. `parseAntiDumpPolicy` (in serverCore, next to the other deserializers) is strict but
  degrades to legacy — a policy field must never make an ESCROW look corrupt.
- **Stats:** new terminal `StatsResult` value **`unranked_skipped`**, returned AFTER
  `validateFinishedPaidMatch` (a malformed match is still `invalid` → frozen). It is SUCCESS:
  no retry, no freeze, clears `pokerStatsPending`, idempotent; both callers already used
  `!== 'failed' / !== 'invalid'` so they resolve it correctly. Unranked pays out in full and
  writes NO `games`/`game_players`/`rounds`/`user_stats` row.
- **Protocol:** `START_GAME { pokerUnrankedConfirmed?: boolean }` (acknowledgement only — the
  server recomputes under its lock), `ERROR { retryAfterSeconds? }`, codes
  `POKER_PAIR_COOLDOWN` / `POKER_UNRANKED_CONFIRM_REQUIRED`, and the ONE public boolean
  `RoomSnapshot.pokerStatsEligible`. No userId / pair / threshold / history ever leaves the server.
- **UI:** Ranked/Unranked badge + "Rebuys left: N" in the poker top bar (online only — local
  renders nothing), `PokerUnrankedDialog` (opaque `--panel`, 44px targets, focus trap + return,
  Escape/backdrop cancel only pre-debit, `startPending` ref → one START on a double-click), and
  an inert cooldown note in the lobby. i18n `poker.ranked/unranked/rebuysLeft/unranked*/cooldown*`
  ×4 (10 keys).
- **TEST SEAM `__setAntiDumpPolicyDisabled`** (same convention as `__setRefundFailure`) +
  `withAntiDumpPolicyDisabled(beforeEach, afterEach)` in `pokerDbSuite.testutil`. **NINE**
  settlement/recovery suites use it (pokerBootstrapOrdering / pokerDebitRollback /
  pokerDurableOwnership / pokerEscrow / pokerPaidConflict / pokerRematch.lifecycle /
  pokerRematchCrash / pokerRematchRequest / pokerRuntimeSweep): they drive back-to-back paid
  matches for ONE pair to exercise crash windows, which the cooldown would otherwise refuse.
  Default is ENABLED; the policy's own suites never touch it.
- **Gates:** real Docker PostgreSQL on a CLEAN DB — `src/net/poker* + src/games/poker +
  src/ui/poker` = **65 files / 724 tests, 0 skipped, 0 failed**; `npm run verify` PASS
  (**289 files / 3480 tests** + build + E2E); `npm run layout:poker` **228 checks, LAYOUT OK**
  (it still hangs after printing — read the output file, do not wait for exit);
  `git diff --check` clean; libc 0; no package/lock drift.
- **Gotcha:** the test DB persists between runs, so a suite that counts rows by a 4-character
  room code can see a PREVIOUS run's rows. `pokerAntiDump.integration.test.ts` salts its codes
  per run and asserts attribution via `game_players.user_id` instead.
- **NOT done (owner's call, from the 38.0.7 audit):** the rolling pairwise NET-FLOW limit (A2,
  would need migration 0015) and any operator review surface. Model **C** (removing
  player-to-player transfer entirely) remains a separate, explicit decision.

### Stage 38.0.8.1 — corrective anti-dumping hardening (COMPLETE, Unreleased)
- Worked from HEAD `0ba01a6`. Two REAL FAILs from review of 38.0.8. **No migration** (latest
  stays 0014), version 0.4.8, games 7, achievements 52, libc 0. **No threshold changed**
  (2 rebuys/seat/match, 15-min pair cooldown, 3 ranked settled matches/pair/UTC-day).
- **RED 1 (real PG, probe deleted):** two FRESH rooms of one pair with a genuinely EMPTY
  history → `[{ok:true},{ok:true}]`, **2 unresolved `poker_matches`**, **2 `table_buy_in`
  rows per account**, balance −2×buy-in. The 38.0.8 "concurrency" test had created a settled
  match FIRST, so it only proved the ordinary cooldown — it never exercised the race.
- **RED 2:** every malformed marker (`null`, `version 999`, `statsEligible:'yes'`, bad
  `decidedAt`, bad `rosterDigest`) restored as LEGACY → `rebuysLeft=null`,
  `statsEligible=true`, no corrupt marker. Fail-OPEN.
- **FIX 1 — active reservation + advisory pair locks.** `decidePairPolicy` now takes
  `PairEvidence {active, settled}`. An **ACTIVE reservation** = a `poker_matches` row with NO
  settlement sharing a pair with the candidate roster; no fixed expiry, converts to the
  15-min cooldown on payout, released by `cancel_refund`. Refusal carries a bounded generic
  `ACTIVE_RESERVATION_RETRY_SECONDS = 60` (never a predicted end time).
  `evaluatePairPolicyTx` takes `pg_advisory_xact_lock` for every unordered pair FIRST, in
  sorted key order (no deadlock), key derived **in SQL from md5** (stable; never a JS hash);
  auto-released on COMMIT/ROLLBACK. Final lock order: `withRoomLock` → economy barrier → DB
  tx → sorted pair advisory locks → policy read → wallet debit.
- **FIX 2 — tri-state policy read.** `parseAntiDumpPolicy` is GONE; `readAntiDumpPolicy(container)`
  returns `absent | valid | malformed` (present-but-invalid, incl. `null` and any unexpected
  extra key). `deserializePokerEscrow` reports `policyCorrupt` separately from `corrupt` — the
  escrow is MONEY and is never declared corrupt over a policy field. New SERVER-ONLY
  `ServerRoom.pokerAntiDumpCorrupt`: refuses further rebuys (`rebuysLeftForSeat → 0`), makes
  stats `unranked_skipped` via the new `statsEligibleForRoom(room)` (checked AFTER
  `validateFinishedPaidMatch`), publishes `pokerStatsEligible:false`, and refuses a NEW paid
  match until the old escrow is proven terminal — but **never** blocks payout/refund, never
  freezes, never confiscates. Persisted as a CANONICAL flag (never the malformed value), so a
  serialize→restore round trip cannot launder it into legacy. Retired only by a committed
  fresh debit (exactly one `room.pokerAntiDumpCorrupt = undefined` in the codebase).
- **Tests:** `pokerAntiDump.test.ts` 39→**56** (active-reservation matrix, advisory-key
  determinism, tri-state matrix incl. extra-key rejection, corrupt fail-closed + privacy);
  `pokerAntiDump.integration.test.ts` 18→**27** — fresh concurrent START (exactly one funds,
  one debit each, no settlement for the winner), reservation → refund-release / payout-cooldown,
  ROLLBACK leaves no phantom row, **advisory-lock proof on two INDEPENDENT DB transactions**
  (reversed account order → same lock; unrelated pair not blocked), and the 15-case restore
  matrix. Existing test 25 updated: an ACTIVE match now legitimately reserves the pair.
- **Gates:** clean Docker PostgreSQL — `src/net/poker* + src/games/poker + src/ui/poker` =
  **65 files / 750 tests, 0 skipped, 0 failed**; `npm run verify` PASS (**289 files / 3497
  tests** + build + E2E); `npm run layout:poker` **228 checks LAYOUT OK** (still hangs after
  printing — read the output file); `git diff --check` clean; libc 0; no package/lock drift.
- **Gotcha:** a payout fixture must NOT fabricate `appliedRebuys` — `payoutStacks` cross-checks
  the durable rebuy COUNT and returns `invalid` when the ledger has no matching rows.

### Stage 38.0.9 — 51 corrective UX/rules (COMPLETE, Unreleased)
- Worked from HEAD `87f00f3`. SIX owner FAILs, all reproduced first. **No migration** (0014),
  version 0.4.8, games 7, achievements 52, libc 0. **Poker economy/anti-dump source: ZERO
  diff**; the other five engines: ZERO diff.
- **RED (measured, then moved into permanent tests):**
  A `4p-react-click`/`4p-sticker-click` → "the sheet CLOSED after the click" at EVERY viewport.
  B at 360 a sticker cell was 81px tall with a **37px** visible image (`sticker-img-squashed`,
  426 hits); lazy off-screen ones measured `0/81`.
  C `group-empty-bottom: g2 145px` and `group-stretched: 0|2 equal h=308 but content differs
  by 139`.
  D `[6♠,7♠,🃏=8♠] + 5♠` → reducer returned the SAME reference; `[5,6,7,J]` is obviously valid.
  E `🃏 + [4♠,5♠,6♠]` legal at both ends (`3♠` / `7♠`) and the action had no side field.
  F the pure engine already accepted all six permutations of `6♠ 🃏 8♠` (6-J-8 = 21) — a
  `REPLACE_JOKER` probe proved the hand keeps its LENGTH while its ids change, so the
  length-keyed reset effect never fired and stale ids were silently dropped.
- **FIX A:** `react()`/`sendMedia()` close the picker only when `!sheet`. Exactly 2
  `closeSheet()` call sites + Escape + the launcher toggle; one `setPanel('none')` in total.
- **FIX B:** `.chat-media-thumb` keeps `aspect-ratio: 1/1` + `min 44px` and its `img` is now
  `width/height: 100%` + `object-fit: contain` (was `max-*: 100%`, i.e. intrinsic sizing);
  the grid is `repeat(auto-fill, minmax(60px, 1fr))` + `grid-auto-rows: min-content` +
  `align-items: start` + `overflow-x: hidden`. Emoji buttons got 44×44.
- **FIX C:** `.fiftyone-meldgroup { flex: 0 1 auto; align-self: flex-start }` (was
  `flex: 1 1 100%`), `.fiftyone-melds { align-items/align-content: flex-start }`, the old
  desktop `flex: 1 1 22rem; max-width: 50%` rule deleted, and a phone-only
  `@media (max-width: 559px) { flex: 1 1 100% }` because the cards genuinely need the row.
- **FIX D/E — ONE owner RULE clarification (51_RULES §9).** `ADD_TO_MELD` now REQUIRES
  `placement: 'start' | 'end'`. New shared pure helpers in `melds.ts`: `LayoffPlacement`,
  `isLayoffPlacement`, `layoffCandidate`, `legalLayoffPlacements` (+ `LayoffOption`). The
  helper DEDUPES by resolved signature, so two options appear ONLY when the sides produce
  genuinely different melds (in practice: a joker) — a joker-free card sorts into the same
  canonical run either way and asks nothing. Sets normalise to one `end` option. UI:
  `FiftyOneLayoffDialog` (opaque `--panel`, 44px, focus trap+return, Escape/backdrop cancel,
  single-flight pick) shown only for 2 options; 1 acts immediately, 0 hides the control. The
  bot uses the same helper and always sends a placement. i18n `fiftyOne.layoff*` ×4.
- **FIX F:** the reset effect is now `[currentSeat, turnStep, phase, roundNumber]` only; an
  ordinary update RECONCILES `selected`/`staged` against a `poolKey` (the sorted CONTENT
  identity of the pool), dropping only ids that really vanished and returning the SAME array
  reference when nothing changed.
- **Gate `npm run layout:fiftyone` extended to 144 checks**: viewports 360/390/768/1366/1920/
  2560 × 24 scenarios, including REAL clicks (`stillOpen` assertion + the active tab), sticker
  geometry (square cell, image fills it, no strip/overlap/x-scroll) and meld-group compactness
  (`group-empty-bottom` ≤26px, `group-empty-right` ≤48px, `group-stretched`, `group-too-wide`
  judged by the widest CARD ROW so a 13-card run is exempt). `--legacy` still reproduces the
  RED (2337 violations).
- **Gates:** `npm run verify` PASS (**291 files / 3536 tests** + build + E2E); layout:fiftyone
  144/144; layout:poker 228 LAYOUT OK; git diff --check clean; libc 0; no package/lock drift.
- **Gotchas:** (1) `resolveRunInternal` is ORDER-INDEPENDENT for joker-free cards, so both
  placements often resolve identically — dedupe by signature or the chooser appears for every
  lay-off. (2) A JS template literal in the QA probe cannot contain backticks — a
  `object-fit: contain` comment broke the script.

### Stage 38.0.11 — incremental GIF import (COMPLETE, Unreleased)
- Worked from HEAD `30a11e6`. Assets + importer + guards only: **no migration** (0014),
  version 0.4.8, games 7, achievements 52, libc 0, no rules/protocol/UI-behaviour change.
- **`scripts/gen-chat-media.mjs` is now INCREMENTAL/ADDITIVE by default.** It used to
  `rmSync` `public/chat-media` and regenerate everything — that would have renamed/reordered
  the shipped stickers (a chat message references a sticker by ID alone). It now reads the
  existing catalog back (JSON slice after the `= ` marker — NOT `indexOf('[')`, the
  `ChatMediaItem[]` annotation has one too), keeps every item verbatim, and APPENDS. A source
  file is imported only when its **sha256 is new**, so a renamed copy of an already-imported
  asset is skipped and one picture can never sit under two ids. New flags: `--only=gif`
  (extension filter), `--rebuild` (the old destructive path, deliberate use only),
  `--dry-run`. Caps `MAX_FILE_BYTES = 100 KB` / `MAX_TOTAL_BYTES = 10 MB` (mirrored in the
  test) — over-limit files are reported as skipped, never silently optimised.
- **Import result** (`D:\myfiles\gifs`, 446 files / 209 GIF / 237 non-GIF): 49 already
  present, 0 content duplicates, 0 over-limit, **160 genuinely new GIFs**. Catalog 93 → 253
  items, folder 2.11 → 7.66 MB. Catalog diff is **960 insertions / 0 deletions**.
- **`src/net/chatMediaCatalog.test.ts` guards** (new `chat-media assets on disk` block +
  a legacy-prefix test): catalog ⇄ folder is a bijection, filename == id + ext, no duplicate
  content hash, per-file/total size budget, every gif is a real GIF87a/89a with **≥2 Graphic
  Control Extensions (still animated)**, every image entry a real PNG, and the 93 pre-38.0.11
  ids still head the catalog in their original order.
- **`scripts/fiftyone-layout-qa.mjs` settle fix (found by this stage, real).** `SETTLE`
  awaited `decode()` on EVERY laid-out image; the picker mounts the whole catalog with
  `loading="lazy"`, and decode() on an off-screen sticker the browser never fetches does not
  settle → the CDP call hit its 20 s cap and 18 checks reported "harness never signalled
  ready". It now decodes only images intersecting the viewport, each raced against 2 s.
- **Gates:** `npm run verify` PASS; `npm run layout:fiftyone` **144 checks, LAYOUT OK** with
  all 253 stickers live (360/390/768/1366/1920/2560, `dir=rtl&lang=ar`, real sticker/reaction
  clicks asserting the sheet stays open); screenshot evidence at 360 re-checked by eye;
  `git diff --check` clean; libc 0; no package/lock drift.
- **Gotcha:** the source folder also holds 237 PNGs — this stage imported GIFs ONLY
  (`--only=gif`). Importing them later is a separate, explicit decision.

### Stage 38.0.12 — room sheet: one scroller + reactions as their own section (COMPLETE, Unreleased)
- Worked from HEAD `ec56060`. Two owner FAILs from a phone screenshot of the 51 room sheet.
  UI only: **no migration** (0014), version 0.4.8, games 7, achievements 52, libc 0. Poker
  (`variant='docked'`) and the historical `floating` cluster are behaviourally untouched —
  every CSS override is scoped to `.social-sheet…`.
- **FAIL 1 "два скрола" — THREE nested scrollers, not two.** `.social-sheet__body` scrolls,
  and inside it `.reaction-bar__stickers` (`max-height: 38vh; overflow-y: auto`),
  `.chat-media-picker` (`42vh`) and `.chat-drawer__list` all kept their own. The list one was
  only found by the NEW measured probe — the screenshot showed the sticker pair. FIX: the body
  is the single scroller; the three descendants get `max-height: none; overflow: visible`
  inside the sheet. The chat auto-scroll now targets `list.closest('.social-sheet__body') ??
  list`, so it still lands on the real scroller in every variant.
- **FAIL 2 "реакції поверх чату" — owner chose a SEPARATE PANEL** (asked, not assumed): the
  `Чат | Реакції` tab strip is gone; `.social-menu` renders one launcher per section (😀
  reactions, 💬 chat with the unread badge, ☰ only when the caller passes `utilitySlot`), each
  toggling its own panel. The head shows `.social-sheet__title` (`😀 Reactions` / `💬 Chat`);
  `closeSheet` returns focus via `launcherFor(panel)` to the launcher that opened it.
  `setPanel('none')` still exists exactly once (inside `closeSheet`).
- **Composer pinned OUTSIDE the scroller** (`{chatOpen && chatCompose}` after the body,
  `.social-sheet > .chat-drawer__compose`): with 253 stickers expanded it used to scroll far
  out of reach. Opening it also scrolls the picker into view (`mediaOpen` effect).
- **Gate `npm run layout:fiftyone` 144 → 150 checks**: new scenario `4p-chat-media` (opens the
  in-composer picker) and two new measured violations — `sheet-nested-scroll` (ANY descendant
  of the body with a real `overflow-y: auto/scroll` overflow) and `compose-hidden`/
  `compose-out-of-sheet`. The `stillOpen` assertion reads `.social-sheet__title` now (the tab
  it used to read no longer exists). The nested-scroll probe **reproduced RED**: 24 hits for
  `chat-drawer__list` across all 6 viewports before the fix.
- **Tests:** new `src/ui/online/roomSocialSheetSections.test.ts` (10 SSR/source/CSS contracts);
  updated `roomSocialSheet.test.ts` (2 launchers, heading instead of tabs, new `closeSheet`)
  and `fiftyOneStage3809.test.ts` FAIL A (per-section launchers; `closeSheet()` count 2 → 4).
- **Gates:** `npm run verify` PASS (**292 files / 3553 tests** + build + E2E); layout:fiftyone
  **150 LAYOUT OK**; layout:poker OK; screenshots at 360/390 re-checked by eye; `git diff
  --check` clean; libc 0; no package/lock drift.
- **Gotcha:** `.chat-drawer__list` is `flex: 1 1 auto` in the drawer; inside the sheet it must
  be `flex: 0 0 auto` + `overflow: visible`, otherwise it keeps a scrollbar of its own.

### Stage 38.0.12.1 — corrective: the picker belongs INSIDE the chat (COMPLETE, Unreleased)
- Worked from HEAD `3455081`. 38.0.12 read "окремою кнопкою" as a second top-level launcher;
  the owner meant a MESSENGER-style picker: an emoji button in the message row that opens an
  extra panel, so you can chat and send emoji **at the same time**. Both follow-up choices
  were ASKED, not assumed: emoji **insert into the input**, and the standalone 😀 launcher is
  **removed** ("все в чаті"). No migration (0014), 0.4.8, games 7, achievements 52, libc 0.
- **Shape now:** `.social-menu` = ONE 💬 launcher (+ ☰ only with a `utilitySlot`); the sheet is
  the chat; the composer carries `chat-emoji-btn` 😀 and the existing 🖼️, both toggling the same
  `mediaOpen` picker; `.chat-picker` is a PINNED SIBLING under the composer (emoji row, then the
  sticker grid). `sheetTitle` is chat/utility only; the sheet's `reactions` branch is gone.
- **Emoji are TEXT in the chat:** `insertEmoji` appends to `text` (clamped by `MAX_CHAT_LEN`) and
  refocuses `inputRef`. `react()` (a floating table reaction) survives ONLY in the
  floating/docked clusters, which the other six games use — 51's sheet no longer has a direct
  reaction sender, which is the owner's explicit call.
- `sendMedia` no longer closes the picker in the sheet (`if (!sheet) { setMediaOpen(false);
  setReactOpen(false); }`) so several stickers can be fired in a row.
- **Scrolling:** two INDEPENDENT bounded regions, neither nested — `.social-sheet__body` (the
  conversation) and `.chat-picker` (`max-height: 34vh`), each the only scroller of its region.
  `.chat-picker .reaction-bar__stickers` must stay `max-height: none; overflow: visible`.
- **Gate `layout:fiftyone` still 150 checks**, rewired: `4p-picker` / `4p-emoji-click` /
  `4p-sticker-click` / `4p-chat-media` all drive `panel=chat` + a real click on
  `.chat-emoji-btn`; new flags `pickerOpen` (`.chat-picker` present) and `typed`
  (`.chat-input` value non-empty after tapping an emoji — proves the insert). `stillOpen` now
  matches the CHAT title. The nested-scroll probe checks BOTH regions.
- Tests: `roomSocialSheetSections.test.ts` rewritten (11), `roomSocialSheet.test.ts` back to one
  launcher + no reaction surface, `fiftyOneStage3809.test.ts` FAIL A updated (`closeSheet()`
  count 4 → 3).

### Stage 38.0.19 — release gate: the guard must await its own signal handler (COMPLETE, Unreleased)
- Release gate for v0.5.0, run from HEAD `82b7904`. Repo baseline confirmed (v0.4.8, games 7,
  achievements 52, migration 0014, libc 0, clean worktree). **One real FAIL found and fixed;
  everything else was read-only.** No migration, no version bump, no dependency.
- **REMOTE CI WAS RED at `82b7904`** — run #243, conclusion `failure`,
  `https://github.com/picez/king-game/actions/runs/31394542808`. CI history proves it was MY
  commit: #242 (`336df6a`) and the seven runs before it were all `success`. Job logs need admin
  rights (403 unauthenticated), but the **check-run annotations are public** and carried the
  whole diagnosis — use `GET /repos/{o}/{r}/check-runs/{job_id}/annotations`, not the logs API:
  `process-guard.test.mjs:150 — AssertionError: expected [] to include 130`.
- **ROOT CAUSE (one defect, two faces).** `withProcessGuard`'s signal handler was `async` and
  fire-and-forget (`void onSignal(sig)`); NOTHING awaited it. So (a) the guard could return
  while the handler was still inside `await cleanup()`, leaving `exit()` uncalled — the Linux/CI
  failure; and (b) `finally` started a SECOND cleanup over the same `MANAGED` set — two
  concurrent teardowns. Which face you saw was pure timing: on Windows `processAlive` shells out
  to `tasklist` (blocking ~100ms a poll) so the handler won; on Linux it is a cheap
  `process.kill(pid,0)` so the body won.
- **Reproducing it needed care — the first probe was GREEN and nearly sent me down a blind
  alley.** A plain-node probe with a body returning immediately still produced `exits: [130]` on
  Windows. What it DID show was the tell: **two** `processes: 1 owned` lines for one run. So the
  platform-independent formulation of the bug is *count the teardowns*, not *inspect the exit
  code* — the second probe asserted `reports.length === 1` and went RED on Windows immediately.
  Docker's daemon was down and the only WSL distro (`docker-desktop`) has no node, so a genuine
  Linux repro was not available; the count-based formulation made one unnecessary.
- **FIX:** `withProcessGuard` keeps the handler's promise (`signalWork`) and `finally` **awaits
  it instead of running a rival cleanup**. `onSignal` is no longer `async` — it returns the
  promise, and a repeat signal returns the same one. No timing dependence remains.
- **Regression:** `process-guard.test.mjs` "a signalled run tears down exactly ONCE, and has
  finished doing so before it returns" — counts teardown reports AND reads `exits` at the
  instant the guard resolves (no polling, no grace period). **Red-green verified**: with the fix
  stashed it fails `expected 2 to be 1`; restored, 16/16 pass.
  **Gotcha:** count the reports by spying on **`console`**, NOT `process.stdout.write` — vitest
  replaces the console inside a worker, so the stream-level patch that worked in the standalone
  probe silently recorded **zero** and the assertion failed for the wrong reason.
- **CORRECTS Stage 38.0.18's note** that asserting `managedCount() === 0` right after the SIGINT
  handler was "a FALSE requirement / a timing detail of the killer". The bookkeeping lag was
  real, but treating the whole area as untestable timing hid an actual defect — the missing
  await — which a teardown COUNT pins down exactly.
- **Gates:** focused tests 95 · `layout:selftest` 37 · `layout:social` OK · `npm run verify`
  **PASS 299 files / 3720 tests (+1), 0 worker crashes, E2E PASS** · `git diff --check` clean ·
  libc 0 · no package/lock drift · migration 0014 · games 7 · achievements 52 · v0.4.8.
- **Production public smoke (read-only) all PASS** at `82b7904`: diagnostics 200 with
  `version 0.4.8`, `commit 82b7904f0494`, `db enabled`, `games.count 7` and all seven ids;
  manifest valid with all 7 games named and **4/4 icons 200**; Poker emblem 200 `image/png`
  `max-age=604800` + ETag → `If-None-Match` **304**; `/api/me` `{authenticated:false,user:null}`
  and wallet/tracker/friends all **401** with no balance/userId/token/economy keys; `wss://…/ws`
  upgraded and returned `ROOMS_LIST` (`rooms: []`). **No room was created.**
  NOTE: Render autoDeploys from `main` **independently of CI**, so production was already
  serving the commit whose CI had failed.
- **D1–D7 owner-only checks remain NOT RUN** — they need a ≥1700px desktop, a phone, Arabic, and
  two authenticated non-guest accounts with chips. v0.5.0 stays BLOCKED on owner evidence.

### Stage 38.0.18 — release-unblock: current docs + CI hardening (COMPLETE, Unreleased)
- Worked from HEAD `336df6a`. Two focused commits: (1) docs + owner smoke + a consistency
  guard, (2) CI hardening. No migration, no version bump, no dependency, no game/economy/UI
  change. Counters unchanged: games 7, achievements 52, latest migration 0014, v0.4.8, libc 0.
- **Why the docs were a release blocker, concretely.** Three parallel read-only audits found
  that `PRODUCTION_SMOKE.md` **contradicted itself** — §0 checked `games.count: 7` while §3
  expected 6 ids and §0/§5b/§7 all said "latest migration stays 0009" (it is `0014`). The
  achievement count appeared as 29, 34 and 48 across the current-state docs (it is 52).
  `QA_CHECKLIST.md` still told a tester to close the chat with **the backdrop** and to check a
  **Chat/Reactions tabbed sheet** and the per-game `variant` shells — all deleted by 38.0.14.
  `ONLINE_ARCHITECTURE.md` §2's `CREATE_ROOM` `gameType` union omitted `'poker'` entirely: a
  real wire-protocol spec bug, not prose.
- **The owner pass is rewritten, not patched.** `OWNER_SMOKE_GUIDE.md` and a new canonical §0
  in `PRODUCTION_SMOKE.md` are the SAME ten checks: diagnostics · migration evidence 0009–0014
  · King wide-desktop closed/open/picker with gameplay live · sidecar boundaries · mobile
  360/390 · Arabic RTL · rich chat · Poker with two authenticated accounts · online-stats
  separation · record the result. Each states what a pass proves **and what it does not**, and
  the three states are **PASS / FAIL / NOT RUN** with an explicit rule that NOT RUN is never
  upgraded by inference. The old §0 is relabelled **§0a** and marked a v0.4.8 release-time
  snapshot — kept, not rewritten, with a "§0 wins" note.
- **The migration matrix is the honest part, and it cost the most thought.** There is **no
  migration ledger table and no HTTP surface** that reports what ran (`server/db/migrate.ts`
  just replays every `.sql` in filename order, every time — idempotency lives in the SQL).
  `/health/diagnostics`'s `db: enabled` proves only the four user-settings columns from
  **0005–0008** (`probeDbState`'s `REQUIRED_USER_SETTINGS_COLUMNS`) — it knows nothing about
  0009–0014. So every check is INDIRECT: 0009 ← `GET /api/friends`; 0010 ← the daily claim
  (the wallet READ alone proves only `poker_wallets`, **not** the ledger — this is the
  overclaim to avoid); 0011 ← no read path at all, only circumstantial chip movement;
  0012 ← a buy-in (its durable row is written in the same tx as the debits, so it also proves
  0010); 0013 ← a successful rebuy (nothing else makes a `table_rebuy` ledger write legal);
  0014 ← `GET /api/me/online-tracker` after a NON-Poker online match (0014 deliberately never
  records Poker). 0011 and 0013 need real chips + a second account ⇒ NOT RUN is the honest
  default. **Owner-provided migration evidence** (`applied 0014_online_matches.sql`,
  `done (15 file(s))`) is recorded as such — 15 matches the directory exactly (0000–0014) —
  and is the STRONGEST evidence available; no date/URL/DB fact was invented around it.
  **No new endpoint was added**, deliberately: anything exposing table names/SQL/ledger state
  would breach the `server/diagnostics.ts` privacy boundary.
- **Guard: `src/docsConsistency.test.ts` (41 tests).** Derives truth from the CODE
  (`GAME_TYPES`, `ACHIEVEMENTS`, `readdirSync(migrations)`, `package.json`) — nothing is
  hard-coded to 7/52/0014, so an 8th game makes it demand "eight". It checks the ten smoke
  sections still exist, parses the documented `gameType` union and compares it set-wise to
  `GAME_TYPES`, and holds an explicit FORBIDDEN list of once-true-now-false strings.
  **History is exempt on purpose:** CHANGELOG is checked ONLY inside the `[Unreleased]` slice
  (bounded, and the bound is asserted), and one test exists purely to state out loud that
  released blocks are NOT required to match current counters.
  **Gotcha:** "the other six games" is CORRECT prose in a Poker- or 51-scoped entry (7 minus
  the one being described) — the first version of the CHANGELOG assertion banned the bare
  substring and failed on two legitimate lines. It now bans only a claim about the TOTAL
  (`/\b(?:all|the|our) six games\b/`, `six-game (platform|state|lounge)`).
  Negative control run: flipping `**52** badges` → `**48**` in `PROJECT_OVERVIEW.md` fails the
  suite, so the guard is not vacuous.
- **`PRODUCTION_SMOKE_LOG_TEMPLATE.md` was NOT given a fake PASS.** Its pre-filled
  `games.count` cell recorded a real **v0.4.4** observation of `6`; the expectation is now `7`
  and the recorded value reads **NOT RUN — re-run against the current deploy**, because
  inventing a 7 there is exactly the dishonest PASS the guide forbids.
- **CI commit — the three REAL gaps, and the two that were NOT gaps.** REAL: (1) the **server
  was never typechecked in CI** — both `tsc` runs used the default `tsconfig.json`
  (`include: ["src"]`), and vitest transpiles server files with esbuild without type-checking,
  so `typecheck:server` ran only if a human ran it; (2) **`npm run e2e` never ran in CI**;
  (3) **no automated `libc` guard existed anywhere** — only a comment plus an allow-listed
  manual `grep -c` one-liner. NOT gaps, do not re-flag: client typecheck (covered twice, by
  the explicit step and by `build`'s `tsc`), tests incl. DB integration (CI provisions
  Postgres 16 + `db:migrate`, so they do not self-skip), and the production build.
  **Also stale in MEMORY.md and now corrected:** 38.0.16.2c.2's note that poker/fiftyone/
  tracker gates still leak — 38.0.16.2d fixed them; all five layout gates already use
  `runWithQaRuntime`. The ONLY script still hand-rolling a lifecycle was `e2e-online.mjs`.
- **CI shape: ONE step, `npm run verify`, not four hand-listed ones.** `verify` =
  `typecheck:server && test && build && e2e`, and the CLIENT typecheck lives inside `build`'s
  leading `tsc` — so the single step honestly covers all four requirements with **no
  duplication**, and CI can no longer drift from the local gate. Postgres 16 + `db:migrate`
  stay as their own step BEFORE it (migrating after the tests would leave them skipped and
  green). Layout gates stay OUT of CI on purpose: `ubuntu-latest` installs no Chrome.
- **libc guard is a vitest test, not a shell step** (`src/ciContract.test.ts`): Node reads the
  lockfile, so it is cross-platform and runs through the same `npm test` locally and in CI.
  It counts `/"libc"\s*:/` and separately asserts that the legitimate **`detect-libc`**
  dependency is not what a looser `grep libc` would have tripped over forever.
- **`scripts/e2e-online.mjs` migrated to `scripts/lib/qa-processes.mjs`.** The old path was
  genuinely unsafe: `spawn('npx tsx server/index.ts', { shell: true })` meant the pid was
  `cmd.exe`/`/bin/sh`, so the POSIX `child.kill('SIGTERM')` never reached the real node; the
  kill resolved without confirming death; there was **no `SIGINT`/`SIGTERM` handler at all**;
  and there was **no watchdog**, so a WS message that never arrived hung the run forever.
  New shared helpers: `resolveLocalCli`/`resolveTsxCli` (`resolveViteCli` now delegates),
  `spawnManaged`/`stopManaged`, and **`withProcessGuard({name, ports, timeoutMs, exit}, fn)`**
  — port preflight, signal handlers, watchdog, and a `finally` that kills every managed child
  and proves the ports came back. It supports the mid-run **restart** §7 does.
- **Cleanup is tested on all four exits** (`scripts/lib/process-guard.test.mjs`, 15 tests,
  real child processes): returned · threw · timed out · **SIGINT**. `exit` is injectable ONLY
  so the real handler can run without taking the test runner with it.
  **Gotcha discovered while writing it:** asserting `managedCount() === 0` immediately after
  the SIGINT handler is a FALSE requirement — the child is dead long before
  `killTreeAndWait` returns (it polls, and only consults the process table after ~1s), so the
  bookkeeping entry can still be present. The discriminating assertions are `exits` containing
  **130** and the child being gone **before the body returns** (a `finally`-only cleanup would
  satisfy a naive version of this test with no signal handler at all).

### Stage 38.0.16.3 — adaptive sidecar for King/Poker (COMPLETE, Unreleased)
- Worked from HEAD `c5d2d87`. Product responsive layout + QA. No game rules, no server logic,
  no economy, no stats, no rich-chat protocol. version 0.4.8, migration 0014, games 7, ach 52.
- **RED on c5d2d87** (`node scripts/footprint-audit.mjs`, union of every painting/interactive
  element inside `.game-stage`, worst player count + longest names, 1366→2560, LTR+RTL):
  King **900.00px CONSTANT** (widest `.screen`), Poker **700.81px CONSTANT** (widest
  `.poker-slider`), both perfectly centred; free side @1920 = 502.5 / 602.1, @2560 = 822.5 /
  922.1; **scrollY 0 → 384 on chat open at every width**.
- **Capability, not a game list:** `src/ui/online/roomLayout.ts` declares scene width only.
  King `sidecar-wide` (900), Poker `sidecar-compact` (704), other five `none`. RoomSocial never
  reads it; one chat component for all 7 games.
- **Thresholds** = scene + 2×(336 chat + 16 gap + 24 margin) + 15 gutter → **Poker 1472**,
  **King 1668**. The gutter matters: media queries see `innerWidth`, layout gets `clientWidth`,
  measured 15px apart at 1660/1680. `roomLayout.test.ts` fails if CSS and TS drift.
- **The stage still spans everything.** Three tracks (free/scene/free), `.game-stage`
  `grid-column: 1 / -1`, panel in track 3. NOT a second column — that was the 38.0.16 bug.
  In-flow grid items, no fixed/absolute/backdrop/modal/scroll-lock/resize-listener; region
  `pointer-events: none` + children `auto`; RTL mirrors free via grid column numbering.
- **`layout:social` 669 → 771 checks** (PHASE C): boundary ∓16/∓1/exact for both games ×
  LTR/RTL, plus a NEGATIVE set proving no sidecar at 360/390/768/1366 or in the five
  full-width games at 1920/2560.
- **Eye review changed the design:** the first build passed every number and looked like a
  small floating card (panel capped at `24rem` ≈ 384px, picker clipped to one sticker row).
  The sidecar now states a height (`min(46rem, 100dvh − 48px)`) and the panel fills it.
- **Pre-existing flake, NOT from this stage:** `CdpTimeoutError` at `390 fiftyone/ltr`
  reproduces on **clean c5d2d87**; the timing-out expressions are trivial and synchronous;
  measured with 6.6/31 GB free (Android emulator + game running) and 0 stray QA processes;
  the same focused case passes 3/3 on a quiet machine. Budget **20s → 45s** with that proof;
  fail-fast unchanged. A refuted hypothesis is recorded: bounding the rAF waits was tried and
  REVERTED — the timing-out expressions contained no frame wait.
- Target race STILL not proven as the cause of the old mobile regression.

### Stage 38.0.16.2d — every browser gate owns its processes (COMPLETE, Unreleased)
- Worked from HEAD `7cd54a0`. Test infrastructure only; no product CSS/TSX, no game logic, no
  protocol, no rich chat, no sidecar. version 0.4.8, migration 0014, games 7, achievements 52.
- **RED, measured per gate from free ports on 7cd54a0.** All reported success and all leaked;
  in every case the real Chrome's parent (the bootstrap pid the gate spawned) had ALREADY
  EXITED, which is why `chrome.kill()` reached nothing:
  `layout:poker` → 9251 held by 26168 (parent 32688 gone), 5199 `[::1]` by 21816, 7 procs,
  profile present, and npm never returned inside 10 min;
  `layout:fiftyone` → 9252 by 4408 (parent 32480 gone), 5199 `[::1]` by 45516, 7 procs;
  `layout:tracker` → 9253 by 49504 (parent 63540 gone), 5198 `[::1]` by 53640, 9 procs;
  `social-shots` → **exit 124, never exited**, 9262 by 34136 (parent 52688 gone), 5212 `[::1]`
  by 46244, 7 procs.
- **Migrated to `runWithQaRuntime` + `openOwnedPage` + `provePage`:** poker, fiftyone, tracker,
  social-shots. Each now: direct `process.execPath vite/bin/vite.js` (`shell:false`), per-run
  `mkdtemp` profile, both-loopback port preflight, owned CDP target closed in `finally`,
  per-navigation viewport/identity proof, cleanup on success/throw/timeout/signal, leftovers
  counted as gate failures. The `alreadyUp` "reuse a running vite" shortcut is DELETED — it
  was the hijack, not a convenience.
- **17 browser scripts audited.** Already correct: `social-layout-qa`, `social-target-selftest`.
  Migrated: the four above. **NOT migrated (11):** the ad-hoc `*-shots.mjs` + `visual-qa.mjs`
  generators — not in package.json, not part of any gate, expect a dev server you started, and
  most pass NO `--user-data-dir` at all (Chrome's DEFAULT profile). Their leak is asserted from
  code, NOT measured. Next candidates.
- **New: `layout:selftest` phase 9** — a decoy owned by the test is parked on each gate's CDP
  port and every gate must exit non-zero naming port+PID without touching the decoy. All five
  refuse in 0s. 23 new browser-free vitest cases in `scripts/lib/qa-processes.test.mjs`.
- Two traps hit while building: `if (child.exitCode !== null) return` is NOT a valid shortcut
  (bootstrap Chrome exits, real browser has another pid); and the ownership query must take the
  marker from the ENVIRONMENT, or the PowerShell query matches its own command line and every
  clean run reports a phantom survivor.
- STILL NOT PROVEN: target race as the cause of the old mobile sidecar regression. STILL
  MISSING: the adaptive sidecar — next stage is the worst-case footprint audit.

### Stage 38.0.16.2c.2 — the behaviour "hang" was the environment (COMPLETE, Unreleased)
- Worked from HEAD `81d8fed` on the .2c.1 working tree. Test infrastructure only; no product
  CSS/TSX, no rich chat, no sidecar. version 0.4.8, migration 0014, games 7, achievements 52.
- **NO behaviour action hangs.** Measured with the new filters: `typing-caret` durak 390 ltr
  ×5 = 5/5; all 7 acts × durak/fiftyone/poker at 390 ltr = 21/21 in 12.4s; **full matrix 669
  checks in 2m46s, exit 0**. Do not go looking for a frozen act — there isn't one.
- **Root cause, four measured links.** (1) 56 orphaned QA processes existed before the stage
  began — 4 Chrome trees + 6 vites, no live parents; `spawn('npx vite', {shell:true})` makes
  the pid the SHELL. (2) `killTree` began `if (child.exitCode !== null) return`, and Chrome's
  launcher pid 15680 re-execs itself as pid 48480 (the real browser, 6 children) and EXITS —
  so taskkill never ran at all. (3) A held port is a SILENT HIJACK: with a decoy on 9254 the
  81d8fed gate attached to it, drove a page inside it (decoy targets 2→1) and printed
  `SOCIAL LAYOUT OK`. (4) `send()` RESOLVED `{__timeout:true}`, callers ignored it, and
  `load()`'s `for (i<200)` marker poll turns ONE dead command into 200×20s per attempt.
- **`scripts/lib/qa-processes.mjs`** is the one process owner for both social gates: vite via
  `process.execPath vite/bin/vite.js` `shell:false`; per-run `mkdtemp` Chrome profile; ports
  proved free on BOTH loopback stacks (a leaked vite on `[::1]:5201` passed a 127.0.0.1-only
  check); cleanup kills the tree AND everything carrying this run's `--user-data-dir`, removes
  only its own profile, proves the ports came back; SIGINT/SIGTERM/SIGHUP/EPIPE clean up too.
  Every run prints `cleanup: …` and leftovers are a gate FAILURE.
- **CDP timeouts are typed and fatal.** `CdpTimeoutError` (method, context, targetId, budget,
  pending count) / `CdpClosedError` on socket close or error; pending map always emptied;
  never converted into a layout violation; budget unchanged at 20s. `--fault cdp-timeout`
  proves it end to end — `layout:selftest` phase 8: **exit 1 in 9s, ports released**.
- **Honest filters:** `--viewport / --game / --dir / --act / --scenario`, composable, matrix
  printed up front, empty selection EXITS 1. `--act` narrows only (390 ltr = 7, else core 2)
  and skips geometry. `--only 390` used to select 0 and exit GREEN — that is why the earlier
  focused evidence was worthless.
- Side fix: behaviour navigation dropped `dirQ`, so RTL behaviour cases loaded LTR pages.
- 41 new vitest cases (`scripts/lib/*.test.mjs`, browser-free, run on CI; vitest `include`
  extended). Browser halves stay in `layout:selftest` phases 6–8.
- STILL NOT PROVEN: the target race as the cause of the old mobile FAIL. STILL MISSING: the
  adaptive sidecar. `layout:poker` / `layout:fiftyone` / `layout:tracker` still use the shell
  wrapper and still leak — out of scope here, next candidate.

### Stage 38.0.16.2c.1 — the proof is wired into the MAIN navigation path (COMPLETE, Unreleased)
- Worked from HEAD `81d8fed`. Test infrastructure only; no product CSS/TSX, no sidecar.
- **Corrects an overclaim in 38.0.16.2c.** That commit said the gate re-applied metrics and
  verified the viewport before every navigation. It did not: `checkViewport`/`resetScroll`
  were imported but NEVER CALLED, and `applyViewport` ran once per viewport loop while
  `load()` navigated many times (retries included) with no re-proof.
- **Now** `load(owned, { url, marker, vp, label, failures })` is the ONE navigation path:
  apply metrics on every attempt → navigate → marker + settle → `checkViewport` → URL must
  match the scenario → `resetScroll` on the new document → prove `scrollY === 0` → only then
  return `proved: true`. A scenario with `proved: false` adds NO geometry violations.
- **RED and GREEN in one run** (`layout:selftest` phases 4–5): the override is drifted
  390→2560 and 2560→390; the legacy navigate-without-re-apply is shown measuring the drifted
  width; the new path restores the requested width, retry included, scrollY 0, same targetId.
- Target race STILL not proven as the cause of the old mobile FAIL — do not repeat it as fact.

### Stage 38.0.16.2c — the layout gate OWNS its CDP target (COMPLETE, Unreleased)
- Worked from HEAD `7bfee1a`. **Test infrastructure only** — no product CSS/TSX changed, no
  sidecar. version 0.4.8, migration 0014, games 7, achievements 52, libc 0, no dep drift.
- **Why:** the gates acquired their page with `targets.find((t) => t.type === 'page')`, which
  creates nothing and verifies nothing. A run could measure a document it never emulated and
  could not say which one it measured.
- **Now:** `scripts/lib/cdp-owned-target.mjs` creates ONE page target (`PUT /json/new`),
  keeps its `targetId`, re-applies `setDeviceMetricsOverride` before every navigation, PROVES
  the result (`checkViewport`: requested == innerWidth/innerHeight, matchMedia agrees with
  innerWidth, `<meta name="viewport">` present) and closes the target in `finally`.
  `social-layout-qa.mjs` uses it (injecting its own richer CDP session class, which has the
  real mouse/typing helpers). `npm run layout:selftest` is the new gate.
- **HONEST LIMIT — the target race is NOT proven as the cause of the 38.0.16.2 misfire.** The
  self-test creates a decoy page at 2560 next to an owned page at 390 and prints which target
  the legacy rule picks; in the runs so far it happened to pick the owned one. The self-test
  says so in its own output. What IS proven: the legacy rule cannot verify identity, and the
  viewport/media pipeline itself is sound (see the table below). The real cause of the
  38.0.16.2 sidecar firing at 390 remains OPEN — do not repeat "target race" as fact.
- **Viewport facts to build thresholds on** (owned target, harness, per width):
  360/390 → client == inner; 768 → 753; 1366 → 1351; 1440 → 1425 (mm1440 true);
  1620 → 1605 (mm1620 true); 1920 → 1905; 2560 → 2545. So `clientWidth = innerWidth - 15`
  wherever a scrollbar gutter exists, while media queries answer on `innerWidth`: any
  threshold must carry >= 15px of slack or it is satisfied 15px before the space exists.
- **Still TODO for the sidecar (38.0.16.2 scope, not started here):** worst-case footprint
  audit (King max players/long names/full hand/reactions; Poker 6 seats/board/hero/wager/log,
  LTR+RTL), the full-span grid composition where `.game-stage` keeps the whole layout width
  and `.social-region` occupies a proven-empty side area, the declared capability
  (`none` / `sidecar-compact` / `sidecar-wide`), thresholds, boundary widths and visual QA.

### Stage 38.0.16.1 — the stage spans the whole layout (CORRECTIVE, COMPLETE, Unreleased)
- Worked from HEAD `257867e`. **CORRECTS 38.0.16's reserved rail**, which is the mistake to
  remember: making closed == open == picker is NOT the same as costing the game nothing. The
  rail shrank all three equally, so the gate passed while 51/Preferans lost 376px with the
  chat SHUT (stage 1544/1920, 2184/2560; the 51 board 1904 → 1528 at 1920).
- **Fix:** the `@media (min-width: 1620px)` rail block is DELETED. The chat follows the
  unchanged scene in normal flow at every width.
- **New invariant (the important part):** `layout:social` now asserts `.game-stage` width ==
  `.room-layout` width ±1px AND stage inline offset 0, in EVERY state, on top of the
  closed/open/picker equality. **669 checks.** Each game/viewport also prints `SCENE … board
  WxH` so a shrink is visible as a number.
- **A baseline attempt that did NOT work, do not repeat it:** rendering the harness with
  `region=off` is not a baseline — the media query reserved the rail even with one grid
  child, so both sides were equally narrowed, and King/Deberc showed unrelated ±51px deltas.
  The stage-vs-layout width comparison is the reliable formulation. (`region=off` survives in
  the harness as a debugging aid.)
- **Why no rail exists at all:** every screen is a `min-height: 100vh` column that fills the
  viewport and centres its content, so there is no spare width beside it; an in-flow column
  always takes from the stage, and re-centring to compensate is the shift being prevented. A
  future rail must be earned by a screen DECLARING a smaller desired width, never assumed
  from viewport width.
- Scope B (rich chat) untouched and still green.

### Stage 38.0.16 — stable game stage + combined text/sticker message (COMPLETE, Unreleased)
- Worked from HEAD `7105e1f`. UI + chat transport only: no migration (latest still 0014),
  version 0.4.8, games 7, achievements 52, libc 0, no `package.json` change.
- **Tools, honestly:** the `frontend-design` skill WAS loaded. **Playwright is NOT installed**
  and `npm install` is forbidden, so all browser work used the repo's own CDP harnesses
  (real headless Chrome, real mouse input, real typing) — never SSR or a source scan.
- **Scope A RED (60 violations)** — Durak felt closed → chat open: 649.67→304 (768),
  393.67→304 (1366), 705.67→315.28 (1920), 1065.67→675.28 (2560); `hand.y`/`actions.y` moved
  300–375px; 51 lost 15px of width at 1920 to a new scrollbar.
- **Root cause (NOT a max-height):** every screen is a `min-height: 100vh` flex column whose
  board is `flex: 1 1 auto`, and `socialSlot` was a sibling INSIDE it → the panel's height
  came straight out of the board.
- **Fix:** `.room-layout` = `.game-stage` + `.social-region` (`OnlineGame.roomLayout()`
  wraps every in-room branch). The control ROW stays in the game (always rendered → constant
  cost); the chat panel + utility panel `createPortal` into `#social-region`
  (`SOCIAL_REGION_ID`). ≥1620px = a RESERVED 22.5rem rail (900 stage + 2×360), so opening the
  chat never adds a column; below that the region follows the whole scene in normal flow.
  `html { scrollbar-gutter: stable }` kills the scrollbar shift.
- **GREEN:** all three states identical to the pixel in all 7 games × 6 viewports × LTR/RTL.
  Gate `layout:social` = **501 checks** (was 228): `STAGE_GEO` per game + `geoDiff()` in PAGE
  coordinates (rect + scroll — below the rail breakpoint the page really does scroll between
  states, and a viewport-relative rect would read that as a layout change).
- **Scope B:** `SEND_CHAT` gained an optional `mediaId`; `handleChat` resolves it via
  `getChatMedia` and mints ONE message/id/history entry/rate-limit slot. Unknown id blocks the
  whole message; empty+no-media is `BAD_MESSAGE`; the URL rule is unchanged (censored to
  `[link]`, NOT blocked — a test that assumed otherwise was wrong). Composer: a sticker
  attaches to a draft (`attachment` state, preview + remove), replaces on re-pick, and Send
  posts one combined message; with no draft it still sends media-only. `ChatRow` renders text
  and media in ONE bubble. Tests: `src/net/richChatMessage.test.ts` (13).
- **Scope C:** `scripts/social-shots.mjs` rebuilt on the layout harness — strict (a missing
  element FAILS and exits non-zero, the old one silently passed), 30 shots covering
  closed/open/picker/combined/sent for Durak/51/Poker at 390 and 1920.
- Contract tests updated for the new shape: `{chatPanel}` now renders twice in SOURCE (portal
  arm + in-flow fallback — one expression, never two panels); `onMouseDown={keepFocus}` count
  3→4 (remove-attachment); `.chat-panel {` must be matched with `/^\.chat-panel \{/m` because
  the rail override `.social-region .chat-panel {` contains that substring.

### Stage 38.0.15 — ONE emoji set, contextual destination (COMPLETE, Unreleased)
- Two passes. Pass 1 (`12cef31`) split the emoji into two labelled rows and the owner
  REJECTED it: two rows = every emoji twice on screen. Pass 2 (this one) is the accepted
  shape. UI only: no migration (latest still 0014), version 0.4.8, games 7, achievements 52,
  libc 0, no `package.json` change.
- **Owner report (pass 1):** typing in the chat and then adding an emoji sent it instead of
  appending it. **Investigation (do not re-run blind):** the focused branch was NOT broken —
  measured on the REAL branches (`social-games.html`, real CDP mouse + `Input.insertText`,
  390×844, with and without `__pushState()`), King/Durak/51/Poker all turned `привіт` into
  `привіт👍`, sent nothing and kept focus. The defect was that the destination came from
  `document.activeElement`, which the player cannot see: any ordinary blur (scroll/tap the
  history, the phone dismissing the keyboard, a tap on the table) flipped the same tap into a
  table reaction with the draft left unsent.
- **Owner ruling (pass 2):** ONE emoji set, no split, contextual behaviour, and the intent
  read at the START of the press.
- **RED, measured at `12cef31`** on real Durak/51/Poker × 360/390 × LTR/RTL:
  `emojiContainers` **2**, `emojiButtons` **14** for 7 REACTIONS, every emoji duplicated,
  both headings on screen (11/12 combos; the 12th died on a CDP timeout in the harness).
- **GREEN, same matrix:** `emojiContainers` **1**, `emojiButtons` **7** = `REACTIONS.length`,
  `unique` 7, `headings` 0, no destination text, `stickers` 253.
- **The shape:** ONE `.chat-picker__emoji` div, ONE `REACTIONS.map`, one button per emoji.
  `emojiRow`, `.chat-picker__section`, `.chat-picker__hint`, `reaction-bar__emojis*` and the
  `chat.emojiTo{Message,Table}` keys are DELETED in all four languages — not hidden.
- **The rule:** `intentRef` is captured on **`pointerdown`** (`captureIntent` → `isTyping()`),
  the first event of the gesture, and merely SPENT on click by `pickEmoji` (`intentRef.current
  ?? isTyping()`, then cleared) → typing ? `insertEmoji` : `react`. `pointerdown` matters
  because on a phone the tap itself can dismiss the keyboard, and a blur landing between the
  finger and the `click` would otherwise flip a destination the player already chose.
  `keepFocus` (mousedown `preventDefault`) still guards the opener, the emoji and the sticker
  thumb — 3 uses; it is what stops the button taking the caret. NOTE: `keepFocus` stays on
  **mousedown**, never `pointerdown` — cancelling pointerdown would kill touch scrolling in
  the sticker grid.
- **Gate `layout:social` = 228 checks.** PROBE §3b counts emoji containers BY SHAPE
  (`new Set(btns.map((b) => b.parentElement))`, so a duplicate fails whatever it is called),
  plus `.chat-picker__emoji` === 1, no duplicated emoji, no heading element, no destination
  text, 44px targets. Behaviours on the REAL branches: full set (`typing-caret`,
  `blurred-draft`, `blurred-empty`, `opened-while-typing`, `focus-switch`, `sticker`) at
  390 LTR; the two branch-deciding ones at 360 and in Arabic RTL. The reduced set is PRINTED
  (`behaviour: …`) so nothing is capped silently.
  **Gotcha kept from pass 1:** `CDP.click` centres the target inside its own scrollable
  ancestor — `scrollIntoView` alone scrolled the PAGE at 1366 and left the first sticker
  clipped below the picker (thumb top 839 vs picker bottom 828, `scrollTop` 0).
- Tests: `roomSocialUnified.test.ts` — a 38.0.15-corrective block (one container, one map,
  labels deleted, pointerdown intent, insert-vs-react bodies) with a `fnBody` helper, because
  `[^]*?` in a source regex spans the whole file; count on `code` (comments stripped) or a
  comment mentioning `REACTIONS.map` inflates it. `roomSocialWiring.test.ts` updated;
  `fiftyone-layout-qa.mjs` `4p-emoji-click` back to `.reaction-bar__btn`.
- **Known stale, untouched:** `scripts/social-shots.mjs` still drives `.chat-dialog` /
  `.chat-media-btn` / `.social-controls--raised`, all deleted back in 38.0.13/38.0.14. It is a
  screenshot helper, not a gate; it was already broken before this stage.

### Stage 38.0.14 — the chat is NON-MODAL, in normal flow (COMPLETE, Unreleased)
- Worked from HEAD `8523361`. **CORRECTS Stage 38.0.13**: making the one canonical chat a
  MODAL broke the live game. UI only: no migration (latest still 0014), version 0.4.8,
  games 7, achievements 52, libc 0, no `package.json` change.
- **RED (383 violations, 7 real online branches × 4 viewports).** `chat-backdrop` 28×
  (`390x844 rgba(0,0,0,.62)`), `chat-aria-modal` 28×, `scroll-locked: html overflow=hidden`
  28×, `chat-in-viewport-overlay` 28×, `chat-over-gameplay` 63× (390 Durak `.durak-board
  371x205`, `.durak-controls 371x42`, `.hand-reorder-wrap 371x233`; 51 `.fiftyone-melds
  374x216`, `.fiftyone-actions 374x48`), `tap-swallowed` 146×, and the decisive one:
  **clicking a legal card/action with the chat open reached the game 0x (expected 1)** in
  Durak/51/Poker at every viewport, while the timer kept running; the click hit the
  backdrop, which CLOSED the chat.
- **Root cause:** fixed full-viewport backdrop (dims + intercepts) + `aria-modal` +
  `documentElement{overflow:hidden}` (added in 38.0.13 to equalise geometry).
- **The fix:** ONE `room-social` column in NORMAL FLOW — `room-social__bar` (timer,
  utilitySlot, voice, 💬, leave, dangerSlot) + utilityPanelSlot + `chat-panel` section
  (`aria-label`, NOT `role=dialog`). No backdrop / aria-modal / focus trap / scroll lock /
  fixed positioning. Panel capped `min(46vh,24rem)`, `34rem` from 900px, safe-area padding.
  `scrollIntoView({block:'nearest'})` once on open (scrolls the PAGE, never freezes it).
- **`variant` DELETED** (`floating|docked|sheet`), and with it `.social-controls*`,
  `.social-menu*`, `.social-sheet*`, `.chat-drawer*`, `.chat-dialog*`. Voice / utility /
  quit are ordinary members of the one row, so 51 needs no modal sheet.
- **Generic slot in all 7 screens:** `GameScreen` (King), Durak, Deberc, Tarneeb,
  Preferans, FiftyOne (was `menuSlot`), Poker — each takes `socialSlot?: ReactNode` and
  renders it after the public table, before the hand/actions. No screen imports RoomSocial.
  King travels via **`GameContext.socialSlot`** (GameRouter → `<GameScreen socialSlot/>`;
  the six short review screens get it appended in flow). `LocalGame` gets nothing.
- **Trade-off, deliberate:** on a tall board the hand ends up below the fold with the chat
  open — reachable by scrolling, which the owner's spec explicitly allows. A desktop grid
  sidecar was rejected (no proven free column in any of the seven screens; per-game
  sidecars would recreate the 38.0.13 divergence).
- **Gate `layout:social` = 195 checks**: PHASE A the isolated harness (now one in-flow
  layout, no variant matrix), PHASE B all SEVEN real branches. Per game it asserts no
  backdrop / no aria-modal / no scroll lock / no out-of-flow position / no intersection
  with any gameplay zone / no swallowed `elementFromPoint` / no page overflow, at
  360/390/768/1366 LTR+RTL; for Durak/51/Poker it scrolls a LEGAL control into view, clicks
  it with real mouse input and asserts the game callback fired exactly once, the chat
  survived the move AND a simulated STATE_UPDATE, and the timer advanced.
  **Gotcha:** `CDP.click` must `scrollIntoView` first — with an in-flow cluster a control
  can sit below the fold and a click at off-screen coordinates silently misses (this is
  what made Deberc's picker look "not open").
- Tests: `roomSocialUnified.test.ts` rewritten for 38.0.14 (25); `roomSocialSheet.test.ts`
  DELETED (the variant is gone); `pokerSocialDock.test.ts`, `permanentLeaveUi.test.ts`,
  `mobileSafeArea.test.ts`, `stage297Fixes.test.ts`, `roomSocialWiring.test.ts`,
  `actionLog.test.ts`, `fiftyOneMobileLayout.test.ts`, `fiftyOneStage3809.test.ts` updated.

### Stage 38.0.13 — ONE chat dialog + focus-based emoji (COMPLETE, Unreleased)
> **Corrected by Stage 38.0.14 (above):** one canonical chat was right; making it a modal
> was not — it blocked the live game.
- Worked from HEAD `75a3b6d`. **CORRECTS Stage 38.0.12's claim that identical chat FUNCTION
  meant an identical chat.** It did not: 38.0.12 shared the chat's inner parts (`chatPanel`)
  but left `variant` choosing the whole SHELL, so the seven games still opened visibly and
  geometrically different chats. UI only: no migration (latest still 0014), version 0.4.8,
  games 7, achievements 52, libc 0, no `package.json` change.
- **RED (measured in a real browser at `75a3b6d`, 467 violations).** The gate now mounts the
  REAL online branches (`scripts/layout-harness/social-games.{html,tsx}`): Durak +
  `DurakGameScreen`, 51 + `FiftyOneGameScreen`, Poker + `PokerGameScreen`. At 390:
  `durak .chat-drawer 320x844@70,0 r=0 no-backdrop` | `fiftyone .social-sheet 390x544@0,300
  r=16/16/0/0 backdrop` | `poker .chat-drawer 371x400@10,617 r=11.2px no-backdrop`; different
  child DOM too. Plus `picker-mode-switch: chat-picker__mode|data-mode="message"|"table"` and
  **`the picker button STOLE focus (active=… chat-picker-btn)`** — which is exactly why a
  naive `document.activeElement` check could not have implemented the new rule.
- **Root cause:** `variant` conflated *where the launcher lives* with *what the chat looks
  like*. Fix: ONE `chatDialog` declared once and rendered by every variant; `variant` now
  positions launchers only.
- **The dialog:** `chat-dialog-backdrop` (fixed, inset 0, rgba(0,0,0,.62)) → `chat-dialog`
  (`min(100%,32rem)` × `min(80vh,34rem)`, safe-area padding, bottom sheet on a phone, centred
  card from `700px`) → head (`💬 Chat` + ✕) → `chat-dialog__list` (6.5rem floor) →
  `chat-dialog__compose` → bounded `chat-picker`. `.chat-drawer*` is gone from TSX and CSS.
  AFTER, identical for all three games at every viewport LTR+RTL: **360×544@0,256 (360),
  390×544@0,300 (390), 512×544@128,240 (768), 512×544@427,178 (1366)**.
- **Scroll lock:** while chat is open `documentElement` gets `overflow:hidden` + matching
  `padding-inline-end`. It is modal correctness AND the last 7px of geometry: a fixed dialog
  centres on the ICB, which excludes a classic scrollbar, so Poker (its screen overflows at
  1366) drew the dialog at l=420 vs Durak/51's 427 until the lock removed the scrollbar.
- **`sheet` variant now has TWO launchers:** 💬 (the shared dialog) and ☰ (voice /
  `utilityPanelSlot` / `dangerSlot`). Without the second one 51 would lose voice + "Quit for
  good", which used to live in the chat sheet's footer. Poker's utility panel keeps its own
  docked shell — only the CHAT is unified.
- **`PickerMode` DELETED** (type, state, both buttons, CSS, and `chat.emojiMode/emojiToMessage/
  emojiToTable` ×4 languages). Replaced by focus: `onFocus/onBlur` → `focusedRef` (read live at
  click time) + `inputFocused` (drives the inert `chat-picker__hint`, `pointer-events:none`).
  Focused → splice at `selectionStart/End`, caret follows, nothing sent, focus kept. Blurred →
  `onReact` once, seat-anchored, draft untouched. **`text.length` decides nothing.**
  `keepFocus` cancels `mousedown` on the picker button, every emoji and every sticker cell
  (blocks the focus change on desktop AND touch, click still fires); `closePicker` only pulls
  focus back to its button when the field does not hold it.
- **Gate `npm run layout:social` rebuilt: 155 checks.** PHASE A = the isolated variant harness;
  PHASE B = the three real branches, compared field by field (cls/position/radius/backdrop/
  child DOM/w/h/l/t) and replayed through focused-caret, blurred-empty, blurred-draft,
  focus-switch and sticker scenarios. Behaviour is driven with REAL `Input.dispatchMouseEvent`
  + `Input.insertText`, because `el.click()` cannot move focus.
  **Gotcha:** a headless page has no system focus, so `el.focus()` sets `activeElement` WITHOUT
  firing the event React listens to — both this gate and `layout:fiftyone` now enable
  `Emulation.setFocusEmulationEnabled`. 51's gate also gained a `focus:<sel>` click step and
  moved `4p-confirm` to `panel=utility` (permleave lives in the ☰ menu now).
- Tests: `roomSocialUnified.test.ts` rewritten for 38.0.13 (30, incl. byte-identical dialog
  markup across variants); `roomSocialSheet.test.ts` (two launchers, chat = shared dialog, menu
  = sheet); `pokerSocialDock.test.ts`, `fiftyOneStage3809.test.ts`, `roomSocialWiring.test.ts`,
  `fiftyOneMobileLayout.test.ts` updated.
- **Gates:** `npm run verify` PASS; `layout:social` **155 OK**; `layout:fiftyone` **156 OK**;
  `layout:poker` **228 OK**; after-screenshots reviewed at 360/390/1366 for Durak, 51 and Poker
  incl. Arabic RTL; `git diff --check` clean; libc 0; no dependency/lockfile drift.

### Stage 38.0.12 (unification) — ONE social contract for all 7 games (COMPLETE, Unreleased)
> **Superseded in part by Stage 38.0.13 (above).** What follows unified the chat's INSIDE
> only. The wrapper it calls "the only difference" was in fact the owner-visible defect, and
> the two explicit emoji modes described below have been deleted in favour of focus.
- Worked from HEAD `d44171b`. **CORRECTS that stage's claim that 51 deliberately differs from
  the other games** — it was an owner FAIL, not a decision. UI only: no migration (0014),
  version 0.4.8, games 7, achievements 52, libc 0. `package.json` gained ONE script
  (`layout:social`); no dependency change.
- **RED (measured, kept as permanent tests).** (a) `src/ui/online/roomSocialUnified.test.ts`
  failed **11 contracts** on d44171b: `floating still has a standalone reactions button`,
  `floating picker button: expected 0 to be 1` (the six games' chat had NO emoji at all), no
  mode switch anywhere ⇒ **51's chat picker could not send a table reaction**. (b) the new
  browser gate reported `outer-reactions-control: 1` + `picker-button-missing` for
  floating/docked at every viewport. (c) 51's own gate, once it measured the VISIBLE band
  instead of the element box, showed the conversation collapsing to **80px (15%) at 360,
  65px (12%) at 390, 4px at 768 and 0px at 1920/2560** with the picker open.
- **Root cause of (c):** `.chat-picker { max-height: 34vh }` is a VIEWPORT fraction while the
  sheet is capped at `min(80vh, 34rem)`; on a tall screen the picker ate the whole fixed-height
  panel. Plus the list was `flex: 0 0 auto` with no floor.
- **The contract now (identical in floating/docked/sheet):** one outer 💬 control (+ the
  caller's `utilitySlot`); `SocialPanel` = `none|chat|utility`; ONE `chatPanel` (list →
  composer → picker) defined once and rendered by all three wrappers; the picker is a bounded
  SIBLING (`max-height: min(30vh, 210px)`, `flex: 0 1 auto; min-height: 0`) and the list holds
  a `6.5rem` floor, so a short panel shrinks the PICKER. Docked cap raised
  `min(42vh,20rem)` → `min(56vh,25rem)`. AFTER: history **142px (sheet) / 104px (docked) /
  467–691px (floating)** with the picker open.
- **Two EXPLICIT emoji actions** via `chat-picker__mode` (`aria-pressed`, `data-mode`):
  `insertEmoji` splices at `selectionStart/End` + restores the caret; `react` = the existing
  Stage 7 `onReact` (seat-anchored via `reactionAnchorForSender`, duplicate names safe, no new
  transport). No send path closes anything; Escape peels lightbox → picker → chat.
- **New generic gate `npm run layout:social`** (`scripts/social-layout-qa.mjs` +
  `scripts/layout-harness/social.{html,tsx}`): 3 variants × 9 scenarios × 4 viewports =
  **108 checks**, LTR + Arabic RTL, with REAL clicks against recorded callbacks (emoji→message
  inserts at the caret and sends nothing; emoji→table fires `onReact` exactly once and leaves
  the text alone; sticker fires once; none closes anything).
  **Gotcha:** the floating drawer and the modal sheet are overlays BY DESIGN — only the DOCKED
  panel may never intersect the action row; the first version of the probe flagged all three.
- Removed: `roomSocialSheetSections.test.ts` (superseded), the `reaction-bar` panels,
  `chat-media-picker`, `chat-emoji-btn`/`chat-media-btn`, `social-sheet__body` as the chat
  scroller. i18n +3 keys ×4 (`chat.emojiMode/emojiToMessage/emojiToTable`).
- **Gates:** `npm run verify` PASS (**292 files / 3559 tests** + build + E2E); `layout:social`
  108 OK; `layout:fiftyone` 150 OK; `layout:poker` 228 OK; screenshots reviewed at 360/390 for
  floating (King/Durak/…), docked (Poker), sheet (51) and Arabic RTL; `git diff --check` clean;
  libc 0; no dependency drift.

### Stage 39.0 — table redesign 1/4: the shared-shell idea, piloted on Fifty-One (COMPLETE, Unreleased)
- Owner decision 2026-10-12: release v0.5.0 first (done, tag `v0.5.0`, commit `2af4ef7`), then a
  full redesign of the game tables — players complain about phones / small screens, 51 most.
- **Measured before (harness, 4p / 4 melds / 8 cards):** document 1.94 screens at 360×640, 1.55
  at 360×800, 1.51 at 390×844, **3.44 at 667×375**, 2.51 at 844×390, 1.13 at 768×1024, 1.04 at
  1366×768. Hand top 944px, actions 1185px. **After: 1.00 at every size**, also with `hand=14`
  and `melds=heavy` (8 melds).
- **Root cause (applies to all 7 games, only 51 fixed so far):** every game screen is a
  `min-height: 100vh` flow column with nothing pinned; breakpoints are by WIDTH only (17 of them,
  none by height/orientation), so phone landscape got the 78px desktop cards.
- **The shell (51):** `.fiftyone-screen` has `height: 100dvh; overflow: hidden`; children are
  `flex: 0 0 auto` except `.fiftyone-table` (`flex: 1 1 0; min-height: 0; overflow-y: auto`) —
  the ONE flexible band and the ONE scroller. DOM order = budget order: topbar → scoreboard →
  table (melds) → `{socialSlot}` → `.fiftyone-dock` (desk = piles + prompt, builders, hand) →
  actions. Card sizes: `--card-w: clamp(46px, min(15vw, 10dvh), 78px)` scoped to the dock;
  meld cards `clamp(40px, min(12.5vw, 11dvh), 58px)`. Landscape = `@media (orientation:
  landscape) and (max-height: 520px)` grid (`top score social / table / dock actions`).
- **Why this does NOT break the chat contract (38.0.14 / 38.0.16):** the chat panel is portaled
  to `.social-region`, a SIBLING of `.game-stage`, so a closed one-viewport stage is exactly the
  "stage that never shrinks" that contract wants. `layout:social` passes untouched.
- **Hand fan:** `HandReorderTray layout="fan"` (default stays `wrap`; the other 5 users are
  unchanged). Slots are `flex: 1 1 0; min-width: 0` strips whose card overflows under the next
  slot, last slot full width — overlap needs no arithmetic. Rows come from pure
  `fanRowCapacity` / `fanRows` (30px minimum strip; two rows max; never two below 480px tall).
  Forced `direction: ltr` (the index is the top-LEFT corner).
- **Meld fan reverses an older rule ON PURPOSE.** 30.14 / 38.0.4 forbade any overlap between
  meld cards (that overlap was a slot/card size disagreement). The fan is one declared fraction
  `--f51-meld-overlap: 0.5` on one margin; tap spreads a meld to the old gapped, wrapping look
  (`.fiftyone-meld--open`). If the owner rejects fans, set the overlap to 0 and restore
  `flex-wrap: wrap` — the shell does not depend on it.
- **Gotcha:** `CardView` renders a `<button>`, so the meld tap target is an absolute overlay
  SIBLING (`.fiftyone-meld__hit`), never a parent of the cards.
- **Gate:** `layout:fiftyone` 144 → **232 checks**, + fold budget, + 360×640 and 667×375, +
  `hand=14` / `melds=heavy` harness params. The harness now wraps the screen in `.room-layout`
  + `.social-region` (without the region RoomSocial renders its panel inline, which production
  never does).
- **NOT done / next:** stage 2 = measure the other six games with the same fold-budget probe,
  then move them onto the shell (trick games first, then Durak, then Poker); stage 3 = delete
  per-game layout CSS + unify tokens. Open polish for 51: the room control row costs 48px in
  portrait; desktop could use larger meld cards. Real-phone check by the owner still owed.

### Stage 39.1 — Fifty-One folds closed melds (COMPLETE, Unreleased)
- Owner request 2026-10-12: hide combinations that can no longer be extended (e.g. four nines
  without a joker) and show them on a button.
- Pure `isMeldClosed(cards)` in `src/games/fiftyOne/melds.ts`: valid meld, NO joker (a joker can
  still be bought back), and `legalLayoffPlacements` returns nothing for a joker and for each of
  the 52 rank×suit probes. An invalid meld is reported open. A test cross-checks it against the
  lay-off helper for every card in both directions.
- UI: `showClosed` (default false) + a full-width `.fiftyone-closed-toggle` at the top of the
  table band with the count; a group whose melds are all closed disappears; the owner total
  still sums every meld. i18n `fiftyOne.closedShow` / `closedHide` ×4. Display only — nothing
  dispatched, no server/protocol change.
- Fixture note: the shared layout-test fixture's four sixes became three (four is now folded);
  `layout:fiftyone` has an unfold scenario → 240 checks.

### Stage 39.2 — table redesign 2/4: the shared shell + four games (COMPLETE, Unreleased)
- `src/styles/table-shell.css` (imported LAST in App.css): `.screen.table-shell` = `height:
  100dvh; min-height: 0; overflow-y: auto` (the stage SCROLLS as a last resort, it never clips);
  children `flex: 0 0 auto`; the one `.table-shell__table` child is `flex: 1 1 0` with floor
  `--shell-table-min` (default 10rem; Preferans 7.5rem). Scoped `--card-w` /
  `--card-w-table` follow `min(vw, dvh)`. Landscape (`orientation: landscape` + `max-height:
  520px`): grid, table col 1 rows 1–9, hand col 1 row 10, everything else col 2, `.room-social`
  col 2 row 10. `row-gap` must stay 0 (eight empty auto tracks would each add a gap).
- Opt-in per game = THREE edits: `table-shell` on the root, `table-shell__table` on the board,
  `layout="fan"` on `HandReorderTray`. Done for Tarneeb, Preferans, Deberc, Durak.
  Durak/Deberc keep the literal `durak-board durak-board--${…}` substring (a wiring test pins it).
- Measured (`node scripts/fold-audit.mjs`), screens before → after at 360×640 / 667×375:
  Tarneeb 1.51→1.00 / 2.17→1.00; Preferans 1.65→1.00 / 2.66→1.00*; Deberc 1.24→1.00 /
  1.54→1.00; Durak 1.11→1.00 / 1.51→1.00. *Known debt: Preferans phone landscape on the
  viewer's own auction turn still scrolls up to ~91px (five-row ladder); listed in `ON_SHELL`.
- Removed the stale `padding-right: 7rem` on Tarneeb/Preferans online action bars (it reserved
  room for the social cluster that stopped floating in 38.0.14).
- New gate `npm run layout:fold` (33 checks). `layout:social` (771) passes unchanged.
- **Harness caveat:** the fold audit measures ONE scene per game (the social-games harness
  default). Tall transient bars (Tarneeb bid bar on the viewer's turn, Deberc declare) are NOT
  measured — the safety-valve scroll covers them, but they are unproven.
- **Next:** King (GameRouter: header + mode banner + oval + turn banner + buttons + wrapped
  hand; 1.41 screens at 360×800, 3.07 at 667×375) and Poker (table + a ~290px betting panel;
  1.27 at 360×640, 2.19 at 667×375), then stage 3 cleanup (move 51 onto the shared class,
  delete per-game layout CSS).

### Stage 39.3 — table redesign 3/4: Poker and King on the shell (COMPLETE, Unreleased)
- All seven games are now on `.table-shell`; `layout:fold` asserts 47 game×viewport checks
  (only known debt: Preferans phone landscape on the viewer's own auction turn).
- **Poker** (1.27→1.00 at 360×640, 2.19→1.00 at 667×375): `.poker-table-wrap` is the table
  band; `.poker-table { height: auto }` (the old `clamp(360px, 58vh, 520px)` could give nothing
  back). Wager controls on a grid (`presets` / `amount slider go`; landscape `amount go` /
  `slider`). `--shell-table-min: 23rem` — found EMPIRICALLY with `layout:poker`: lower and the
  side seats sit on the board when the in-stage history/rebuy panel is open.
  The felt is a size container (`container-type: size`) and seat/board cards use `cqh`, capped
  at their old sizes; `.poker-pod--me` cards are exempt (the viewer's hole cards must be read).
  **Gotcha:** a wrapping row inside a column-WRAP flex parent is sized as if it wrapped at
  min-content — `.poker-actions__primary` measured 96px for one 44px row until both got
  `flex-wrap: nowrap`. Also the hero `.btn--primary` was 94px tall in that row.
- **King** (1.41→1.00 at 360×800, 3.07→1.00 at 667×375): BOTH `GameScreen` and
  `OnlineWaitingScreen` opt in (same layout, or the table jumps when the turn passes).
  `PlayerHand` got a `layout` prop. `.game-body` is the table band; `.table` drops its 7:5
  aspect + 280px floor inside the shell. Footer is a wrapping row (buttons share a row); in
  landscape `.game-footer { display: contents }` so its children join the shell grid.
- **Harness caveat (King):** the social-games King scene advances on its own, so the audit may
  catch the acting view or the AI-thinking placeholder; the probe accepts either.
- **Next (stage 4 / cleanup):** move Fifty-One from its private shell CSS onto `.table-shell`,
  delete the now-dead per-game `min-height: 100vh` + width-breakpoint layout rules, unify card
  size tokens; owner real-phone pass for all seven games.

### Stage 39.4 — a card showed its artwork AND its text fallback (COMPLETE, Unreleased)
- Owner bug with two phone screenshots: "cards overlap" — a 51 meld card, the discard top and a
  hand card each had a large suit glyph + extra indices over the artwork. NOT two cards: one
  `CardView` with both layers visible.
- **Root cause (shared `CardView`, all games; pre-existing since Stage 25.8):** load state was
  two booleans reset by `useEffect(() => { setArtFailed(false); setArtLoaded(false); },
  [artUrl])`. Effects run after commit; a CACHED image can fire `load` first, so the mount
  effect reset "loaded" on an already-painted image. The `<img>` stayed (it renders on
  `attemptArt`), `.card--art` came off, and the fallback spans drew over the art. Any remount
  triggers it; the fan tray (cards moving between rows) made it far more frequent.
- **Fix:** state keyed by URL (`loadedUrl` / `failedUrl`; `artLoaded = loadedUrl === artUrl`) —
  nothing to reset, so nothing can reset late. Plus an effect that asks the element
  (`img.complete && naturalWidth > 0`) for an image complete before `onLoad` attached.
- **Proof:** `layout:fiftyone` now checks every `.card` (`text-over-art`): against the old
  component **111** hits, against the fix **0**.
- Lesson: a "reset on prop change" effect races with any event that can fire before effects run.

### Stage 39.5 — table redesign debts: the tall moments (COMPLETE, Unreleased)
- The 39.2/39.3 audit measured ONE scene per game (its opening state). Added named scenes to
  `scripts/layout-harness/social-games.tsx` (`?scene=`): king `myturn` / `wait`, tarneeb `mybid`,
  deberc `declare`; `fold-audit.mjs` has a row per scene (`gameOf(tag)` maps it to its game).
  King's default scene was NON-DETERMINISTIC (random opening leader) — always use a scene.
- Found (hand px below the fold) → all now 0: tarneeb-mybid 39 @360×640, 38 @667×375, 23
  @844×390; deberc-declare 73 @360×640; king myturn 16 @667×375; preferans 91 @667×375, 59
  @844×390. `layout:fold` = 70 checks, `ON_SHELL` debt list EMPTY (the gate fails if a listed
  debt starts to fit, so the list can only shrink).
- **Landscape pattern for a tall action bar:** put it in the HAND's grid row (`grid-column: 2;
  grid-row: 10`) and turn `.room-social` into an ordinary side-column row. The row grows to the
  bar's height and the table gives the difference back. Used for `.preferans-bidbar` /
  `.preferans-declarebar` and `.tarneeb-bidbar` / `.tarneeb-trumpbar`.
- Deberc: score strip `nowrap`; the team name is wrapped in `.deberc-scores__name` (ellipsis)
  so the score never truncates; chips have a 6.5rem floor (with `min-width: 0` on the chip the
  score slid OUT of it); strip needs `width: 100%` (as a centred flex item it was max-content
  wide and nothing could shrink). Declare + Skip share a row.
- Tarneeb: `--shell-table-min: 8.5rem`, bid buttons `clamp(2.2rem, 5.2dvh, 2.6rem)`, the board
  is a size container and seats tighten under 170px of felt, portrait gap 0.3rem under 700px.
- **Checked and NOT a redesign regression:** Deberc's left seat overlapping the deck/trump at
  360px with a long name + DEALER/MAKER badges — identical in the committed pre-39.5 build
  (the centre reserves `clamp(2.3rem, 13vw, 3.6rem)` per side seat; the seat's count row and
  badges are wider). Left as is; needs a seat redesign, not a height fix.
- **Not done:** the 48px room-control row in Fifty-One portrait (no place for three 44px
  buttons that does not squeeze the prompt at 360px). Still nothing verified on a real phone.

### Stage 39.6 — table redesign 4/4: cleanup (COMPLETE)
- Fifty-One moved from its private shell rules onto the shared `.table-shell` +
  `.table-shell__table`. `fiftyone.css` keeps only what is its own: `--shell-table-min: 6rem`
  (its table scrolls, so a low floor is fine), the table's `overflow-y: auto` + look, the dock,
  and its OWN landscape grid. That grid must out-rank the shell's generic two-column grid, so
  every band is addressed as `.screen.table-shell.fiftyone-screen > .band` (4 classes) with a
  named `grid-area`, plus `> * { margin: 0 }`.
- Behaviour change worth knowing: 51 used `overflow: hidden` on the stage; it now has the
  shell's `overflow-y: auto` (never clips a control; scrolls as a last resort).
- Pruned 45 dead rules with a brace-aware script (dead = no component references the class as
  a whole token and it is not built dynamically): `.durak-hand`, `.durak-status*`,
  `.tarneeb-hand`, `.preferans-hand`, `.poker-seats` / `.poker-seat*` / `.poker-result*`,
  `.fiftyone-topbar__menu`, `.player-hand--scroll` + `.game-footer .player-hand`; motion.css
  `:where(.player-hand, .durak-hand, .tarneeb-hand)` → `:where(.player-hand)` (Kitty screen).
- NOT removed, deliberately: per-game root `min-height: 100vh` (the `*Finished` screens share
  the root class and are not on the shell); `:root` card tokens + the ≤600/≤390 overrides in
  screens.css (King's kitty / mode / trick-complete screens and tutorials read them); other
  dead classes outside the table sheets (lobby/stats/scoreboard) — a separate cleanup.
- Stale shot scripts still name removed classes (`deberc-shots`, `tarneeb*-shots`,
  `preferans*-shots`, `visual-qa`) — they are manual screenshot tools, not gates; not updated.

### Stage 40.0 — the redesign's leftover debts (COMPLETE, Unreleased)
- **51 portrait control row.** `.table-shell.fiftyone-screen > .room-social` has `height: 0`;
  its bar hangs over the top of the dock at the inline end (`flex: 0 0 auto` or it collapses
  into the zero-height column), `max-width` = stage minus the two piles. The prompt gets
  `margin-top: calc(48px - 0.35rem)` via `.room-social ~ .fiftyone-dock .fiftyone-prompt` —
  a MARGIN, because `layout:fiftyone` treats the prompt's box as content the controls may not
  cover (padding failed 76 checks as `social-over-content`). `--f51-pile-w` moved from the
  dock to the screen. Landscape resets all of it. Table 249→297px at 360×640. No DOM change.
- The `social-games` harness gave 51's control row a timer production does not (it drew
  0:30 twice); the harness now mirrors `OnlineGame.tsx`.
- **Deberc ≤400px:** seats 6rem→4.7rem, centre `padding-inline: 4.5rem`, deck column
  `minmax(min-content, 1fr)`.
- **Text floor 12px.** 48 `font-size` declarations under 0.75rem raised in the table sheets
  (+ `.social-fab__badge`, `.tag`). `fold-audit.mjs` walks the stage's text nodes and
  `--assert` fails on any rendered size under 12px (`.card`, `aria-hidden`, `.sr-only`
  exempt). Poker pods at ≤400px got `line-height: 1.05` — without it `layout:poker` failed
  4 checks (pod over board by 2×5px with the history open).
- Pruned 67 dead rules outside the table sheets with the same brace-aware script. KEPT
  although no component names them literally: `poker-recovery-banner--*`,
  `room-layout--sidecar-*`, `*--in_game` (built dynamically), and anything a test names.
- Shot scripts: `.durak-hand` / `.tarneeb-hand` / `.preferans-hand` → `.hand-reorder-wrap`.
  Syntax-checked only, NOT run.
- Pins: `src/styles/tableTextFloor.test.ts`.

### Stage 40.1 — operations (COMPLETE in code, Unreleased; three owner actions pending)
- **Migration ledger.** `server/db/migrationLedger.ts` (pure: checksum with CRLF→LF,
  `planMigrations`, `summarizeLedger`) + `migrate.ts` (creates `schema_migrations` itself —
  NOT a numbered file, so the count stays 15; one transaction per file + ledger row).
  `probeMigrationLedger` in `client.ts` (30s cache; 42P01 → `unrecorded`).
  Diagnostics: `migrations` + `rooms.storage`. Verified live on a throwaway Postgres 16 in
  Docker: fresh DB, re-run (0 applied), ledger dropped on a migrated DB (15 re-applied), and
  the endpoint in all three states. Production reads `unrecorded` until the owner runs
  `db:migrate` once.
- **Deploy after CI:** `render.yaml` `autoDeployTrigger: checksPass` (the Blueprint spec's
  replacement for the deprecated `autoDeploy`). The prod service looks hand-made (it runs
  Docker while the file says `runtime: node`), so this likely needs the dashboard toggle.
- **TURN:** `turnRestConfig` / `mintTurnCredential` in `server/voiceIce.ts`
  (username `<expiry>:cardmajlis`, credential base64 HMAC-SHA1). No TURN server exists.
- **Room storage on prod:** ALREADY Postgres. The live `/health/diagnostics` at commit
  `7f4e5b4` reads `rooms.storage: "pg"` — the audit's "keep rooms in Postgres on prod" item
  was done by the owner earlier and simply was not visible from outside. The same response
  reads `migrations.state: "unrecorded"` (expected until `db:migrate` runs once) and
  `voice.ice: "stun_only"`. CI run #253 on `7f4e5b4`: success.
- Local DB recipe used: `docker run -d --rm --name king-ledger-test -e POSTGRES_USER=king
  -e POSTGRES_PASSWORD=king -e POSTGRES_DB=king_test -p 5439:5432 postgres:16`, then
  `DATABASE_URL=postgres://king:king@localhost:5439/king_test npm run db:migrate` and
  `TEST_DATABASE_URL=… npm test`. (`quiz-postgres-1` on :5433 is another project's.)
