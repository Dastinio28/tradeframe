# Sync audit: browser storage vs account (2026-10-06)

Rule: user data and preferences follow the account (multi-device). Class **a** = should follow the account, **b** = device-local by nature, **c** = already synced.
Mechanism for class a: `users/{uid}.prefs = {key:{v,t}}` (newest stamp wins), logic in `public/assets/prefs.js`, wiring in `app.html` (section "ACCOUNT PREFERENCES SYNC"), rule `prefsOk()` in `firestore.rules`.

## Keys found (app.html, index.html, assets/*.js, static pages)

| Key | Where | Class | Decision |
|---|---|---|---|
| `tf_theme` | app, stats.js, head bootstrap on every page | a | **synced** as `theme` (bootstrap still reads localStorage; remote newer value updates localStorage + UI) |
| `tj_nav_prefs` | app (sidebar section visibility) | a | **synced** as `nav` |
| `tf_partners_hide` | app (dashboard partner banner, 30 d) | a | **synced** as `hidePartners` |
| `tf_tv_promo_hide` | app (stats promo, 30 d) | a | **synced** as `hideTv` |
| `tf_vps_promo_hide` | app (AI promo, 30 d) | a | **synced** as `hideVps` |
| `tf_ad_hide_<slot>` | app (dismissed ad slots, 30 d) | a | **synced** as `ad_<slot>` |
| `tf_kb_hint` | app (keyboard-shortcut hint shown once) | a | **synced** as `kbHint` |
| `tf_exp_milestone_armed_<acct>` | app (expectancy milestone armed flag) | a | **synced** as `exp_<acct>` |
| `tf_profit_target_armed_<acct>` | app (profit-target milestone armed flag) | a | **synced** as `pt_<acct>` |
| `tf_acct_setup_skip_<acct>` | app (account setup modal skipped) | a | **synced** as `sk_<acct>` |
| `tf_ref_seen_<uid>` | app (referral month already celebrated) | a | **synced** as `rs_<uid>` (own uid only) |
| `tf_courses_log`, `tf_courses_done` | courses-data.js, app | c | already synced (`users/{uid}.courses`) |
| `tf_prefs_t` | prefs.js (local stamps) | b | helper for the sync, cleared at sign-out |
| `tf_cloud_uid` | app, courses.js, courses-sync.js | b | flag "a session exists", cleared at sign-out / signed-out state |
| `tf_desktop_hint_seen` | app (phone-only "desktop exists" hint) | b | left local: about the device, not the user |
| `tf_ad_postsave` | app (post-save ad, once per 24 h) | b | left local: ad frequency cap |
| `tf_aff_click_<id>` | app (affiliate click time) | b | left local: write-only, never read |
| `tf_ref` | app, index.html (pending referral link, 30 d) | b | left local: exists before the account does |
| `tf_st_av:*`, `tf_st_*` | app, tf-stats.js (anonymous visitor dedupe) | b | left local by nature |
| `tf_st_open`, `tf_sw_heal`, `tf_from_app` (sessionStorage) | app, tf-stats.js, courses.js | b | temporary session state |
| `tf_pro_<email>` | app | b | defined but unused; Pro entitlement is server-only |
| `tf_stats_period` | assets/stats.js (owner-only admin page) | b | left local: separate admin bundle with its own sign-in, not a customer preference |

Not in browser storage (checked): no cookies, no IndexedDB use by the app itself (Firestore offline cache only), the dashboard period/filters and view modes are in-memory only (not persisted anywhere, so there is nothing to sync).

## Already in Firestore (before this change)

- `users/{uid}`: `activeAccountId`, `onboarded`, `subscription` (server-only), `courses`, now `prefs`.
- `users/{uid}/accounts/{id}`: name, color, accountType. `.../meta/state`: rules, R value, schedule, checklist, prop-firm settings, capital. `.../trades`, `.../calNotes`.

## Sync rules of the mechanism

- Whitelist and value validation in `assets/prefs.js`; max 60 keys, values are strings up to 2000 chars (`null` = removed).
- Pushed batched 1.5 s after the last change (and on `pagehide` / sign-out); merged at `loadAccounts()` and by the live user-doc listener.
- Legacy local values (no stamp) are pushed with `t:0`: any real remote value wins, a first value is never lost.
- Sign-out removes every synced key and the stamps (theme falls back to the OS preference, like a fresh browser).
- `stats.js` stamps its theme toggle so the choice made there wins at the next app sync.
