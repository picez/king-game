# Card Majlis — Project Overview

A concise "what this is and how it fits together" for the whole project. For the
running feature list see [`MVP_STATUS.md`](MVP_STATUS.md); for a quick live smoke see
[`OWNER_SMOKE_GUIDE.md`](OWNER_SMOKE_GUIDE.md); for manual test steps see
[`QA_CHECKLIST.md`](QA_CHECKLIST.md); deep dives are linked inline.

> **Release:** **v0.10.0** (2026-12-03) — Android app polish (keep-awake, native share, Midnight splash, tablet rotation, Play review prompt, in-app updates, silent session renewal, 4.7 MB assets, app crash reports in admin, push for your turn and invites once Firebase is set). On **v0.9.0** (2026-12-02) — Hearts as the 8th table game with friends, profile levels with 10 kinds of cosmetic rewards (frames, colours, badges, titles, avatars, card backs, felts, victory effects and tunes, card trails), bot difficulty Easy/Normal/Hard, voice over Cloudflare TURN with a «who is talking» chip, a «time played» clock, the 51 bot takes table jokers back. On **v0.8.0** (2026-12-01) — the 🃏 Solitaire section — seven solitaires + Hearts vs bots with verified leaderboards and guides, the admin panel + player feedback, 51 for 2–6 players with places by elimination order, database backups, a much lighter first load, reports from inside a game. On **v0.7.1** (2026-10-22) — card backs follow the theme, the installed app and Android TWA wear the Midnight colours, real finishing places in Durak and Poker, tutorial ✓ progress + Practice with bots, translated tutorial scene labels. On **v0.7.0** (2026-10-22) — the navy **Midnight** theme by default (green kept as Classic in Profile → Appearance), one dealt-cards end-of-match screen for all seven games, Preferans misère/распасы and Tarneeb Kaboot/No-Trump as host options (tutorials + achievements 52→56), Durak for up to 6 players, the poker table redesigned for phones, a your-turn sound, per-IP HTTP rate limits. Owner-checked on a phone. On **v0.6.1** (2026-10-14) — the chat floats over the table (no scrolling to talk), every top bar names its game and key facts, emoji go into the message text, voice recovers after a reconnect, the invite card is opaque. On **v0.6.0** — every game table fits one screen (the table redesign, Stages 39.0–39.6): all seven tables are one viewport tall with the hand and the action buttons pinned, in portrait and with the phone held sideways; one shared layout (`src/styles/table-shell.css`); hands are overlapped fans; card sizes follow the screen on both axes; Fifty-One melds are fans, closed melds fold away, and the meld itself is the lay-off control. Not yet verified on a physical phone (`QA_CHECKLIST.md`). On the
> **v0.5.0** Poker, bankroll economy, authoritative timer and one room chat (Stages 37.3–38.0.19): **Poker** ships as the 7th game with a chip wallet + escrowed online stakes, every game gets the **authoritative room turn timer** and the irreversible **"Quit for good"**, the Profile gains the **online participation tracker**, the room chat is **one non-modal in-flow panel** for all seven games, and the achievement catalog grows **34→52**; latest migration `0014`. On the
> **v0.4.8** achievement grouping and badge expansion (Stages 37.0–37.1): the Profile
> **Achievements** grid is browsed **per game** — a styled filter chip strip (**Global** + each game, with
> earned/total), **no "All" tab**, opens on Global — and the catalog grows **29→34** with five new
> stats-derived badges (King *Nothing Went Right*, Deberc *Paltina Hunter* / *Double Declaration*, Tarneeb
> *In the Red* / *Overbidder*) — no DB migration, no new stats field, no dependency change. On the
> **v0.4.7** reconnect and table polish (Stages 36.0–36.2): achievements **first** grouped by game, **rooms
> survive 5 min for reconnect** (orphan TTL 90s→5min, incl. bot games), **same-user cross-device resume**
> (server-authoritative `RECLAIM_ROOM` by userId + a menu "Your active rooms" block + a reconnect
> race-guard fix), a **51 card calculator** (local, off-turn preview), and a **51 meld layout fix**. On the
> **v0.4.6** Android TWA debug build readiness: a **config +
> docs** patch (Stages 33.13–33.14) that unblocks the TWA debug build. On the **v0.4.5** owner smoke guide: a
> **docs-only** patch adding `OWNER_SMOKE_GUIDE.md`. On the
> **v0.4.4** production readiness audit: a **docs-only** patch packaging the Stage 34.0 pre-live audit
> (fixed current-state doc/comment drift — 51 is a fully released game, not "Experimental" — and added
> security/privacy spot-checks to `PRODUCTION_SMOKE.md` §11). On the **v0.4.3** mobile app build readiness: a **docs + tooling** patch
> packaging Stages 33.8–33.10 (the owner-run Android **TWA** build path hardened with a build-log template +
> a read-only build-log **triage helper** + the production **Asset Links + custom-domain** runbook). On the
> **v0.4.2** mobile app readiness: a **docs + PWA** patch packaging Stages 33.0–33.6 (the
> Android **TWA** strategy/scaffold/runbook, the **iOS PWA-only** decision, and a web-only **iOS "Add to
> Home Screen" hint**). On the **v0.4.1** achievements expansion: the Profile
> **Achievements** grid grows **14→29** badges (a win badge per game + play/win-count depth + a min-sample
> skill badge + global milestones + an `uncommon` rarity tier), all derived from existing stats. On the
> **v0.4.0**
> tutorials and final rule polish: a **🎓 Tutorials** menu with **scripted
> step-by-step tutorials for all six games** (client-only, ≤2 min, mobile/RTL-safe, no reducer/server/
> stats). On the **v0.3.9** hand drag, 51 polish, and Deberc rule fixes: **drag-to-order hands** in all
> six games (roomier tray, new cards land left, tap still plays) + **pair-name team labels**; 51 gains
> **discard-to-open**, **joker replacement**, and a **configurable elimination score (210/310/410/510,
> default 510)**; Deberc gets the **restricted trump exchange**, **length-first Палтіна**, **Бела
> declared on play** (scored only if the trick is won), and **~10% smaller table cards**. On the
> **v0.3.8** 51 meld & opening rule fixes, and the **v0.3.7** Syrian 51 sixth-game release
> (**51 (Syrian 51)** became a fully released `available` game — local + online +
> stats + favorite + achievement + emblem — making Card Majlis a six-game lounge).
> On the **v0.3.6** Tarneeb target score & compact table, the **v0.3.5** table HUD & reactions polish,
> the **v0.3.4** Durak final-defence reveal + online timer polish, the **v0.3.3** Tarneeb scoring
> correction + Deberc table resize, the **v0.3.2** Tarneeb Solo release & bandwidth-hardening patch,
> over the **v0.3.0** social & voice release and v0.2.0 five-game platform.
> See [`CHANGELOG.md`](CHANGELOG.md); the running version is also at
> `GET /health/diagnostics`.

> **Naming:** the product is **Card Majlis** (Stage 14.0 rebrand). "King" now names
> only the *King game*. Internal ids stay legacy on purpose — package `king-card-game`,
> `king.*`/`cardMajlis.*` localStorage keys, `game_type='king'`, the `[King]` server log
> prefix, and the `king-game` repo — with **no rename/migration**.

## What it is

A mobile-first web **card lounge** for eight games, playable **local pass-and-play** or
**server-authoritative online**. React + TypeScript (Vite) client; a single Node
(`ws`) server hosts the client, the `/ws` socket, and the `/api/*` HTTP surface on one
origin. Postgres is **optional** — with no `DATABASE_URL` the app runs fully on
file/memory storage and every `/api/*` returns a clean `503` (play unaffected).
Installable **PWA**: a network-first service worker (offline app shell), a
non-intrusive **install** card, a user-controlled **"Update available"** refresh (no
auto-refresh mid-game), and an **offline** hint.

**Native apps (planned; design/docs only through Stage 33.5 — no native project built)** —
[`MOBILE_APP_PLAN.md`](MOBILE_APP_PLAN.md): the recommended path is **Android-first via a Trusted Web
Activity (TWA)** wrapping the production PWA (Chrome engine → Google OAuth / cookies / WebRTC behave
identically), with **iOS staying PWA-only** for now. **33.1** made the web/PWA TWA-ready; **33.2** added a
**config-only** TWA scaffold at `android-twa/` (Bubblewrap `twa-manifest.json` + `.gitignore` + README);
**33.3** added the owner build runbook + `check-env.ps1`; **33.4** corrected the `bubblewrap init` command
(web-manifest URL). **33.5 iOS decision** (`MOBILE_APP_PLAN.md` §8): **stay iOS PWA-only**, defer any App
Store/Capacitor wrapper until the Android TWA is proven + a custom domain + store assets exist — the iOS
PWA meta already ships (`index.html` apple-touch-icon/status-bar/standalone). The web/PWA stays the single
source of truth; **no built native app exists yet**.

## Supported games (8, local + online)

| Game | Players | Notes |
|------|---------|-------|
| **King** | 3–4 | Trick-avoidance; Dealer's-Choice or fixed order — [`KING_RULES.md`](KING_RULES.md) |
| **Durak** | 2–6 | Simple + Transfer variants — [`DURAK_RULES.md`](DURAK_RULES.md) |
| **Deberc** | 3–4 | 3 = solo, 4 = 2×2 teams; melds/bella/jackpot — [`DEBERC_RULES.md`](DEBERC_RULES.md) |
| **Tarneeb** | 4 | Two modes — **Pairs** (2×2, default) & **Solo** (4p cutthroat); bid-and-trump — [`TARNEEB_RULES.md`](TARNEEB_RULES.md) |
| **Preferans** | 3 | Solo contract auction + 2-card talon, 32-card — [`PREFERANS_RULES.md`](PREFERANS_RULES.md) |
| **51** (Syrian 51) | 2–4 | Cutthroat rummy — form runs/sets, open with 51+, jokers wild, penalty scoring, host-configurable elimination score 210/310/410/510 (default 510) — [`51_RULES.md`](51_RULES.md) |
| **Poker** | 2–6 | No-Limit Texas Hold'em — 2 hole cards + 5 community, four betting streets, side/split pots, best-5-of-7, last-player-standing. **Bankroll economy (Stage 37.7):** chip wallet + daily claim, 8 online stakes (buy-in 100 BB) with optional blind growth, atomic escrow, human-only tables; local free-play has a configurable stack. Oval table UI + showdown review + hand-rankings help — [`POKER_RULES.md`](POKER_RULES.md) |
| **Hearts** | 4 | Unreleased, the 8th table game — pass 3 (left/right/across/none), avoid hearts and the Q♠, shoot the moon; target 50/100, lowest total wins. Core + online + stats done; the real table screens land in phase 2 (a placeholder table renders today) — [`HEARTS_RULES.md`](HEARTS_RULES.md) |

Each records its own per-`game_type` **stats + leaderboard** (DB-backed, score-only —
never cards). Deberc adds an aggregate combination breakdown.

**Tutorials (Stages 31.1–31.2, extended in 37.4)** — a **🎓 Tutorials** menu section eases new players in: a hub of all 7
games with a shared, data-driven player of **scripted, deterministic** scenes (short captions +
highlighted cards, ≤ 2 min). **All seven games** are fully scripted (King/Durak/Deberc/Tarneeb/Preferans/
51/Poker). Client-only — no reducers, network, account, stats or achievements. Pure `src/tutorials/` catalog +
`src/ui/tutorials/` UI; i18n ×4. Design + rollout: [`TUTORIALS_PLAN.md`](TUTORIALS_PLAN.md).

**51 / Syrian 51** was released as the **6th game** at Stage 30.7 (`status: available`): local +
server-authoritative online + score-only stats/leaderboard, a favorite-game option, a
`fifty-one-winner` achievement (counts toward All-Rounder), and its own PNG emblem — the same seams
as the other five. Its pure core is `src/games/fiftyOne/` (id **`fifty-one`**), shared UI in
`src/ui/fiftyOne/`. See [`51_RULES.md`](51_RULES.md) and the staged build in [`51_PLAN.md`](51_PLAN.md).

**Preferans / Преферанс** (5th game) is **released** (Stage 19.7): `status: available`,
local + online, score-only stats/leaderboard, a favorite-game option, and a "Preferans
Declarer" achievement. A 3-player, each-for-self contract-bidding trick game with a talon;
shared UI in `src/ui/preferans/` (+ the `PreferansOnlineGame` adapter). Misère and распасы are host
options (Stage 41.4, off by default); whist/pass, Sochi pool/mountain scoring and
4-player remain documented, not built. [`PREFERANS_RULES.md`](PREFERANS_RULES.md) / [`PREFERANS_PLAN.md`](PREFERANS_PLAN.md).

## Core architecture

- **Server-authoritative online:** one reducer per game runs on the server; each client
  gets a **per-viewer redacted** snapshot (never another player's hand). Seat/reconnect
  authority is `clientId` + a hashed reconnect token; the session cookie only *names* a
  player for stats. Design: [`ONLINE_ARCHITECTURE.md`](ONLINE_ARCHITECTURE.md).
- **Rooms:** host/join by 4-char code; a room browser (filter by game, sort, 9s
  auto-refresh); **invite links** `<origin>/?room=<CODE>` that prefill the Join sheet
  (never auto-join); server-side **AI bots**; reconnect/restart restore; orphan-room
  cleanup + AI substitution for a disconnected human's turn.
- **Rematch / Play again (online):** after a game finishes, "Play again" restarts the **same
  game in the same room** (same gameType/options/seats). One human + bots restarts immediately
  (bots always ready); multiple humans must **all** press Play again (no auto-start). In-memory
  only, server-authoritative (reuses the start path).
- **Team lobby (Deberc/Tarneeb):** the lobby groups seats into Team A (0 & 2) / Team B
  (1 & 3), shows empty seats + You/Partner — presentational only.
- **Room social:** ephemeral in-memory reactions + chat + whitelisted stickers (lost on
  restart; mediaId-only, server-validated — no uploads).
- **Friends & presence (signed-in):** add friends **by code** (never by email); an app-level
  presence connection shows who's **online** and drives an incoming-request badge; a signed-in
  host can **invite a friend into the current room** (the Lobby "Invite friends" block shows
  online friends first; the target gets a Join/Dismiss toast that reuses the `?room=` flow). All
  over the HTTP API + WS; the invite carries only a room code + display name. Needs Postgres
  (migration `0009_friends.sql`). Backend: [`FRIENDS_PLAN.md`](FRIENDS_PLAN.md).
- **In-room voice chat (opt-in):** a per-room WebRTC mesh (≤5). The server is a **signaling
  relay only** — no audio, no recording, no DB. STUN by default; a deployment may add a **TURN**
  relay (`VOICE_ICE_SERVERS` / `VITE_VOICE_ICE_SERVERS`) for strict NAT. Design:
  [`VOICE_CHAT_PLAN.md`](VOICE_CHAT_PLAN.md).

## Online / security model

Single-service, single Node instance. WSS in production; **CSRF** = SameSite=Lax + an
`Origin` allow-check on mutations; session token stored **hashed** (revocable); room
passwords hashed with **scrypt**; per-connection **and** per-IP rate limits; profanity/
URL filtering on chat. Friends / invites / rematch / voice payloads carry **no email, token,
session, or reconnect token** — only public routing ids; friends presence is per-instance
(in-memory). Voice audio is **peer-to-peer (DTLS-SRTP)** and never touches the server; any
TURN credential is env-only (never committed) and redacted from diagnostics/logs. See
[`ARCHITECTURE_DB_AUTH.md`](ARCHITECTURE_DB_AUTH.md) §5.

## Profile & personalization

- **Identity:** guest sessions + **Google sign-in** (OAuth Authorization-Code + PKCE;
  we store no Google tokens). Display name + whitelisted **emoji** avatar (the server-safe
  identity everyone sees).
- **Avatars (three tiers):** emoji fallback → a **local custom image** (device-only, never
  uploaded) → a **server-synced uploaded avatar** shown on other players' seats. Upload is
  a processed 192×192 WebP in Postgres, served same-origin `/api/avatar/<id>.webp?v=n`;
  it needs `ffmpeg` at runtime (see Deployment). Full plan: [`AVATAR_UPLOAD_PLAN.md`](AVATAR_UPLOAD_PLAN.md).
- **Appearance:** card-back styles, card-face themes, animation-intensity preference
  (reduced-motion aware). Visual direction: [`VISUAL_DIRECTION.md`](VISUAL_DIRECTION.md).
- **Sound:** **alert-only, default OFF** — the only wired cue is a low-time turn warning
  (opt-in off/subtle/full). Plan: [`SOUND_DESIGN.md`](SOUND_DESIGN.md).
- **Achievements:** **74** badges (4 Hearts badges, Unreleased; 14 solitaire-section badges in their own group, Unreleased; 34 as of v0.4.8 + **18 added in v0.5.0**: 14 from Stage 37.3, 4 Poker badges from Stage 37.4; + **4 Unreleased, Stage 41.8**: Misère, Clean Pass-Out, Kaboot, No Trumps Needed) derived from stats + a
  post-game "unlocked" toast, browsed **per game** — a styled chip strip (**Global** + each game, **no
  "All" tab**, opens on Global). The **Stage 32.1** expansion added 15 (14→29), **Stage 37.0** added 5
  (29→34), **Stage 37.3** the full owner-requested pack of **14** (34→48) — each backed by **real
  per-round / per-hand / per-game telemetry** added to the JSONB stats (**no DB migration**, backward-safe) —
  and **Stage 37.4** the 4 Poker badges (48→52). **All-Rounder now needs a win in all 7 games**, Poker included. ([`ACHIEVEMENTS_PLAN.md`](ACHIEVEMENTS_PLAN.md) §4, §7, §8.)
- **Preferences** sync to the profile when signed in, else stay device-local.

## Deployment

- **Render (hosted, simplest):** one Web Service, `runtime: node` — client + WS + API on
  one domain. **Caveat:** the native runtime has **no ffmpeg**, so avatar upload returns a
  clean `503` (everything else works); enable it by switching the Render Runtime to
  **Docker** (the repo ships a `Dockerfile` with ffmpeg) or by setting `FFMPEG_PATH`.
  Postgres is optional. Guide: [`RENDER_DEPLOY.md`](RENDER_DEPLOY.md).
- **VPS (HTTPS/WSS):** Caddy/nginx + systemd/pm2 — [`DEPLOYMENT.md`](DEPLOYMENT.md).
- **CI toolchain:** **Node 22 / npm 10**, install with `npm ci`; the committed
  `package-lock` is maintained with npm 10 (never commit npm-11 lockfile churn).
- **After a deploy:** run the 10–15 min [`PRODUCTION_SMOKE.md`](PRODUCTION_SMOKE.md)
  checklist (health / 7 games / rooms / stats / avatars / social / security).
- **Migrations:** when Postgres is enabled, run **`npm run db:migrate`** after every deploy —
  Friends need `0009_friends.sql` and the latest file on `main` is **`0014_online_matches.sql`**; a missing
  column surfaces as `/api/me → 503 migration_required`. The runner records what it applied in a
  `schema_migrations` ledger (Stage 40.1) and `/health/diagnostics` → `migrations` reports it ([`PRODUCTION_SMOKE.md`](PRODUCTION_SMOKE.md) §0.2).
- **Voice TURN (optional):** unset → STUN-only (strict-NAT users fall back to text). Set
  `VOICE_ICE_SERVERS` (server, runtime, served at `/api/voice/ice-config`) or the build-time
  `VITE_VOICE_ICE_SERVERS` to add a TURN relay — credentials are env-only, never committed.
- **Diagnostics:** `GET /health` (liveness + DB probe) and `GET /health/diagnostics`
  (safe operational snapshot — build/commit, uptime, **DB state**, **avatar readiness + reason**,
  **voice ICE mode** `stun_only|turn_configured`, room + socket counts, available game ids;
  aggregate-only, no private data / no credentials). Handy for a quick prod check without the
  Render dashboard.

## Current limitations

- **Single Node instance** — horizontal scaling needs Redis/pub-sub or sticky sessions.
  **Friends presence is per-instance** (a friend on another instance shows offline).
- **Voice is STUN-only by default** — strict/symmetric-NAT users (e.g. some mobile carriers)
  can't connect P2P and fall back to text unless a **TURN** relay is configured. Real
  cross-network voice must be verified manually (CI has no mic).
- **Ephemeral rooms** on the free tier unless `ROOM_STORAGE=pg` (Postgres); **ephemeral
  social** (chat/reactions lost on restart).
- **Avatar upload needs ffmpeg** at runtime (native Render has none → `503`; use the
  shipped Docker runtime to enable it); no content moderation console yet; no
  idle/slowloris timeout on body reads (infra concern).
- Public screens advance on a server timer (no manual skip online).

## Useful scripts

`npm run dev` (client) · `npm run server` (dev server) · `npm run server:prod` ·
`npm run build` · `npm run verify` (typecheck + tests + build + e2e, sequential) ·
`npm test` · `npm run e2e` · `npm run soak` / `soak:deberc` (bot soak) ·
`npm run db:migrate` · asset generators: `npm run icons` / `sounds` / `visuals` /
`visuals:webp`.
