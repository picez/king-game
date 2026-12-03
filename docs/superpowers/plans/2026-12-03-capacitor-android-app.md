# Capacitor Android App (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Card Majlis as a real Android app (Capacitor, game bundled in the APK) that plays offline vs bots and online against production, with Google sign-in through the system browser.

**Architecture:** The existing Vite/React app is built in "app mode" into `dist-app/` and wrapped by a Capacitor project in `mobile/`. In the app, auth is a bearer token (session row, same table as cookies) obtained via system-browser OAuth → deep link with a one-time code. Web behaviour is unchanged.

**Tech Stack:** Vite 5 + React 18 + TypeScript, Node `ws` server, Postgres (postgres.js/drizzle), Capacitor (core/cli/android/app/browser/preferences) in `mobile/` only, Gradle with Android Studio's JBR.

**Spec:** `docs/superpowers/specs/2026-12-03-capacitor-mobile-apps-design.md`

## Global Constraints

- Root `package.json` / `package-lock.json` must not change; `"libc"` count in the root lock stays `0`. Capacitor packages live only in `mobile/package.json` + `mobile/package-lock.json`.
- Web code never imports `@capacitor/*`; it reaches plugins via `window.Capacitor.Plugins` (bridge global) behind `src/platform/native.ts`.
- Package id `com.cardmajlis.app`; app name `Card Majlis`; server `https://king-game-cqgd.onrender.com`, WS `wss://king-game-cqgd.onrender.com/ws`.
- App origins: `https://localhost` (Android), `capacitor://localhost` (iOS).
- Deep link scheme: `com.cardmajlis.app://auth?code=…`.
- One-time login code TTL 60 s; login ticket TTL 120 s; both single use, stored hashed.
- `MIN_APP_VERSION` env: empty = no gate; compared as semver; never applied to web clients (no `X-App-Version`).
- Release key `C:\Users\User\CardMajlisKeys\card-majlis-release.jks` (alias `cardmajlis`, passwords in `KEYSTORE_PASSWORD.txt`); never committed. versionCode ≥ 1000.
- Chat stickers (`chat-media/`) and `cards/preview/` never enter `dist-app/`.
- Web session security unchanged: cookie `SameSite=Lax` + Origin check for cookie-authenticated mutations.
- Every task ends with targeted tests green; the last task runs `npm run verify` + `npm run layout:fold`. Commit + push to `main` per task (owner workflow), unless the owner says players are mid-game.

## Review Focus

- A bearer token that is expired/revoked/garbage → treated exactly like no session (401 on session routes, guest on `/api/me`), never a 500.
- A login code or ticket used twice, or after its TTL → rejected; the browser shows the error page, the app stays signed out.
- A web request that sends BOTH a cookie and a forged `Authorization` header from a foreign Origin → must not bypass the Origin check (bearer only skips the check when no session cookie is present).
- App opened from an invite link `https://king-game-cqgd.onrender.com/?room=CODE` while signed in → joins the room with the token (WS subprotocol carries it).
- `MIN_APP_VERSION` set while the website is used → the website is never blocked.

---

### Task 1: Native platform seam

**Files:**
- Create: `src/platform/native.ts`
- Create: `src/platform/native.test.ts`
- Modify: `src/vite-env.d.ts` (declare `__APP_VERSION__: string`, `ImportMetaEnv.VITE_APP_TARGET?: 'native'`)
- Modify: `vite.config.ts` (`define: { __APP_VERSION__: JSON.stringify(pkg.version) }`)

**Interfaces:**
- Produces:
  - `isNativeApp(): boolean` — true when `import.meta.env.VITE_APP_TARGET === 'native'` or `window.Capacitor?.isNativePlatform?.()`.
  - `APP_VERSION: string` (from `__APP_VERSION__`).
  - `SERVER_HTTP = 'https://king-game-cqgd.onrender.com'`.
  - `serverMediaUrl(url: string | null): string | null` — in the app prefixes root-relative `/api/...` URLs with `SERVER_HTTP`; on the web returns the input.
  - `nativePlugin<T>(name: 'App' | 'Browser' | 'Preferences'): T | null`.
  - `loadAppToken(): Promise<string | null>`, `saveAppToken(t: string | null): Promise<void>` — Preferences key `cardMajlis.appToken`, falling back to `localStorage` when the plugin is absent (tests/web).
  - `getAppTokenSync(): string | null` — in-memory copy kept by load/save (for the fetch patch).

- [ ] **Step 1: Write failing tests** in `src/platform/native.test.ts`: `serverMediaUrl('/api/avatar/x.webp?v=1')` returns the input on the web and `https://king-game-cqgd.onrender.com/api/avatar/x.webp?v=1` with `VITE_APP_TARGET` stubbed to `native` (`vi.stubEnv`); absolute URLs and `null` pass through; `saveAppToken('t')` then `getAppTokenSync() === 't'`; `saveAppToken(null)` clears it.
- [ ] **Step 2: Run** `npx vitest run src/platform/native.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `src/platform/native.ts` with the signatures above; extend `src/platform/storeApp.ts` to treat `VITE_APP_TARGET === 'native'` as `'android'` (keeps stickers hidden in the bundled app).
- [ ] **Step 4: Run** `npx vitest run src/platform` — expect PASS.
- [ ] **Step 5: Apply `serverMediaUrl`** where uploaded avatars render: `src/ui/components/MyAvatar.tsx` (`src`), `SeatAvatar.tsx` (`imageUrl`), `FriendsPanel.tsx` (`friend.avatarImageUrl`). Run `npx vitest run src/ui/components` — PASS.
- [ ] **Step 6: Commit** `feat(app): native platform seam + app-safe media URLs (Stage 51.1)`.

### Task 2: Server accepts bearer tokens (HTTP + WS)

**Files:**
- Create: `server/appAuth.ts`
- Create: `src/net/appAuth.test.ts`
- Modify: `server/api.ts` (`resolveUserId`, `corsHeaders`, OPTIONS preflight, Origin check, `handleGuestSession`, `handleLogout`)
- Modify: `server/index.ts` (`verifyOrigin`, `new WebSocketServer({ …, handleProtocols })`)

**Interfaces:**
- Produces (`server/appAuth.ts`):
  - `APP_ORIGINS: readonly string[] = ['https://localhost', 'capacitor://localhost']`.
  - `bearerFrom(req: IncomingMessage): string | null` — `Authorization: Bearer <token>` (token 20–200 chars, `[A-Za-z0-9_-]`), else from `Sec-WebSocket-Protocol` entry `bearer.<token>`.
  - `appVersionFrom(req): string | null` — `X-App-Version` header, else protocol entry `appver.<semver>`.
  - `WS_APP_PROTOCOL = 'cardmajlis'`; `pickProtocol(protocols: Set<string>): string | false` — returns `'cardmajlis'` when offered.
- Behaviour:
  - `resolveUserId(req)`: cookie first; if no cookie, bearer → `findValidSession(hashSessionToken(bearer))`.
  - Origin check on mutations is skipped only when the request has a bearer AND no session cookie.
  - `corsHeaders` also allows `APP_ORIGINS`; preflight allows headers `content-type, authorization, x-app-version`.
  - `verifyOrigin` also accepts `APP_ORIGINS`.
  - `POST /api/guest-session` and logout: when `appVersionFrom(req)` is set, respond with `{ …, token }` and no cookie; logout revokes the bearer's session.

- [ ] **Step 1: Failing tests** in `src/net/appAuth.test.ts` (pure, fake `IncomingMessage` objects): `bearerFrom` reads the header, reads `bearer.abc…` from `sec-websocket-protocol: cardmajlis, bearer.<t>`, rejects `Bearer ` with spaces/short tokens; `appVersionFrom` reads both forms; `pickProtocol(new Set(['cardmajlis','bearer.x']))=== 'cardmajlis'`, `pickProtocol(new Set())===false`. Plus a source-shape test: `server/api.ts` `resolveUserId` references `bearerFrom` and the Origin-check line references `bearerFrom(req)` and `cookie`.
- [ ] **Step 2: Run** `npx vitest run src/net/appAuth.test.ts` — FAIL.
- [ ] **Step 3: Implement** `server/appAuth.ts` and wire `server/api.ts` + `server/index.ts` as described. `handleProtocols: (protocols) => pickProtocol(protocols)`; a web client offering no protocol still connects (return value is ignored when none offered).
- [ ] **Step 4: Run** `npx vitest run src/net/appAuth.test.ts src/net/staticHeaders.test.ts src/net/connection.test.ts` and `npm run typecheck:server` — PASS.
- [ ] **Step 5: Commit** `feat(server): bearer-token sessions for the store app (Stage 51.2)`.

### Task 3: App login flow on the server (ticket → OAuth → one-time code → token)

**Files:**
- Create: `server/db/migrations/0019_app_login.sql` (+ drizzle journal entry, `server/db/schema.ts` table `appLoginCodes`)
- Create: `server/db/appLogin.ts`
- Modify: `server/api.ts` (`handleGoogleStart`, `handleGoogleCallback`, router)
- Test: `src/net/appLogin.test.ts`, `src/net/appLogin.integration.test.ts` (skipped without `TEST_DATABASE_URL`, like the existing integration tests)
- Modify: `src/docsConsistency.test.ts` expectations only if it pins the migration count (docs updated in Task 9)

**Interfaces:**
- Table `app_login_codes(id uuid pk, kind text check in ('ticket','code'), code_hash text unique, user_id uuid null references users(id) on delete cascade, expires_at timestamptz, used_at timestamptz null, created_at timestamptz default now())`.
- Produces (`server/db/appLogin.ts`):
  - `issueLoginCode(kind: 'ticket' | 'code', userId: string | null, ttlSec: number): Promise<string>` — returns the raw code, stores `hashSessionToken(code)`.
  - `consumeLoginCode(kind, raw: string, now: Date): Promise<{ userId: string | null } | null>` — atomic `UPDATE … SET used_at = now() WHERE code_hash=… AND kind=… AND used_at IS NULL AND expires_at > now RETURNING user_id`.
- Routes:
  - `POST /api/app/login-ticket` (bearer optional) → `{ ticket }` (TTL 120 s, `user_id` = bearer's user if it is a guest, else null).
  - `GET /auth/google/start?app=1&ticket=…` → `guestUserId` comes from `consumeLoginCode('ticket', …)`, the browser cookie is ignored; signed state payload gets `app: true`.
  - Callback with `payload.app` → after linking, `issueLoginCode('code', userId, 60)` and `302 com.cardmajlis.app://auth?code=<raw>`; no session cookie set. Failure → `302 com.cardmajlis.app://auth?error=<status>`.
  - `POST /api/app/session { code }` → consume → `createSession` → `{ token }`; invalid/used/expired → `400 invalid_code`.

- [ ] **Step 1: Failing unit tests**: state payload round-trip keeps `app: true` (extend existing `signState/verifyState` tests if present, else assert via the exported helper); router source-shape test lists the three new routes; `appRedirect('code','abc')` → `com.cardmajlis.app://auth?code=abc` and `appRedirect('error','banned')` → `…?error=banned` (export `appRedirect` from `server/appAuth.ts`).
- [ ] **Step 2: Failing integration test** (`describe.skipIf(!process.env.TEST_DATABASE_URL)`): issue a code, consume once → userId, consume again → null; expired code (ttl 0) → null.
- [ ] **Step 3: Run** `npx vitest run src/net/appLogin.test.ts` — FAIL.
- [ ] **Step 4: Implement** migration, repo, routes.
- [ ] **Step 5: Run** unit tests — PASS; run the integration test against the local Docker Postgres if Docker is up (`DATABASE_URL=… npm run db:migrate` first) — PASS, else note it as skipped in the commit.
- [ ] **Step 6: Commit** `feat(server): app sign-in via one-time code + migration 0019 (Stage 51.3)`. Prod migration is applied in Task 9 (backup first).

### Task 4: App-mode networking on the client

**Files:**
- Create: `src/platform/appFetch.ts`, `src/platform/appFetch.test.ts`
- Modify: `src/main.tsx` (call `installAppFetch()` before render when `isNativeApp()`)
- Modify: `src/net/transport.ts` (`new WebSocket(url, appWsProtocols())`)
- Modify: `src/net/profileApi.ts` (`ensureGuestSession`, `logout`: in the app send `X-App-Version`, store returned `token` via `saveAppToken`)

**Interfaces:**
- Consumes: Task 1 `isNativeApp`, `APP_VERSION`, `getAppTokenSync`, `SERVER_HTTP`.
- Produces:
  - `installAppFetch(): void` — wraps `window.fetch`; for URLs starting with `SERVER_HTTP` sets `credentials: 'omit'`, adds `Authorization: Bearer <token>` (when a token exists) and `X-App-Version: APP_VERSION`. Other URLs untouched. Idempotent.
  - `appWsProtocols(): string[] | undefined` — `undefined` on the web; in the app `['cardmajlis', 'appver.<APP_VERSION>', 'bearer.<token>'?]`.

- [ ] **Step 1: Failing tests**: with a stub `fetch` recorder and `VITE_APP_TARGET=native`, a call to `https://king-game-cqgd.onrender.com/api/me` gets the two headers and `credentials:'omit'`; a call to another origin is unchanged; calling `installAppFetch()` twice wraps once; `appWsProtocols()` is `undefined` on the web and contains `appver.` + `bearer.` in the app.
- [ ] **Step 2: Run** `npx vitest run src/platform/appFetch.test.ts` — FAIL.
- [ ] **Step 3: Implement** and wire `main.tsx`, `transport.ts`, `profileApi.ts`. Load the token (`await loadAppToken()`) before the first render in app mode.
- [ ] **Step 4: Run** `npx vitest run src/platform src/net` — PASS.
- [ ] **Step 5: Commit** `feat(app): bearer fetch + WS protocols in app mode (Stage 51.4)`.

### Task 5: Sign-in, logout and delete in the app

**Files:**
- Create: `src/platform/appSignIn.ts`, `src/platform/appSignIn.test.ts`
- Modify: `src/hooks/useAccount.ts` (add `signIn(): void`; logout/deleteAccount clear the app token)
- Modify: `src/ui/menu/AccountBar.tsx`, `src/ui/menu/ProfilePanel.tsx` (sign-in control: `<a href={account.googleUrl}>` on the web, `<button onClick={account.signIn}>` in the app)

**Interfaces:**
- Consumes: Task 1 `nativePlugin`, `saveAppToken`; Task 3 routes.
- Produces:
  - `startAppSignIn(base: string): Promise<void>` — `POST /api/app/login-ticket` → `Browser.open({ url: \`${base}/auth/google/start?app=1&ticket=${t}\` })`.
  - `parseAuthDeepLink(url: string): { code: string } | { error: string } | null` — accepts only `com.cardmajlis.app://auth?...`.
  - `listenForAuthDeepLink(base: string, onDone: (ok: boolean, error?: string) => void): () => void` — `App.addListener('appUrlOpen')` → parse → `Browser.close()` → `POST /api/app/session` → `saveAppToken(token)` → `onDone(true)`.
  - `Account.signIn: () => void` (web: `location.href = googleUrl`; app: `startAppSignIn`).

- [ ] **Step 1: Failing tests**: `parseAuthDeepLink` for a code link, an error link, a foreign scheme (`null`), a missing code (`null`); `startAppSignIn` with stubbed fetch + a fake `Browser` plugin opens the URL containing `app=1&ticket=`.
- [ ] **Step 2: Run** `npx vitest run src/platform/appSignIn.test.ts` — FAIL.
- [ ] **Step 3: Implement**; `useAccount` registers the deep-link listener once in app mode, and on success re-hydrates (`hydrate()`) and shows the existing success banner; on `error=banned` shows the banned banner.
- [ ] **Step 4: Run** `npx vitest run src/platform src/hooks src/ui/menu` — PASS.
- [ ] **Step 5: Commit** `feat(app): Google sign-in through the system browser (Stage 51.5)`.

### Task 6: Version gate

**Files:**
- Create: `src/net/appVersion.ts` (pure `isBelowMinVersion(app: string, min: string): boolean`, semver `major.minor.patch`, empty/invalid `min` → false)
- Create: `src/net/appVersion.test.ts`
- Modify: `server/api.ts` (before routing: app request below `MIN_APP_VERSION` → `426 { error: 'update_required' }`)
- Modify: `server/index.ts` (on connection: app protocol version below min → send `{ t: 'UPDATE_REQUIRED' }` and close 4426)
- Modify: `src/net/messages.ts` (add `{ t: 'UPDATE_REQUIRED' }` to `ServerMessage`)
- Create: `src/ui/UpdateRequired.tsx`; Modify: `src/App.tsx` (show it when a 426 or `UPDATE_REQUIRED` is seen; store link `https://play.google.com/store/apps/details?id=com.cardmajlis.app`); i18n ×4 (`app.updateTitle`, `app.updateBody`, `app.updateButton`)

- [ ] **Step 1: Failing tests**: `isBelowMinVersion('1.0.0','1.0.1')===true`, `('1.2.0','1.1.9')===false`, `('1.0.0','')===false`, `('garbage','1.0.0')===true`; source-shape test that the web path (no `X-App-Version`) is never gated.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run src/net/appVersion.test.ts src/i18n` — PASS.
- [ ] **Step 5: Commit** `feat(app): update-required gate for old app builds (Stage 51.6)`.

### Task 7: Native UX polish

**Files:**
- Modify: `src/pwa/usePwa.ts` (no SW registration, no install prompt when `isNativeApp()`); the iOS "Add to Home Screen" hint component (same guard)
- Modify: `src/main.tsx` (`isAdminPath` route disabled in the app)
- Create: `src/platform/backButton.ts` (`installBackButton(handlers: { closeTopLayer(): boolean; atRoot(): boolean }): () => void` — `App.addListener('backButton')`: close a layer if any, else go back, at root → `App.exitApp()` after a confirm)
- Modify: `src/ui/menu/ProfilePanel.tsx` (privacy link: in the app `Browser.open({ url: SERVER_HTTP + '/privacy' })`)
- Test: `src/platform/nativeUx.test.ts`

- [ ] **Step 1: Failing tests**: with `VITE_APP_TARGET=native`, `usePwa`'s exported register decision returns false; `installBackButton` with a fake `App` plugin calls `closeTopLayer` first and `exitApp` only at root.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (wire `installBackButton` in `App.tsx` to the existing Escape/close handlers and menu pane state). **Step 4: Run** `npx vitest run src/platform src/pwa` — PASS.
- [ ] **Step 5: Commit** `feat(app): native back button, no SW/admin/install prompt in the app (Stage 51.7)`.

### Task 8: Capacitor project + app build

**Files:**
- Create: `mobile/package.json` (deps `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/app`, `@capacitor/browser`, `@capacitor/preferences`, all the same major), `mobile/package-lock.json`, `mobile/capacitor.config.ts` (`appId: 'com.cardmajlis.app'`, `appName: 'Card Majlis'`, `webDir: '../dist-app'`, `android: { allowMixedContent: false }`, `server: { androidScheme: 'https' }`)
- Create: `scripts/build-app.mjs` (runs `vite build --outDir dist-app --mode app` with `VITE_APP_TARGET=native`, `VITE_SERVER_URL=wss://king-game-cqgd.onrender.com/ws`; deletes `dist-app/chat-media`, `dist-app/cards/preview`, `dist-app/sw.js`; fails if any of them remain)
- Modify: root `package.json` scripts only: `"build:app": "node scripts/build-app.mjs"` (scripts block only — no dependency change, lock untouched)
- Generate: `mobile/android/` via `npx cap add android`; edit `AndroidManifest.xml`: `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, intent-filter for scheme `com.cardmajlis.app` host `auth`, `autoVerify` App Links for `https://king-game-cqgd.onrender.com` (path `/`), portrait; `android/app/build.gradle`: `versionCode 1000`, `versionName "<package.json version>"`, release `signingConfig` read from env `CM_KEYSTORE`, `CM_KEYSTORE_PASS`, `CM_KEY_ALIAS`, `CM_KEY_PASS`; WebView mic permission grant in `MainActivity` (`BridgeWebChromeClient` default handles it — verify).
- Modify: `.gitignore` (`dist-app/`, `mobile/node_modules/`, `mobile/android/app/build/`, `mobile/android/.gradle/`, `mobile/android/**/*.jks`)
- Test: `src/appBuild.test.ts` (source-shape: `capacitor.config.ts` appId/webDir; `build-app.mjs` strips the three paths; root lock untouched — `package-lock.json` has no `@capacitor` entries and `libc` count 0)

- [ ] **Step 1: Failing test** `src/appBuild.test.ts` as above. **Step 2: Run** — FAIL.
- [ ] **Step 3: Create** `mobile/` files; `cd mobile && npm install` (its own lock; npm 11 is acceptable here because CI never installs `mobile/` — state this in `mobile/README.md`); `npx cap add android`; apply the manifest/gradle edits.
- [ ] **Step 4: Build** `npm run build:app && cd mobile && npx cap sync android`; then with `JAVA_HOME` = Android Studio JBR: `cd mobile/android && ./gradlew assembleDebug`. Expected: `app-debug.apk` produced.
- [ ] **Step 5: Run** `npx vitest run src/appBuild.test.ts` — PASS; `grep -c '"libc"' package-lock.json` → `0`.
- [ ] **Step 6: Commit** `feat(app): Capacitor Android project + build:app (Stage 51.8)`.

### Task 9: Emulator verification, release build, prod rollout, docs

**Files:**
- Modify: `CHANGELOG.md` (Unreleased: Stage 51), `MOBILE_APP_PLAN.md` (Capacitor is the app path; TWA archived), `NEXT_SESSION_MEMORY.md` (open items), `PROJECT_OVERVIEW.md`/`MVP_STATUS.md`/`PRODUCTION_SMOKE.md` migration counters (0019) as `src/docsConsistency.test.ts` requires
- Create: `mobile/README.md` (build + sign runbook), `docs/store/play-listing.md` (title, short/full descriptions ×4 languages, data-safety answers, content rating answers, privacy URL `https://king-game-cqgd.onrender.com/privacy`)

- [ ] **Step 1: Full gate** — `npm run verify` and `npm run layout:fold` — both PASS.
- [ ] **Step 2: Prod** — local DB backup (`npm run db:backup:local`), push, wait for the Render deploy, apply migration 0019 (`npm run db:migrate` with the prod URL from `.env.production.local`), check `/health/diagnostics` migrations `current` 19/19. Skip the push if the owner says players are mid-game.
- [ ] **Step 3: Emulator** (`Medium_Phone_API_36.1`, `adb -s emulator-5556`): install the debug APK; verify each and record PASS/FAIL in `mobile/README.md` evidence table: offline bot game (airplane mode), Google sign-in round trip lands signed-in, online room create/join with a browser player, voice permission prompt, no sticker picker, privacy link opens in the browser, delete account works, back button closes panels and asks before exit, `MIN_APP_VERSION=99.0.0` (temporary env on a local server) shows the update screen.
- [ ] **Step 4: Release build** — `./gradlew assembleRelease bundleRelease` with the signing env from `KEYSTORE_PASSWORD.txt`; copy `CardMajlis-<version>.apk/.aab` to `C:\Users\User\CardMajlisKeys\builds\`; never into the repo.
- [ ] **Step 5: Commit** `docs(app): Capacitor Android runbook, Play listing, Stage 51 changelog` and push.
