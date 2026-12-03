# Card Majlis — real store apps on Capacitor (design)

Date: 2026-12-03 · Owner decision: build with Capacitor · Status: draft for owner approval

## Intent and why

The owner wants Card Majlis in Google Play and the App Store as **real apps**, not a web link
(today Android is a Trusted Web Activity that opens the site; iOS is a home-screen PWA). A real
app keeps the game inside the package, so bot games and solitaires work offline, it passes Apple's
"not just a website" review (guideline 4.2), and it is one codebase for both stores.

Monetization is parked until the apps are live (owner, 2026-12-03). Poker chips are never sold.

## Goals

- **Phase 1 — Android app** built with Capacitor from the existing Vite/React web app, package id
  `com.cardmajlis.app`, signed with the existing owner-held release key, installable APK + Play AAB.
- Online play, friends, voice, levels, admin feedback — everything the site does — works in the app
  against the production server (`king-game-cqgd.onrender.com`).
- Google sign-in works inside the app.
- **Phase 2 — iOS** from the same project, prepared in code but switched on only when the owner has
  an Apple Developer account ($99/yr, not yet bought). The owner can borrow an iPhone for testing.

## Non-goals

- No in-app purchases, ads or chip sales in this work.
- No rewrite to native UI; the React app is the app.
- No push notifications yet.
- The website keeps working exactly as today (cookie sessions, PWA).
- Offline results do not sync later: offline = bot games and solitaires are playable; stats, levels,
  achievements and ranked solitaire still need the server (as for local play on the web today).
- The admin panel (`/admin`) stays web-only; the app hides its entry.

## Anti-goals (would be a failure even if it "works")

- Chat stickers (third-party GIFs, 8 MB) inside the store package — owner: web-only.
- Breaking the root `package-lock.json` policy (Node 22 / npm 10, `libc` count 0; the local machine
  has npm 11, which must not rewrite the root lock).
- Weakening the web session security (Lax cookie + Origin check) to make the app work.
- An old app version silently breaking against a newer server.

## Constraints found in the code

- Session = `card_majlis_session` cookie, `SameSite=Lax`, plus an Origin check on mutations
  (`server/api.ts`). A bundled app runs at `https://localhost` (Android) / `capacitor://localhost`
  (iOS), so it is cross-site to the server: **the cookie will not ride its requests.**
- Google blocks OAuth inside embedded WebViews (`disallowed_useragent`) — sign-in must happen in the
  system browser (Custom Tab / SFSafariViewController).
- Apple guideline 4.8: an app that offers Google sign-in must also offer Sign in with Apple.
- The WS server resolves the account from the cookie on the upgrade request (`server/index.ts`). That
  account only NAMES the player (stats, avatar, level, `LEAVE_GAME_PERMANENTLY`, poker wallet); seat and
  reconnect authority stay on `clientId` + `reconnectToken`.
- Nothing is published in Google Play yet (the owner's Play Console identity check is pending).
- The client already takes its server from `VITE_SERVER_URL` (`defaultServerUrl`), else the page host,
  and derives the HTTP base from it with `apiBaseFromWsUrl(resolveServerUrl(...))`
  (`src/net/profileApi.ts`, ~11 call sites, all `credentials: 'include'`).
- Asset URLs are root-absolute (`/cards/…`, `/visual/…`), which works from `https://localhost/`.
- Uploaded avatars are server URLs (`/api/avatar/<id>.webp`) — relative today, must become absolute
  against the server in the app.
- The service worker must not run inside the native shell.
- Store-app detection already exists (`src/platform/storeApp.ts`, Stage 50): it knows a Capacitor
  native platform and hides stickers.
- Store requirements already done (Stage 50): in-app account deletion, `/privacy` policy.

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | **Capacitor, game bundled in the app** | Offline bots, passes Apple 4.2, one codebase; needs token auth + an app update for each client release | **Chosen** (owner) |
| B | Capacitor shell that loads the live site | Instant updates, no auth change; Apple usually rejects (4.2), Google login still blocked in WebView | Rejected |
| C | Keep TWA (Android) + PWA (iOS) | Zero work; no App Store, Android "is a website" | Rejected; the TWA is retired (below) |

Auth inside approach A:

| | Option | Trade-off | Verdict |
|---|---|---|---|
| A1 | **System-browser OAuth → deep link with a one-time code → exchange for a bearer token** | Reuses the existing server Google flow (PKCE, guest merge); same shape later for Sign in with Apple; no third-party native SDK | **Proposed** |
| A2 | Native Google Sign-In SDK plugin → ID token → server verifies | Smoother UI; community plugin, a second Google client setup per platform, a separate server path | Not now |

## Design

### Repository layout

- `mobile/` — the Capacitor project: its own `package.json` + `package-lock.json` (`@capacitor/core`,
  `cli`, `android`, `ios`, `app`, `browser`, `preferences`), `capacitor.config.ts`
  (`appId com.cardmajlis.app`, `appName Card Majlis`, `webDir ../dist-app`), and the generated
  `android/` (committed, minus build outputs and keys) and later `ios/`.
- The web code does **not** import `@capacitor/*` (keeps the root lock untouched). It talks to native
  plugins through the bridge global `window.Capacitor.Plugins` behind one small typed wrapper,
  `src/platform/native.ts`, which is a no-op on the web.
- Root script `npm run build:app` = Vite build in **app mode** (`VITE_APP_TARGET=native`,
  `VITE_SERVER_URL=wss://king-game-cqgd.onrender.com/ws`) into `dist-app/`, then strips
  `chat-media/` and `cards/preview/`; then `cd mobile && npx cap sync`.

### Server origin in the app

- Extend the existing `apiBaseFromWsUrl(resolveServerUrl(...))` path (it already yields the server
  from `VITE_SERVER_URL`); add the same base to server-media URLs (uploaded avatars). The shared
  `call()`/fetch helpers add the bearer header in the app; on the web nothing changes.
- CORS: add the app origins `https://localhost` and `capacitor://localhost` to the allowed list for
  **bearer-token** requests only.

### Auth in the app (A1)

1. "Sign in" in the app first asks the server for a **login ticket** (`POST /api/app/login-ticket`,
   bearer of the app's guest session if any -> a signed, 2-minute, single-use ticket naming that guest),
   then opens `https://<server>/auth/google/start?app=1&ticket=...` in the system browser
   (`Browser.open`). The system browser has no app token, so the ticket, not the browser's cookie,
   tells the server which guest to merge; with `app=1` the browser's own session cookie is ignored.
2. After the existing callback links the Google account, the server — instead of setting the cookie
   and redirecting to `/?login=success` — mints a **one-time login code** (random, 60 s TTL, single
   use, stored hashed) and redirects to `com.cardmajlis.app://auth?code=…`.
3. The app catches the deep link (`App.addListener('appUrlOpen')`), closes the browser, and calls
   `POST /api/app/session {code}` → `{ token }`: a normal session row (same table, same TTL, same
   revocation) returned as a bearer token instead of a cookie.
4. The token lives in `@capacitor/preferences` (app sandbox). Every API call sends
   `Authorization: Bearer <token>`; `resolveUserId` accepts the header **or** the cookie.
5. Guests: `POST /api/guest-session` returns a token too when called with a bearer-capable client
   flag, so "save progress" works in the app.
6. WebSocket: the app sends the token in the upgrade's `Sec-WebSocket-Protocol` header
   (`cardmajlis, appver.<v>, bearer.<token>`; refined in the plan from a first `AUTH` frame — it is
   available at connect time, so nothing can arrive before it), not in the URL (URLs land in logs). The server resolves it into the same per-socket account
   the cookie fills today, so every account path (stats, avatar, level, `LEAVE_GAME_PERMANENTLY`, poker
   wallet) works unchanged.
7. Logout / delete account revoke the token server-side and clear it locally.
8. CSRF: bearer requests carry no ambient credential, so the Origin check applies only to cookie
   requests.
9. Phase 2 adds Sign in with Apple on the same shape: `/auth/apple/start` → callback → one-time code
   → deep link.

### Version gate

- Installed apps run old client code against a server that changes daily, so the protocol rule
  becomes: **server changes are additive** (new optional fields/messages; old ones keep working).
  A guard test pins the message types an app build relies on.
- The app sends its version (`X-App-Version`, and in the WS hello). `MIN_APP_VERSION` is its own
  env value, **not** tied to the server version, empty by default (= no gate), and raised by hand
  only for a deliberately breaking change. Below it: API answers `426 update_required`, WS sends
  `UPDATE_REQUIRED`; the app shows a blocking "Update the app" screen with a store link. The website
  is never gated.
- No over-the-air bundle updates (Capgo etc.) in this work: a third-party service and a review risk;
  revisit if store updates prove too slow.

### Native polish (Phase 1)

- No service worker, no PWA install prompt, no "Add to Home Screen" hint in the app.
- Android back button: closes the open panel / leaves the screen; on the main menu it asks to exit.
- Status bar / splash in the Midnight navy; portrait lock (as the TWA).
- Microphone permission for voice (`RECORD_AUDIO` + WebView permission grant); external links
  (privacy policy, store) open in the system browser.
- Invite links `https://<server>/?room=CODE` open the app when installed (Android App Links via the
  existing `assetlinks.json`), else the site.

### Android release

- **The Capacitor app replaces the TWA** under the same package id `com.cardmajlis.app` and the same
  release key (`C:\Users\User\CardMajlisKeys\card-majlis-release.jks`); versionCode continues above
  the TWA's (>= 1000), so a sideloaded TWA updates in place. `android-twa/` stays in the repo as an
  archive, not a second build. Build: `npx cap sync android` → Gradle
  `assembleRelease` / `bundleRelease` with the JBR from Android Studio; sign as in the TWA runbook.
- Verify in the emulator (`Medium_Phone_API_36.1`): offline bot game, sign-in round trip, online room,
  voice permission, no stickers, account deletion, update gate.
- Play listing assets (icon, feature graphic, screenshots, descriptions ×4 languages, data-safety
  answers, content rating) prepared as files for the owner; the owner's Play Console identity check
  is the blocker for publishing (owner-only).

### iOS (Phase 2, gated on an Apple Developer account)

- `npx cap add ios` in `mobile/`; built on a macOS GitHub Actions runner (owner is on Windows);
  signing certificates and the provisioning profile as encrypted repo secrets; TestFlight on a
  borrowed iPhone.
- Sign in with Apple (required by guideline 4.8) on the shape above.
- Done in code where possible during Phase 1; nothing iOS-specific blocks Phase 1.

## Left to the builder

- Exact file split for the native wrapper and the API-base helper.
- One-time code + login-ticket storage (new small table vs. reuse of the sessions table with a flag) —
  needs a migration either way; pick the simpler.
- Back-button mapping per screen.
- Store listing copy.

## Open items for the owner

- **Contact email** for the privacy policy and the store listing (not yet given as text).
- **Play Console identity verification** — owner fixes with Google support.
- **Apple Developer account** — when bought, Phase 2 starts.
