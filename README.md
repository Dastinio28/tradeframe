# Tradeframe

A trading journal for active traders: log every trade, review it on a calendar, and see what actually drives your results. It runs in the browser, as an installable web app, and as an Android app.

**Live:** [tradeframe.web.app](https://tradeframe.web.app) · **Android:** [tradeframe-android releases](https://github.com/Dastinio28/tradeframe-android/releases)

| Dashboard | Journal | Prop firm |
|---|---|---|
| ![Dashboard](public/assets/showcase/desk-dashboard-dark.webp) | ![Journal](public/assets/showcase/desk-journal-dark.webp) | ![Prop firm](public/assets/showcase/desk-propfirm-dark.webp) |

## The problem

Most retail traders keep their journal in a spreadsheet or a note-taking app. Those tools store trades but don't compute risk, R-multiples or prop-firm rules, and they don't surface patterns such as "losses cluster in one session" or "trades taken after a loss are worse". Tradeframe is a dedicated journal that does that analysis on the trader's own data, across devices.

## Key features

- **Trade log** with entries, exits, scaling in and out, screenshots, tags, emotions and setups.
- **Dashboard and statistics**: P&L, win rate, expectancy, R-multiples, drawdown, per-session and per-setup breakdowns (Chart.js).
- **Calendar** with daily notes.
- **Risk tools**: pre-trade checklist, weekly schedule, prop-firm challenge tracker and simulator.
- **Multiple accounts** per user.
- **Broker import and CSV export.**
- **Automated insights**: a local, rule-based analysis engine (`runAnalysis()` in `public/app.html`) cross-checks session, pattern and emotion across the user's trades and reports strengths and recurring problems. It uses no external AI API, so no trade data leaves the app and it costs nothing to run.
- **Courses**: 13 trading lessons with progress synced to the account.
- **Pro plan and referral codes**, granted server-side only.

## Architecture

```
Browser / PWA / Capacitor app (public/app.html, vanilla JS)
   │  Firebase Auth (Google)        Firestore (users/{uid}/accounts/{id}/trades | calNotes | meta)
   │  App Check (reCAPTCHA v3)      offline persistence, preferences synced per account
   ▼
Cloudflare Worker (worker/src/index.js, no dependencies)
   ├── POST /redeem          verifies the Firebase ID token, redeems Pro / referral codes
   └── POST /lemon-webhook   verifies the Lemon Squeezy HMAC signature, updates the subscription
       Signs Google service-account JWTs with Web Crypto to write to Firestore
```

Security model:

- The `subscription` field on a user document can only be written by the Worker; Firestore rules reject it from any client.
- Strict Content Security Policy, HSTS preload, `X-Frame-Options: DENY`, Permissions-Policy and COOP headers (`firebase.json`).
- Firebase Storage is locked (`storage.rules` denies everything); screenshots are compressed and stored inside Firestore documents.
- Third-party libraries (Firebase SDK, Chart.js) are pinned and served from `public/vendor/`, not from a CDN.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Vanilla JavaScript, HTML, CSS, Chart.js 4.4 |
| Backend | Firebase Auth, Firestore, Hosting, App Check |
| Server logic | Cloudflare Workers (Wrangler 4), Web Crypto |
| Payments | Lemon Squeezy webhooks |
| Mobile | Capacitor 8 (Android, iOS project), native Google sign-in |
| Tests | Node test scripts, Python Firestore Rules tests |

## Implementation notes

- **Worker without dependencies**: Firebase ID tokens are verified and Google OAuth service-account tokens are signed with the platform's Web Crypto API, which keeps the Worker small and auditable.
- **Tests run on production code**: `tests/tfA-metrics.mjs` and `tests/tfB-validation.mjs` extract the real functions from `public/app.html` and run them in a Node `vm` context.
- **Offline Worker tests**: `tests/worker-tests.mjs` runs the real Worker against an in-memory Firestore double.
- **Preference sync**: per-key timestamps, newest value wins (`public/assets/prefs.js`, documented in [docs/sync-audit.md](docs/sync-audit.md)).

## Running locally

```powershell
# Web app: serve the public/ folder with any static server, or use the Firebase emulator
npx firebase-tools emulators:start --only hosting

# Worker
cd worker
npm install
npm run dev

# Mobile
npm install
npm run build:mobile
npm run cap:sync
npm run cap:android
```

The Worker needs three secrets set with `wrangler secret put`: `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `LEMON_WEBHOOK_SECRET` (see `worker/wrangler.toml`). Billing setup values follow [docs/billing-secrets.example.json](docs/billing-secrets.example.json).

### Tests

```powershell
node tests/worker-tests.mjs
node tests/tfA-metrics.mjs
node tests/tfB-validation.mjs
node tests/prefs-sync.mjs
node tests/courses-sync.mjs
python tests/rules-tests.py   # Firestore rules, requires `firebase login`
```

## Status

In production at tradeframe.web.app, with an Android build distributed through GitHub Releases. Pro codes and referrals work; automatic Lemon Squeezy checkout is built but not yet switched on.

Known limitations: the app is a single large HTML file, there is no CI pipeline or `npm test` entry point yet, and the Firestore rules file is shared with another app on the same Firebase project.

## Future work

- Split `app.html` into modules with a build step.
- CI running the Worker, metrics and rules tests on every push.
- Turn on automatic checkout.
- An optional LLM-based trade review, kept opt-in for privacy.

## License

No license has been granted: all rights reserved. The source is published for review.
