# Production Readiness & Deployment — Le Congo D'Abord

## Full security audit + hardening (2026-12-12)
Deep-dive over every API route, lib, and the Firestore/Storage rules. Findings fixed:
- **P1 — Sentinel admin endpoint was fail-OPEN.** `/api/security/sentinel` skipped
  auth when `SENTINEL_ADMIN_KEY` was unset, leaking the incident log (attacker IPs +
  payloads) and allowing unauthenticated paid AI triage calls. Now fail-closed via the
  shared `requireAdmin` (401 without a valid key — verified at runtime).
- **P1 — Stored-XSS via JSON-LD.** The three `dangerouslySetInnerHTML` JSON-LD blocks
  used raw `JSON.stringify`, which doesn't escape `</script>`. An AI-generated blog
  title/description could break out of the script tag. New `lib/jsonld.ts` escapes
  `<` `>` `&` and U+2028/9 to `\uXXXX` (verified: `</script>` no longer survives).
- **P2 — Timing-safe admin/cron auth.** Admin and cron bearer checks used `===`/`!==`.
  Centralized in `lib/adminAuth.ts` (`requireAdmin`, `requireCron`, `bearerMatches`)
  using SHA-256 + `timingSafeEqual`; applied to Sentinel, Trend console/API and all
  three cron routes.
- **P2 — Source-visible fallback secrets removed.** Sentinel's PoW secret fell back to
  a hardcoded literal (forgeable from source); now a random per-process secret when no
  env secret is set. Newsletter unsubscribe tokens dropped their hardcoded fallback and
  now fail-closed + constant-time compare.
- **P2 — Rate-limiter Firestore amplification.** `rateLimitShared` hit Firestore even on
  requests the in-memory cap already denied; now short-circuits on the local deny, so a
  flood can't amplify into billable Firestore transactions.

**Reviewed and confirmed sound (no change needed):** deny-all Firestore/Storage rules
with Admin-SDK bypass; atomic + idempotent ACU debit/credit/clawback (CAS + transactions);
HMAC webhook signature (constant-time, raw-body, amount-verified grants, idempotent event
claim); register whitelists fields (no self-activation); login withholds the spend token
until OTP (no email-only takeover); no `eval`/`child_process`/open-redirect; token auth is
in headers/body not cookies, so CSRF doesn't apply. **Accepted residuals (documented):**
`/api/members/me` and `/api/acu/balance` read by an unguessable 20-char member id; the PoW
human-gate blocks naive bots only (Turnstile is the real wall); CSP keeps `'unsafe-inline'`
for inline analytics — a nonce-based CSP is the next step but needs browser-tested rollout.

## Bot wall + shared-store rate limiting (2026-12-01)
- **Shared-store rate limiting** (`lib/rateLimit.ts` → `rateLimitShared`): cross-instance
  limits via a Firestore atomic transaction (collection `rate_limits`, denied to clients
  by the catch-all rule; Admin SDK bypasses). Falls back to the in-memory limiter when no
  service account is set, and **fails open onto that local cap** if the store errors, so a
  Firestore outage can't hard-down the API. All 15 rate-limited API routes migrated.
- **Cloudflare Turnstile** (`lib/turnstile.ts` + `components/TurnstileWidget.tsx`, layered
  into the human-gate via `humanGuardAsync`): **off until keys are set** — then verification
  is **mandatory and fail-closed** (invalid/missing token → 403; verify endpoint unreachable →
  fail-closed). Server-authoritative; the widget is UX only. Wired into register, login,
  checkout, agents/chat, growth/generate. CSP updated for `challenges.cloudflare.com`.
  Set `TURNSTILE_SECRET_KEY` + `NEXT_PUBLIC_TURNSTILE_SITE_KEY` to activate.

## Automated issue/bug detection + security (2026-12-01)
- **CI (.github/workflows/ci.yml)** on every push/PR: `npm ci` → typecheck → lint →
  production build (hard gate — regressions can't merge) + a self-contained secret
  scan + a dependency-audit report.
- **CodeQL (.github/workflows/codeql.yml)**: static security analysis (security-extended)
  on push + weekly.
- **Dependabot (.github/dependabot.yml)**: automated grouped dependency-fix PRs
  (prod/dev/actions), gated by CI.
- **Header hardening**: added COOP/CORP, X-Permitted-Cross-Domain-Policies, DNS-prefetch
  off, and CSP `object-src 'none'` / `frame-src 'none'` / `upgrade-insecure-requests`
  (on top of HSTS, X-Frame DENY, nosniff, Referrer-Policy, Permissions-Policy).
- **`/.well-known/security.txt`** (RFC 9116) for responsible disclosure.
- **No "impenetrable" claim** — defense-in-depth + continuous detection, not a guarantee.


## 🔒 Stabilisation lock — 2026-11-08
State frozen so nothing silently changes or drops:
- **Every direct dependency pinned EXACT** (no `^`) in `package.json`, matching the
  committed `package-lock.json`. `npm install` and `npm ci` now produce identical trees.
- **Reproducible build contract:** use `npm ci` (installs the exact lockfile). Verified
  green from a clean `npm ci`: `tsc` clean, `next build` compiled, 0 lint errors, all 22
  routes 200, 42 blog articles present.
- **Node pinned** `>=22.23.4 <23` (patched, EOL-20 excluded).
- Working tree clean and fully pushed at lock time. Tag: `lock-2026-11-08`.
- To change a dependency later, do it **deliberately** (edit the exact version + `npm install`),
  never via an unpinned range.


## Dependency security audit — 2026-10-24
Ran `npm audit` after a container rebuild (newer toolchain). Actions taken:
- **Next.js 14.2.3 → 14.2.35** (latest patched 14.2.x) — backports the critical
  CVEs (middleware auth-bypass, SSRF, cache-poisoning). We deliberately did **not**
  force `next@16` (a two-major jump the audit suggests): we use **no middleware, no
  `next/image`, no Server Actions**, so those CVE surfaces don't apply, and a
  double-major upgrade is a larger regression risk than the residual flag.
- **firebase-admin 12 → 14.5.0** — clears the `node-forge` high; API-compatible
  (modular imports unchanged), Node 22 satisfies it.
- **postcss → 8.5.26**, **@grpc/grpc-js → 1.14.6** (via `npm audit fix`) — cleared.
- **Removed** `images.remotePatterns: '**'` (unused — we have zero `next/image`)
  → closes the Image-Optimizer SSRF/DoS surface; set `images.unoptimized: true`.
- Removed the stale `NEXT_PUBLIC_API_URL` default (pointed at the deleted backend).

**Residual audit flags (documented, non-exploitable here):** `next` (critical by
version-range only — exploitable surfaces unused, 14.2.x backports applied),
`glob` (dev-only eslint tooling; CLI command-injection, we never run the glob CLI),
`postcss@8.4.31` (bundled inside Next's **build** tooling, not runtime-served).
Clearing these in npm's view requires `next@16` — tracked as a **planned, tested
migration**, not an emergency. Build-time/dev advisories do not reach the served app.


Honest status against the 7-part hardening request. **Deploy target: Firebase
App Hosting** (Next.js SSR). Verified: `tsc` clean, `next build` green, `next
lint` 0 errors, 14 key routes return 200 in the production build, APIs degrade
safely without keys.

---

## 1. Duplicate / conflicting files — CLEANED ✅
| Action | Why |
|---|---|
| **Committed `frontend/package-lock.json`** (was `.gitignore`d) | Non-deterministic installs were a real build-stability risk. Now reproducible. |
| **Un-tracked `frontend/tsconfig.tsbuildinfo`** | Build artifact should never be committed. |
| **Removed root `.env.example`** (stale "CDP-AI OS", Postgres) | Duplicate/legacy; `frontend/.env.example` is now the single source of truth. |
| **Removed `vercel.json`** | Conflicting deploy target. One target now: Firebase App Hosting. |
| **Removed `src/app/api/auth/[...nextauth]`** + `next-auth` dep | Dormant scaffolding holding a demo credential — a liability. Real auth is `/login` + `lib/memberAuth.ts`. |
| Rewrote `.gitignore` | Clear, one rule per domain; secrets never committed; lockfile explicitly kept. |

**Not deleted (deliberate):** `backend/` (FastAPI), `database/`, `docker-compose.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, root `requirements.txt`. These are the **reference/alternate-runtime** implementation and are **not used by the App Hosting deploy**. They are inert but kept per the "don't delete the scale-out story" note in PROJECT_STATUS. **Recommendation:** if you have committed to App Hosting only, delete `backend/`, `database/`, `docker-compose.yml`, both `Dockerfile`s and root `requirements.txt` in a follow-up — say the word and I will.

## 2. Dependency conflicts — RESOLVED ✅
- **Removed 6 unused deps:** `axios`, `zod`, `react-hook-form`, `@hookform/resolvers`, `date-fns`, `clsx` (0 imports) + `next-auth`.
- Moved `@types/*` to `devDependencies`.
- Added **`engines.node: ">=20 <23"`** (App Hosting requires a Node range; matches Node 20/22 support).
- Regenerated `package-lock.json` cleanly. `npm install` completes; no peer-dependency errors block the build.

## 3. Firebase App Hosting + Next.js — CONFIGURED ✅ (needs your project)
Added: **`frontend/apphosting.yaml`** (runConfig + env/secrets template), **`firebase.json`** (firestore + storage rules), **`.firebaserc`** (project alias placeholder), **`storage.rules`**.
- Next.js is SSR-native on App Hosting — no `output: export`. The one `experimental.serverComponentsExternalPackages: ['firebase-admin']` is required and supported.
- **In the Firebase console, set the backend Root directory to `/frontend`.**
- **Crons moved off Vercel:** the two jobs (`/api/seo/autopilot` daily, `/api/newsletter/send` weekly) now need **Cloud Scheduler** HTTP jobs hitting those URLs with header `Authorization: Bearer $CRON_SECRET`. Until then they simply don't fire (endpoints fail-closed).

## 4. Build failures — NONE (verified) ✅
Clean `tsc --noEmit`, clean `next build`, 0 lint errors. Nothing silenced.

## 5. Authentication & Security Rules — HARDENED ✅
- Dead NextAuth removed. Real member flow: `/register` → `/login` (lookup by email/phone) → `/mon-espace`, with a signed HMAC member token (`lib/memberAuth.ts`) that is **withheld on email-only login when enforcement is on** (`needsOtp`) to prevent account takeover.
- **`firestore.rules`**: money data (`acu_accounts`, `processed_payments`, `members`, `newsletter_log`) is **deny-all to clients**; `referrals`/`blog_views`/`blog` are client-read-only. No `allow read, write: if true` anywhere.
- **`storage.rules`**: default-deny; public assets read-only; member files server-only.
- **The seal requires the Admin SDK.** These locked rules only work once a **service account** is set (server writes bypass rules; clients are locked out). Deploy rules and set the service account **together** — see §6. The Firestore simulator will pass these rules; verify money collections deny an unauthenticated `get`/`write`.

## 6. Deployable (web) — READY TO DEPLOY; I cannot press the button ⚠️
I have **no access to your Firebase project, credentials, or console**, so I cannot produce a live URL or "confirm auth works in production" — that would be false. Everything is prepared. **You run:**
```bash
npm i -g firebase-tools && firebase login
# set project id in .firebaserc, then create the App Hosting backend (root dir = /frontend)
firebase apphosting:backends:create
# create each secret, then grant the backend access:
firebase apphosting:secrets:set FIREBASE_PRIVATE_KEY   # repeat per secret in apphosting.yaml
# uncomment the matching secret lines in frontend/apphosting.yaml, then:
git push        # App Hosting builds & rolls out from the connected branch
firebase deploy --only firestore:rules,storage    # deploy the locked rules WITH the service account set
```
- **Install pop-up ("webapp pop-up"):** added `components/InstallPrompt.tsx` — a dismissible PWA install card (`beforeinstallprompt`), wired in `AppShell`, hidden once installed.

## 7. Mobile packaging — GO for PWA, defer native wrapper ✅/⏸
- **GO (PWA):** installable manifest, iOS/Android splash + icons, responsive layout, install pop-up, mobile-first funnel. This is the right first mobile step — ship the PWA.
- **Auth persistence on mobile:** session is `localStorage` (survives PWA relaunch). Full cross-device/secure re-auth needs the **OTP/SMS provider** (not yet connected) — same dependency as web.
- **NO-GO (native wrapper) until:** Firebase live + payment/OTP providers connected, so the wrapped app isn't a shell over unfinished flows. Wrap only after §6 is live.

---

## Extra — deep activation / encryption / "impenetrable" / dummy data / testing

- **Everything wired & tested at the build level.** All routes render; all Firebase/AI/payment features are code-complete and **degrade safely** without keys (ledger `configured:false`, webhook fail-closed `503`, blog views `count:null`) — no crashes, no fabricated numbers.
- **End-to-end / at-rest encryption:** field-level AES-256-GCM (`lib/crypto.ts`) + HTTPS + locked rules + `firebase-admin` server-only writes. This is strong, standard encryption. Note: "E2E" in the strict sense (only endpoints ever hold plaintext, server never can) is **not** what a party OS with server-side AI/search needs, and claiming it would be misleading — what's implemented is encryption-in-transit + field encryption-at-rest + least-privilege access, which is the correct model here.
- **"Hacker-impenetrable": not a claim any honest engineer can make.** No system is impenetrable. What exists: the Sentinel human-gate (bot/injection/PoW), **Cloudflare Turnstile support** (code-complete, fail-closed once keys are set), **shared-store (Firestore) rate limiting** across instances, fail-closed webhooks, idempotent + atomic money ops, deny-all rules, no secrets in the bundle. **Remaining before launch:** set the Turnstile keys to activate the bot wall, and add Sentry for monitoring.
- **Dummy data: removed.** `lib/mockData.ts` is **deleted**. The six demo dashboards (`/dashboard`, `/dashboard/provincial`, `/dashboard/local`, `/ethics`, `/infrastructure`, `/policy`) now render an honest **pre-launch empty state** (`components/PreLaunchState.tsx`) — no fabricated members, numbers or activity — while keeping their real features (the AI agent panels, the report/generate forms, and real geographic data on the provincial view). The main dashboard reuses the **real** `PublicLedger` (real aggregates or honest pre-launch state). Fabricated named individuals are gone; `/candidates` keeps clearly-illustrative "Profil exemple" profiles solely to demonstrate the scoring mechanism (not real people). Verified: no dummy strings in the rendered HTML of any of the six pages.

## Honest go / no-go
- **GO now:** deterministic build, App Hosting config, locked security model, real member auth, PWA + install prompt, ≥90 SEO blog, honest data on public/trust pages.
- **BLOCKED on YOU (external accounts — no code can substitute):** Firebase service account (unblocks persistence, auth lookup, the ledger, and the rules seal), a mobile-money gateway (to actually charge), an SMS/OTP provider (secure re-auth), and the founder's real photo/bio.
- **RECOMMENDED before public launch:** Cloud Scheduler for crons, Sentry, **Turnstile keys** (bot wall is wired, keys activate it), and wiring the demo dashboards to real data (or empty states). *(Shared-store rate limiting is now implemented.)*

**Bottom line:** the platform is a *responsibly stabilised, deployable, production-grade codebase*. It is **not yet a live production service**, and cannot be until the external accounts above are connected — which only you can do. No false readiness.
