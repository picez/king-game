# Card Majlis app polish (Stage 52) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Capacitor Android app feel native and keep players coming back: screen stays on at the table, native share for invites, Midnight splash, tablets can rotate, Play review prompt, in-app updates, silent session renewal, a smaller package, app crash reports into our own admin, and push notifications.

**Architecture:** Native features go through `src/platform/native.ts` `nativePlugin(name)` (web code never imports `@capacitor/*`); every feature is a no-op on the website. Plugins are installed only in `mobile/`. Server changes are additive (old app builds keep working). Push uses FCM HTTP v1 called directly with a service-account JWT signed by `node:crypto` — no new root dependency.

**Tech Stack:** Capacitor 9 (mobile/), React 18 + TS, Node `ws` + Postgres (postgres.js/drizzle), vitest.

**Spec:** owner decisions 2026-12-03 in chat (items 1,2,3,5,6,7,8,9,10,11 approved; vibration rejected) + `docs/superpowers/specs/2026-12-03-capacitor-mobile-apps-design.md` (binding for auth/protocol rules).

## Global Constraints

- Website behaviour unchanged; every feature checks `isNativeApp()` (or is server-side and additive).
- Never `npm install` at the repo root; root `package-lock.json` untouched (`"libc"` count 0). Plugins go in `mobile/package.json` only, same Capacitor major (9) or a community plugin version that declares Capacitor 9 support.
- Player-visible strings through i18n in uk/en/de/ar.
- No third-party analytics/ads. Crash reports and push tokens are our own data: `public/privacy.html` (uk+en) and `docs/store/play-listing.md` must describe them.
- Server protocol additive; `src/net/appProtocolGuard.test.ts` updated deliberately if message types are added.
- Raw SQL binds dates as ISO strings with `::timestamptz` (postgres.js rejects JS Date).
- New migration = `0020_*`; update the docs counters `src/docsConsistency.test.ts` checks.
- Push is OFF unless env `FCM_SERVICE_ACCOUNT` (JSON) is set on the server and `mobile/android/app/google-services.json` exists; both are owner-provided — the build must succeed without them.

## Review Focus

- A player mid-trick backgrounds the app → screen-lock/keep-awake released when leaving the table, never left on in the menu.
- Session renewal must never extend a revoked or expired session, and never turn a cookie session's cookie lifetime inconsistent.
- Crash-report endpoint is unauthenticated-capable → rate-limited, size-capped, deduplicated by fingerprint; no player chat text in reports.
- Push "your turn" must not fire when the player is actively connected and looking at the table; a token belonging to a deleted account is gone (FK cascade).
- Review prompt/in-app update never interrupt a live game.

---

### Task 1: Native plugins, splash, tablet rotation

**Files:** `mobile/package.json` (+lock), `mobile/capacitor.config.ts`, `mobile/android/app/src/main/**` (splash resources, MainActivity orientation), `src/appBuild.test.ts`.

- Install in `mobile/`: `@capacitor/share`, `@capacitor/splash-screen`, `@capacitor/push-notifications`, a keep-awake plugin (`@capacitor-community/keep-awake`), an in-app review plugin (`@capacitor-community/in-app-review`), an in-app update plugin (`@capawesome/capacitor-app-update`). If a community plugin has no Capacitor 9 release, report it and pick the closest maintained alternative (or a ~30-line local Android plugin in `mobile/android`), documenting the choice.
- Push plugin must build without `google-services.json` (Gradle applies the google-services plugin only if the file exists — Capacitor template already guards this; verify).
- Splash: Midnight navy background (same colour as the status bar) with the app icon, auto-hide after the first render (`SplashScreen.hide()` called from `main.tsx` in app mode after render).
- Orientation: remove the manifest portrait lock; in `MainActivity` lock portrait only when `smallestScreenWidthDp < 600` (phones); tablets follow the sensor.
- Tests: `src/appBuild.test.ts` asserts the plugins in `mobile/package.json`, splash config, no manifest-level portrait lock, MainActivity phone-only lock.
- Verify: `npm run build:app && cd mobile && npx cap sync android && cd android && ./gradlew assembleDebug` succeeds.
- Commit `feat(app): native plugins, Midnight splash, tablets can rotate (Stage 52.1)`.

### Task 2: Keep the screen on at the table + native share for invites

**Files:** `src/platform/keepAwake.ts` (+test), `src/platform/share.ts` (+test), wiring in the table screen(s) and `src/ui/online/Lobby.tsx` (invite share).

- `useKeepAwake(active: boolean)`: in the app, `KeepAwake.keepAwake()` while any game table (online or vs bots, incl. solitaire boards) is on screen; `allowSleep()` on leave/unmount and when the app goes to background (`App` `appStateChange`). Web: no-op.
- `shareInvite({ url, text }): Promise<'shared'|'copied'|'failed'>`: app → `Share.share`; web → existing behaviour (navigator.share if present, else copy) unchanged.
- Tests: hook calls keepAwake/allowSleep in order with a fake plugin; share picks the plugin in the app and leaves web untouched.
- Commit `feat(app): screen stays on at the table, native share sheet for invites (Stage 52.2)`.

### Task 3: Silent session renewal

**Files:** `server/db/sessions.ts` (renew), `server/api.ts` (`/api/me` path), tests (unit + DB-gated integration).

- `renewSessionIfDue(tokenHash, now)`: when a valid session has less than half its TTL left, set `expires_at = now + ttl` in one UPDATE that also requires `revoked_at IS NULL AND expires_at > now`. Called from `GET /api/me` for bearer sessions; for cookie sessions also re-send the cookie with the new Max-Age (same flags as `setSessionCookie`).
- Never renews revoked/expired sessions; at most one UPDATE per call.
- Tests: pure "is due" boundary; DB-gated: due session extended, fresh not touched, revoked/expired untouched, cookie re-set header present.
- Commit `feat(server): sessions renew silently while players keep coming back (Stage 52.3)`.

### Task 4: Play review prompt + in-app updates

**Files:** `src/platform/storeFeedback.ts` (+test), wiring in `App.tsx`/result screens.

- Review: count wins (any game, online or bots) in localStorage; after the 3rd win and again only after 20 more, and never more than once per 30 days, call `InAppReview.requestReview()` — only on a result/menu screen, never mid-game.
- Updates: on app start (menu), `AppUpdate.getAppUpdateInfo()`; if a flexible update is available, start it; when downloaded, show a small banner «Оновлення готове — перезапустити» that calls `completeFlexibleUpdate()`. Immediate updates are not used (the 426 gate covers forced updates).
- i18n ×4 for the banner.
- Tests: the pure scheduling decisions (wins thresholds, 30-day cap, not during game) and update-state handling with fake plugins.
- Commit `feat(app): Play review prompt after wins, in-app updates (Stage 52.4)`.

### Task 5: App crash reports into the admin panel

**Files:** `server/api.ts` (`POST /api/app/error`), the existing `server_errors` store (see `server/db/migrations/0015_admin.sql` server_errors + `server/admin/store.ts`), `src/platform/crashReports.ts` (+test), admin list label.

- Client (app only): `window.onerror` + `unhandledrejection` + React error boundary → `{ message, stack (≤4 KB), appVersion, screen }`; dedupe by fingerprint per session, max 5 reports per session; never include chat or player names.
- Server: rate-limited per IP like other unauthenticated posts, body cap 8 KB, stored in `server_errors` with a `source: 'app'` marker (reuse fingerprint grouping; add a column only if needed → migration 0020).
- Admin panel shows app errors alongside server errors with a label.
- privacy.html (uk+en) + play-listing data-safety: "crash logs (app diagnostics) collected, not shared".
- Tests: client dedupe/cap; server validation, size cap, storage call.
- Commit `feat(app): app errors reported to our own admin panel (Stage 52.5)`.

### Task 6: Smaller app package

**Files:** `scripts/build-app.mjs`, card art loading if needed, `src/appBuild.test.ts`.

- In `dist-app`, drop the PNG card faces when the WebP twin exists (the WebView always supports WebP); make sure the app's `<img>` / preload never requests a dropped PNG (in app mode point `src` at the WebP).
- Re-encode card backs (`cards/back`) to WebP if they are PNG, same visual quality; any other large asset under `visual/` reviewed the same way.
- Report sizes before/after (`dist-app` and release APK).
- Tests: build script strips PNG faces only when the twin exists; app-mode card URL resolves to WebP.
- Commit `perf(app): smaller app package (Stage 52.6)`.

### Task 7: Push notifications (server + app), off until Firebase is configured

**Files:** `server/db/migrations/0020_push_tokens.sql`, `server/db/schema.ts`, `server/push/fcm.ts` (+test), `server/push/notify.ts`, routes in `server/api.ts`, triggers in `server/index.ts`, `src/platform/push.ts` (+test), Profile toggle, i18n ×4, docs.

- Table `push_tokens(token text PK, user_id uuid FK users ON DELETE CASCADE, platform text, created_at, last_seen_at)`.
- `POST /api/app/push-token {token}` (auth required, bearer) upsert; `DELETE` same path removes; logout/delete account remove the user's tokens.
- `server/push/fcm.ts`: OAuth2 service-account JWT (RS256 via `node:crypto`), token cached until expiry, `POST https://fcm.googleapis.com/v1/projects/<id>/messages:send`; invalid-token responses delete the token. Disabled (no-op + one log line) when `FCM_SERVICE_ACCOUNT` is unset.
- Triggers: (a) "your turn" when the turn passes to a human whose socket is not connected or whose app reported background (client sends a small `APP_STATE` visibility message — additive), with a per-user cooldown of 60 s; (b) a friend invites you to a room (existing invite path). Notification tap opens the app at the room (`data.room` → existing invite prefill/rejoin).
- App: ask notification permission the first time the player joins an online room (not at launch); Profile toggle «Сповіщення» (on/off) stored server-side by registering/removing the token.
- privacy.html + play-listing: device push token stored to send game notifications.
- `mobile/README.md`: owner steps — create Firebase project, add Android app `com.cardmajlis.app`, download `google-services.json` to `mobile/android/app/` (git-ignored), create a service account with FCM permission, put its JSON into Render env `FCM_SERVICE_ACCOUNT`.
- Tests: JWT shape + signing with a generated test key; disabled mode; token cleanup on 404/UNREGISTERED; trigger decision (connected/visible → no push; cooldown); client permission flow with fake plugin.
- Commit(s) `feat(app): push notifications for your turn and invites (Stage 52.7)`.

### Task 8: Release, docs, rollout

- `npm run verify`, `npm run layout:fold`; DB-gated suites against a local Postgres (Docker) incl. migration 0020 twice.
- Bump versions: root `package.json` 0.10.0 (manual edit, lock untouched) → versionName 0.10.0, versionCode 1001.
- CHANGELOG (Stage 52 + release 0.10.0 packaging Stages 48–52), `NEXT_SESSION_MEMORY.md`, `mobile/README.md` evidence rows for each feature.
- Prod: local backup → migration 0020 → push when no live games → diagnostics current.
- Release APK/AAB rebuilt and signed into `C:\Users\User\CardMajlisKeys\builds\CardMajlis-0.10.0.apk/.aab`; emulator checks of every feature (push = owner check until Firebase exists).
