# ApplyAlter product audit (2026-12-24)

Whole product, read from the code on 2026-12-24 (working tree; the repo has no commits yet, so this is the code, not
what is deployed). Five areas: security, backend speed and reliability, website, Chrome extension, money and
engineering process. Every item marked **checked** was read in the code by hand after the review; **likely** means the
code points that way but it needs a look on the live server.

Earlier audits still apply where not repeated: API-PERFORMANCE-AUDIT.md (status of its items in section 8),
SEO-AUDIT-REPORT.md, COMPETITOR-SEO-2026-12.md.

## Status after the fixes (2026-12-24, same day)

Fixed in code (not deployed): everything below except the items listed here. Also decided: 2-step login is now for
admin accounts only (1.1 then only matters for admins, and is fixed for them).

Not done, on purpose or needs you:
- 1.2 client IP: the code can now use a trusted header (`TRUSTED_IP_HEADER`), but which header is right must be
  checked on the live site first: open `/api/admin/ip-check` as admin (DEPLOY.md, "Client IP").
- 1.5 LibreOffice runs without outside links and without secrets, but still inside the API container (no separate
  network-less container yet).
- 2.3 more than one uvicorn worker: sparks are now safe for it (database lock), but the in-memory rate limits and the
  scheduler still assume one process, so `--workers 1` stays.
- 4.5 extension `https://*/*` permission: unchanged; switching to optional permissions needs testing in real Chrome.
- 6.5 git: no commit made (only when you say so); the old `applyalter-extension/` build and big files are still staged.
- 2.8 `auto_emails.facts`, `due_users` JSON parsing, `_find_saved_job` loop: left as they are (small at today's size).
- 7: the "order-dependent test" was wrong: a same-day change made `/api/stats` open before verification
  (soft entry gate); the test now checks the AI route instead.

## Fix first (top 12)

| # | Problem | Area | Effort |
|---|---|---|---|
| 1 | Password reset logs in without the 2FA code (admins too) | Security | Small |
| 2 | Spark-expiry emails nearly every weekday, ignore unsubscribe, no unsubscribe link | Email / trust | Small |
| 3 | A deploy or restart during the day loses that day's daily search for queued users | Reliability | Small |
| 4 | No tests/lint in CI, every push to main goes live; deploy can skip backend changes | Process | Small-Medium |
| 5 | Extension sends the address of every page the user opens to the server (store-review risk) | Extension / privacy | Small |
| 6 | Extension downloads the whole job list on every non-job page | Speed | 1 line |
| 7 | Rate limits probably see Vercel's IP for everyone (one bad user blocks logins for all) | Security | Medium (check live first) |
| 8 | Tracker and Jobs silently lose jobs past 300 | Website | Medium |
| 9 | New user's first search shows raw job-board errors in a red box | Website / first value | Small |
| 10 | Form answers charged after the AI runs: parallel clicks get free AI | Money | Small |
| 11 | Each tailor stream holds a DB connection for its whole run (40 at once = site-wide errors) | Reliability | Small |
| 12 | Anyone, logged out, can open auto-fix GitHub issues + AI runs via /api/client-error | Security | 1 line |

---

## 1. Security and privacy

**1.1 HIGH (checked): password reset skips 2FA.** `backend/agent/api.py:796-805` `reset_password` calls
`_set_session` straight after the token is used, never checking `totp_enabled`. Login and Google sign-in both ask for
the code. Whoever controls the mailbox (or one reset link) gets a full session; for an admin with forced 2FA that means
the admin panel. Fix: if 2FA is on, save the new password but answer `{"mfa_required": true, ...}` like `login()`.

**1.2 HIGH (likely, check live): every IP-keyed limit sees one IP.** `geo.py:56-75` takes the visitor from
`X-Forwarded-For` with `PROXY_HOPS=2` (written for the old Render setup). `deploy/Caddyfile.api` is a plain
`reverse_proxy` without `trusted_proxies`, and Caddy replaces an untrusted incoming `X-Forwarded-For` with the peer
(Vercel / Cloudflare). Then sign-up (5/h), failed logins (30/15 min), free tools (10/h), public score (5/h), phone OTP
limits are shared by everyone, and signup/last location shows Vercel's region. Check: Admin -> signup insights; if new
users all show one US city, confirmed. Fix: Next proxy forwards the client IP in its own header plus a shared secret,
trusted only when the secret matches (or Caddy `trusted_proxies` + Cloudflare ranges, then retune `PROXY_HOPS`).

**1.3 MEDIUM (checked): logged-out visitors can feed auto-fix.** `/api/client-error` (`api.py:377-388`) needs no login
and records source `browser`; `autofix._SKIP_SOURCES = {"report"}` (`autofix.py:32`) so each new message can open a
GitHub issue that an AI with repo write access reads (prompt-injection path, burns the daily limit and AI credit). Off
by default. Fix: add `"browser"` to `_SKIP_SOURCES` (the admin can still "Send to auto-fix" by hand).

**1.4 MEDIUM (likely): free tools read uploads before the rate limit.** `routes_tools.py:116-123` runs
`read_resume()` before `gate()`; a .docx zip bomb inflates in memory (python-docx) in the single worker. Fix: `gate()`
first; refuse a .docx whose unzipped size > ~50 MB or ratio > 100.

**1.5 MEDIUM (likely): LibreOffice converts user .docx inside the API container** (`docx_fill.py:423-440`), which has
the network, `/data` (secret.key, backups) and env secrets. Linked images / fields can fetch internal URLs. Fix: strip
`TargetMode="External"` relations before converting; run soffice without network as a user without `/data`.

**1.6 LOW: IP and email kept against the privacy page.** `phone_otps.ip` (`db.py:695`, never cleaned) and the email +
IP in `app_errors.detail` / `errors.log` (`errors.py:173-182`, kept after account deletion). Privacy page says "never
the IP address". Fix: don't store them, or prune after a day and on delete.

**1.7 LOW: 2FA guessing never locks** (20 tries / 15 min, window of 3 codes: ~0.6 %/day with a known password). Fix:
10 wrong codes in 24 h blocks 2FA until a reset + email the user.

**1.8 LOW: `/api/events` accepts logged-out cookies** (`activity.py:244-250` checks only the signature). Data
integrity only. Fix: check `session_revoked` / epoch in the flush.

Checked and fine: cookies (httpOnly, Lax, Secure), logout revoke, Google OAuth state + nonce, reset/verify codes
(hashed, single use, expiry), SMS OTP limits, every `/api/admin/*` route requires admin, no IDOR (queries filter by
`user_id`), no SQL injection (values always parameters), Razorpay signature + webhook HMAC, server-side pricing,
SSRF guard on job pages, open-redirect guard, escaped email HTML, encrypted platform keys, no CORS.

## 2. Backend speed and reliability

**2.1 HIGH (checked): a restart loses today's daily search for queued users.** `scheduler.py` books the user in
`daily_runs` as `queued`, then submits to an in-memory pool. `claim_daily_run` (`db.py:1532-1540`) only re-books when
`run_date` differs, and nothing re-queues `queued`/`running` rows after a restart. Every deploy or crash in the day
drops those users' lists with no email. Fix: at scheduler start, reset today's `queued`/`running` rows with no
`finished_at` (or started > 30 min ago) so they are claimed again.

**2.2 MEDIUM-HIGH (checked): tailor stream holds a connection for the whole stream.** `api.py:2401` depends on
`current_user`, which takes `get_conn`; FastAPI closes that dependency only after the stream ends (1-3+ min). Pool max is
40 with a 10 s wait: ~40 streams at once and every other request fails with PoolTimeout. A stream over 300 s also hits
the idle-in-transaction timeout. Fix: close the dependency connection before `return StreamingResponse(...)`.

**2.3 HIGH (design): one uvicorn process for everything.** `backend/Dockerfile` `--workers 1`: API, PDF rendering
(up to 6 renders per one-page fit), trust regex over 300 jobs, daily scoring, catalog sweep share one core. One hang =
whole API down. Sparks are safe only because of this: `coins._lock` is a thread lock, `_drain_lots` has no
`WHERE remaining >= ?`, no `CHECK (remaining >= 0)`. Order to scale: (1) `FOR UPDATE` / advisory lock + CHECK in
coins, (2) move in-memory rate limits to Postgres, (3) scheduler in its own container, (4) then 2-3 workers.

**2.4 MEDIUM: LibreOffice one at a time, no wait timeout, no cache** (`docx_fill.py:405`, `Semaphore(1)`): every view
of a "My design" Word resume cold-starts soffice while holding a thread + DB connection. Fix: cache the PDF by docx
hash, `acquire(timeout=20)` -> 503 busy, park the connection.

**2.5 MEDIUM: the bell does a heavy read + 2 writes per open tab per minute.** `notify.py:106-110` prunes (DELETE +
commit) on every GET; `followup.py:19-28` selects whole `applied` job rows only to count them. Fix: `COUNT(*)`, prune
once a day in the scheduler, skip `resolve` when nothing to resolve.

**2.6 MEDIUM: no self-healing, downtime on each deploy.** Compose `restart: unless-stopped` does not restart an
*unhealthy* container; each deploy recreates the only container (502s, kills streams and runs). Fix: autoheal sidecar,
`stop_grace_period`, graceful shutdown; later 2 replicas.

**2.7 MEDIUM: backups live on the same VM disk** and a failure only echoes (`deploy/backup.sh`). Lose the VM = lose both.
Fix: upload each dump off the box (OCI Object Storage / R2 / B2) and alert on failure.

**2.8 LOW:** `auto_emails.facts` aggregates all jobs every 10 min when a rule is on; `due_users` parses every user's
`config_json` every minute; `CLIENT_ERRORS` and `LoginLimiter.fails` dicts never shrink; no `user_id` index on
`payments` and several user tables; `_find_saved_job` (`api.py:1143-1160`) parses all saved jobs in Python when the
page isn't saved (the common case).

Checked and fine: timeouts on all 32 outbound `requests` calls, AI calls park the DB connection, background loops
survive exceptions, activity queue bounded and pruned, pool sizes fit Postgres's 100 connections, the new
`/api/dashboard` (one COUNT FILTER + capped lists).

## 3. Website

**3.1 HIGH (checked): the job list stops at 300 and the Tracker is built from it.** `db.search(..., limit=300)` ordered
by score (`db.py:1401`); Tracker filters that list (`tracker/page.tsx:81`). With daily searches (unscored) a user passes
300 in weeks; an older unscored applied job then vanishes from the Tracker, and the Jobs count is capped silently.
Fix: Tracker gets its own query (tracked statuses, no limit); Jobs paginates or says "300 of N".

**3.2 HIGH (checked): raw job-board errors on the first search.** `RunPanel.tsx:133` shows
"3 job boards had problems. First: <query>: <exception>" in an inline red box, and again on every mount. Breaks both
"calm message only" and "popups only". Fix: drop `r.errors` from the user view (admin has them); at most a muted
"some boards didn't answer".

**3.3 MEDIUM (checked): "Find jobs now" failure is a green success toast** (`dashboard/page.tsx:149`, no `"error"`
tone), and the button shows during setup, so a 400 "tell us what to search for" opens a second role form next to
QuickSetup. Fix: `toast(msg, "error")`, close the run panel on failure, hide the button while in setup.

**3.4 MEDIUM (checked): recruiter email spends sparks with no question** - `quick: kind === "email"`
(`jobs/[id]/page.tsx:274`), against the "never pass quick" rule. Fix: remove `quick` (and the option).

**3.5 MEDIUM: endless skeleton if `/me` fails** (`AccessGate.tsx:61-68`, `load().catch(() => {})`). A new user hitting a
502 right after sign-up has nothing to click. Fix: calm message + "Try again".

**3.6 MEDIUM: a failed reload empties Jobs and the Tracker** (`jobs/page.tsx:213-216`, `tracker/page.tsx:81` set `[]`
on error), looking like their jobs are gone. Fix: only set `[]` when nothing was loaded yet.

**3.7 MEDIUM: spark prices + low-balance hint under the job page's AI buttons** (`CoinHint`, `jobs/[id]/page.tsx:660,
2015-2035`), against the "no prices on action buttons" rule. Fix: remove it there.

**3.8 LOW-MEDIUM: inline red errors instead of popups:** `MatchReportDialog.tsx:212` (also doubles the 402 popup),
`DailyGift.tsx:231`, `FeedbackPrompt.tsx:156`.

**3.9 LOW, speed:** sweetalert2 imported statically in the root `ToastProvider`, so it ships on every SEO page (load it
on first popup); RunPanel re-fetches `/api/run` on every dashboard render because `onFinished` is an inline arrow (fix
together with passing "run started" to RunPanel, since that re-fetch is what shows progress today); Score page loads
300 jobs to show 6; no `dynamic()` imports anywhere.

**3.10 LOW:** no focus trap / focus return in UpgradeModal, JobDrawer, MatchReportDialog, bell, FilePreview;
QuickSetup file input not reset (same file can't be picked again); bulk move doesn't reflect partial success;
`aa_dash_last_visit` / gift "seen" are per browser, not per account; dashboard falls back to non-setup layout when
`/stats` fails.

## 4. Chrome extension

**4.1 HIGH (checked): whole job list on every non-job page.** `panel.js:2207` returns early only on `r && r.id`; the
server answers `{id: null}` when nothing matches, so the code also fetches `/api/jobs` (up to 300 rows, the heaviest
list query) on each tab switch / URL change. Fix: `if (r && "id" in r) return r.id || null;` (fall back only on 404).

**4.2 HIGH: page addresses sent for every tab.** `readTab` + `findSaved` send url/title/company as GET query
parameters for any https page, before checking it looks like a job. Bank/mail URLs with tokens reach the server and the
Caddy/uvicorn access logs. Chrome Web Store treats this as web-history collection. Fix: skip unless `looksLikeJob` or a
known board/ATS; send as POST body; strip the query string except job-id parameters.

**4.3 MEDIUM-HIGH: fast tab switching can show (and fill) the wrong job.** `detect()` (`panel.js:3766-3830`) has no
generation check between its awaits; a late `loadJob` from tab A lands on tab B. Fix: `gen = ++detectGen` and return
after each await if stale.

**4.4 MEDIUM (checked): submit tracking dies 30 min after the first fill in a tab.** `const until` is set once per
document (`panel.js:2034`); `__applyalterResetWatch` doesn't move it. On LinkedIn/Indeed (many jobs in one tab) later
applications are never marked Applied. Fix: `let until`, reset on each new fill.

**4.5 MEDIUM: `https://*/*` host permission** -> in-depth store review + "read and change all your data" warning. Fix:
list the main boards/ATS as required hosts; `https://*/*` optional, requested the first time on an unknown site.

**4.6 MEDIUM: two extension build scripts.** `frontend/scripts/build-extension.js` (runs in every Vercel build) doesn't
check that the localhost URL was replaced; the root `scripts/build-extension.mjs` does. Keep one.

**4.7 LOW:** no shadow-DOM search in autofill (some SmartRecruiters / SuccessFactors forms); `applyalterTabJobs` not
cleared on log out / account switch.

Checked and fine: no XSS (views built with textContent, only fixed SVG via innerHTML), no remote code, no secrets in
storage, MV3 worker keeps no state, observers/intervals cleaned, errors via `showErrorModal`, never presses Submit.

## 5. Money (sparks, referral, payments)

**5.1 HIGH (checked): spark-expiry reminder spam.** `coins.due_expiry_reminders` (`coins.py:756`) reminds for every lot
expiring in 3 days, and daily sparks are separate 7-day lots, so someone who claims daily and doesn't spend gets ~5
emails a week. `scheduler.send_coin_reminders` ignores `email_digest` (unsubscribe) and passes no
`unsubscribe_user` (no List-Unsubscribe). Spam complaints hurt the shared sender for every email (OTP, reset). Fix: no
reminders for `daily`/`daily_bonus` lots (or 1 a week), respect `email_digest`, add the unsubscribe header.

**5.2 MEDIUM: pause notice ignores unsubscribe** (`scheduler.py:531-538`). Fix: filter `email_digest`.

**5.3 MEDIUM (checked): form answers charged after the AI.** `routes_apply.py:289-321` checks the balance without
reserving, runs the AI, then `spend()` and swallows `NotEnoughCoins`. Parallel requests get free answers; token cost is
never settled here. Fix: charge up front, refund unused questions, settle extra like other AI routes.

**5.4 MEDIUM: delete + sign up again = 100 free sparks again** (and a new referral reward). Nothing remembers a deleted
phone/email. Fix: keep hashes of deleted phone/email; no welcome/referral sparks for a known identity.

**5.5 LOW:** referral monthly cap can race (count outside the lock); sparks credited on `verify_payment` signature
(authorized, not necessarily captured: keep Razorpay auto-capture on, or credit on capture).

Checked and fine: order activation exactly once (status guard + rowcount), refunds revoke once, daily claim primary
key, owed sparks capped and repaid from daily only, custom price on the server, failed AI actions refunded.

## 6. Engineering process

**6.1 HIGH (checked): deploy can skip backend changes.** `deploy-oracle.yml` decides from `git diff HEAD~1 HEAD` with
`fetch-depth: 2`: a push of several commits only sees the last. Fix: diff `github.event.before..github.sha`,
`fetch-depth: 0`, build all when `before` is zeros.

**6.2 HIGH: nothing checks code before it goes live.** No CI job runs pytest, tsc, eslint or the extension test; every
push to main deploys; AI auto-fix PRs get no checks. Fix: `ci.yml` (Postgres service, pytest, tsc, eslint, autofill
test) and make deploy `needs:` it, plus branch protection.

**6.3 MEDIUM: no rollback, no backup before deploy.** Images only `:latest` and pruned; migrations run at start.
Fix: tag by commit sha, keep 3; `pg_dump` before `up -d`; health check after deploy and roll back on failure.

**6.4 MEDIUM: untested money and email paths:** referral rewards, `send_coin_reminders`, `send_pause_notices`, the
form-answer charge, `routes_mail`, `routes_talent`, `routes_public`. No frontend unit tests; extension only has the
autofill test.

**6.5 MEDIUM: repo has no commits.** Everything is only staged on `master` (deploy uses `main`); one `git reset` loses
it. Also staged: a 10.8 MB `ApplyAlter Brand Board.html`, ~5 MB screenshots, and the old `applyalter-extension/` +
`.zip` that must never be used. Fix: first commit on `main` now; drop the old build from the index; move big files out
or to git-lfs.

**6.6 LOW, docs drift:** README "Project layout" misses ~34 modules; README says ~440 tests (now ~740); `render.yaml`
and DEPLOY option B (Render + Neon) still documented; conftest still pins GitHub/LinkedIn env names.

## 7. Test suite speed (11.5 min for 740 tests)

Measured on this machine:

| What | Time |
|---|---|
| Per-test database reset (drop schema, create 57 tables, migrate, new pool) | ~0.45-0.5 s, every test |
| Same reset by `TRUNCATE` of all 57 tables | ~0.27 s |
| Checking which tables have rows (all empty) | ~0.005 s |
| bcrypt cost 12, one hash / one check (measured while another run used the CPU) | ~1 s / ~1 s |
| bcrypt cost 4 | ~0.004 s |

Turning off `fsync` did not help, so the reset is CPU work, not disk. What to change, biggest first:

1. **bcrypt cost 4 in tests** (conftest patches `bcrypt.gensalt` or a `BCRYPT_ROUNDS` env read by
   `security.py`). 58 test files sign up / log in over HTTP, each paying 1-2 s.
2. **Build the schema once, then empty only the tables that have rows** (`TRUNCATE ... RESTART IDENTITY CASCADE` on
   those). Keep the full drop/recreate after tests that change the schema (`old_database`, migration tests).
3. **Later: pytest-xdist with one database per worker** (needs a DB name per worker; today one shared DB).

Measured run (2026-12-24, `--durations`): 740 tests in 672 s. Tests over 0.3 s: 289 test bodies = 409 s, 205
setups = 238 s; everything else ~25 s. The slowest files are the login/password ones (test_auth_email 62 s,
test_billing 50 s, test_phone_otp 48 s, test_admin 38 s). **bcrypt check:** 4 of those files (87 tests) took 167 s with
cost 12 and **70 s with cost 4** (same results), so bcrypt alone is ~58 % of their time. Expected whole suite with
both fixes: roughly 11 min -> 3-4 min (estimate, to be measured after the change).

**Test isolation bug found while measuring:** `test_auth_email.py::test_unverified_user_cannot_spend_platform_ai`
fails when run alone or with its own file (`/api/stats` answers 200: it uses `soft_user`, open before verification on
purpose) but passes in the full suite. So its result depends on what earlier tests left behind in memory. Fix the test
to match `soft_user` (check a gated route instead), and find the leaking state: any leak like this also blocks running
tests in parallel.

## 8. Status of API-PERFORMANCE-AUDIT.md (2026-12-18)

| Item | Now |
|---|---|
| Vercel region iad1 | Fixed in code (`frontend/vercel.json` regions bom1) |
| Extension double hop via applyalter.in | Partly (still through the site, now bom1) |
| No GZip | Fixed (`api.py` stream-safe GZip) |
| middleware-bootstrap 404 | Fixed in code (`seo_routes.py`) |
| `--workers 1` contention | Open (2.3) |
| `resume_file_b64` overfetch | Fixed (`include_file`) |
| 4 missing indexes | Fixed |
| `add_manual_job` O(N) | Partly (loop remains in `_find_saved_job`) |
| ~14 queries on `/me` | Partly (~15, all indexed; minor) |
| `app_settings` cache | Fixed (30 s cache) |
| `trust.pool_context` full scan | Partly (filter in Python, not SQL) |
| `jti` in token | Fixed |

## 9. Performance re-check and fixes (2026-12-24, later the same day)

Second pass over speed, after the fixes above. Everything below was fixed; tests in `backend/tests/test_audit_perf.py`.

- **Backend:** `/api/stats` is one `GROUP BY` instead of 5 passes; new `GET /api/jobs/counts`; jobs indexes
  `(user_id, fetched_at)` and `(user_id, score DESC, id DESC)`; dashboard "Recent activity" ordered by `created_at`
  (uses its index); `trust.pool_context` filters titles in SQL (big employers no longer read whole); the Word print
  cache now really hits (deterministic `_offline_copy`); `pdf_style.read` cached by file hash; starter jobs from the
  sign-up preview read descriptions only for the ~18 picked, max 3 runs a day per account; resume upload 30/h and
  typed save 200/h per account, checked before the file is read; `ensure_signup` no longer takes the money lock on
  every `/me` for a returning email/phone; `/api/jobs/find` works before verification (`soft_user`).
- **Website:** dashboard cards load on their own (no `Promise.all`), Save/Skip refreshes only the dashboard after
  500 ms, sparks change refreshes only stats; Tracker loads tracked and saved separately (saved 100, "Show all N"),
  50 cards per column + "Show more"; `react-markdown` loaded on demand (`/jobs/[id]` 260 → 226 kB first load);
  account page uses `useUser()`; shared 60 s `/api/stats` cache; popup library pre-warmed only inside the app;
  heartbeat 60 s; JobDrawer key listener once per job; bulk move max 6 at a time.
- **Extension (3.12.4):** account check trusts `X-Account` for 60 s unless the website navigated (far fewer `/me`);
  start-up loads counts, not the 300-row list; heartbeat 60 s.

Follow-up: the extension sends `X-Expect-Account` and the server refuses a write for another account (409), so the
60 s trust can't put a change in the wrong account; a Tracker search loads every saved job once.
Left: the extension changes are not yet tried in a real Chrome; `_find_saved_job` still loops in Python over a
user's jobs (fine at today's sizes).
