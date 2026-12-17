# ApplyAlter: notes for Claude

Read this before exploring. README.md has the feature tour, the "Project layout" (every backend module) and the
table list; DEPLOY.md has hosting; ROADMAP.md has open items. Growth/SEO plans: GROWTH-PLAN.md,
SEO-AUDIT-REPORT.md, COMPETITOR-AUTOAPPLYMAX.md (competitor audit + plan to beat it, 2026-12-15). **Keep this file current: when a change makes a
line here wrong or adds a new rule/flow worth knowing, update it in the same change.**

## Stack and where things are
- Backend: FastAPI + Postgres, `backend/agent/`. Routes in `api.py` (user), `admin_api.py` (`/api/admin`),
  `routes_*.py`. Schema + migrations in `db.py` (`CREATE TABLE` text for new DBs; `_migrate` adds missing columns
  to old ones; fill old rows there too).
- Frontend: Next.js 15 app router, `frontend/src/`. API client `lib/api.ts`, types `lib/types.ts`, UI kit
  `components/ui.tsx` (`Button`, `ErrorBox`, `Card`...), admin sections `components/admin/`.
- **Chrome extension source = `frontend/extension/`** (manifest version there, styles in panel.css + ui.css;
  build: `npm run build:extension`; form-fill test `node extension/test/autofill.test.cjs`, needs jsdom).
  The root `applyalter-extension/` + `.zip` are an OLD build: never edit or upload them.
- Hosting: Next.js (Vercel) proxies `/api/*` to the backend (Render), see `next.config` rewrites; or docker-compose.

## Rules that are easy to get wrong
- HTTP from backend code: `requests` (httpx is test-only in requirements.txt).
- Platform settings: add to `platform_settings.DEFAULTS` + `BOOLS`/`LIMITS`/validation in `save_settings`; secret
  keys go in `KEY_ENV` (encrypted in DB, env fallback; read one with `platform_settings.key(conn, name)`).
  Admin UI for them: `components/admin/AdminKeysAndSettings.tsx` (`KEY_ROWS`, `KEY_GROUP`, sections).
- User row: `db.user_by_id` selects explicit columns and `db.update_user` whitelists fields: add new columns to both.
- Client IP: `geo.client_ip(request)` (api.py `_client` wraps it; tests monkeypatch `api._is_local`).
- Loading (decided 2026-12-14): never hold a whole page behind one `Promise.all`; each card loads and shows its
  own skeleton/"…", a reload keeps old content on screen. AccessGate draws from the user kept in sessionStorage
  (`rememberMe`/`rememberedMe` in api.ts, cleared on logout/account switch) while `/me` refreshes; use `useUser()`,
  not another `api.me()`. `request()` shares identical GETs already in flight.
- Market score (`market.py`): the job pool is kept parsed in memory per process (`_refresh_pool`, re-checked at most
  once a minute, at once after `tag_pool` tags new posts); the signed-in `/api/resume/market-score` uses
  `evaluate_saved` (result cache by resume + search + pool version). The public score never caches (promises nothing
  is kept). Tests reset both via `market.clear_caches()` in conftest.
- Daily search (`scheduler.py`, decided 2026-12-14): each user picks the hour their list is ready by
  (`config.schedule.hour`, 5-22 IST; null = admin `auto_run_hour`). `tick()` (every minute, or `/api/cron/daily`)
  starts users whose slot has come: hour-1 + `slot_minute(uid)` (spread over 50 min) and books them in `daily_runs`
  (one row per user: status, skip reason, new_jobs, emailed; `claim_daily_run` = once a day across processes). Runs
  go through one worker pool of `auto_run_parallel`. `started_at` marks the jobs that run found: `/api/daily/jobs`
  is the in-app daily list (dashboard `DailySearchCard`), `/api/daily` GET/PUT = status + settings (also the
  Settings "Daily search" card and the extension Me row). Away 14 days: paused + one email (`send_pause_notices`).
  After a search the user runs on the dashboard, `DailyPrompt` asks once (localStorage `aa_daily_prompt`) "want this
  every day, ready by …?". Admin "Run now" (`run_pass`) still runs everyone at once.
- Server clock = India time: `agent/__init__.py` sets `TZ=Asia/Kolkata` (`APP_TZ` overrides), so naive
  `datetime.now()` strings, `db.today()` / `db.month_start()` and the browser's display all agree (decided
  2026-12-14; rows written before that are UTC). Code that needs UTC uses `timezone.utc` explicitly (cms_blog).
- Deleting an account: `db.delete_user` (never a bare `DELETE FROM users`): payments and usage stay with
  `user_id` NULL so past revenue/AI cost don't change. Refunds store `refunded_paise` + `refunded_at`; Revenue
  counts sales by `paid_at`, refunds by `refunded_at`. "Paying" = a payment with status paid/partially_refunded
  (`admin_api._PAID`), the same everywhere. Admin counts leave out `role = 'admin'`; "active" = `last_seen_at`.
- Website pages (simplify plan, decided 2026-12-14): one job, one place. Jobs = finding/choosing (new, saved,
  skipped); applied/interview/offer/rejected live only in the Tracker (`TRACKED` in jobs/page.tsx; old
  `/jobs?status=applied` links go to /tracker). Dashboard = daily list, "Do these today", best match + matches,
  3 numbers (new today, reply rate, interviews/follow-ups); no pipeline/skills/resume-health/weekly-goal cards
  (Tracker and Resume show those). Don't add them back to the dashboard.
  Resume file (upload/paste/preview, `ResumeFileCard`) and Get found (`GetFound`, tab `/score?tab=found`) are on
  the Resume page only; Job sources (`/portals`: `SourcesCard` + search links + alert import) holds all sources.
  `/share` and `/guide` are redirects only.
- Bell (decided 2026-12-14, `notify.py`, table `notifications` + `notify_prefs`): only what is about this user, new
  and actionable, each with a link. One row per key (`push` replaces + marks unread; `once=True` keeps it),
  `resolve` removes it when done, pruned after 30 days. Hooks: scheduler (daily_ready, daily_skip for fixable
  skips, admin failed count + job sources failing hourly), errors.record (new error / 10th/100th/1000th time, gone when
  marked fixed), AI budget used up (once a day, providers.no_key_message), billing (paid/refund, user + admins), coins.spend (low sparks once), feedback +
  report-problem (admins), follow-ups synced on read, AI task finished on another page (`lib/tasks.ts` ->
  `/api/notifications/task-done`). Admin kinds start with `admin_` (`?admin=1`). UI: `components/NotificationBell.tsx`
  (website only; per-kind mute in its settings). Extension gets no bell/notifications (user, 2026-12-14): its Daily jobs badge is enough. No announcements or emails-in-bell.
- Profile/resume scoring and AI rewrite prompts follow `PROFILE-RULES.md` (4 gates, 100 points, never invent facts).
- Free tool pages use `FreeToolPage` (optional `article`: 10-point self-check + long-form sections + before/after
  pairs) and `ToolGuide` (FAQPage + HowTo JSON-LD). Text about what a tool checks must match its backend code (ATS
  page ↔ `resume_check.checks()`, 9 checks; keyword ↔ `routes_tools.keyword_report`; score ↔ `market.evaluate`
  (5 parts, 60-day posts, min 15); profile ↔ `profile_check.report` (4 gates); fake job ↔ `trust.text_flags`).
  `/resume-score` has its own layout and uses `ToolArticleView`. Page titles from code are only fallbacks: Admin →
  SEO wins. Phase 1 of COMPETITOR-AUTOAPPLYMAX.md (long-form tool pages) done 2026-12-15, not deployed.
- Phase 2 (2026-12-15, not deployed): `/resume-keywords` + `/resume-keywords/<role>` read the India job-market
  snapshot (`fetchJobMarketPage("india", role)`); indexed only when indexable and >= 5 skills
  (`seo_jobs.RESUME_KEYWORDS_MIN_SKILLS`, also in `sitemap_entries`). `/compare` + `/compare/<slug>` from
  `lib/compare.ts` (competitor facts only from their own site, with a `checked` date; our prices from live config;
  added to sitemap.ts). Both prefixes are in middleware OPEN_PAGES. Jobscan/Teal compare pages wait for verified prices.
- `/resume-bullet-checker` (2026-12-15): `agent/bullet_check.py` (7 weighted checks per bullet; a made-up-looking
  number fails both "believable" and "result"), route `/api/public/tools/bullet-check` (teaser = score, counts,
  weakest bullet; full = every bullet), `BulletChecker.tsx`. A new free tool is listed in: middleware OPEN_PAGES,
  robots.ts, cms_seo BUILTIN_PAGES + robots allow, sitemap.ts fallback, PublicHeader tools, SiteFooter, llms.txt.
  `/resume-length-checker` (2026-12-15): `agent/length_check.py` (bands via `market.band`, limits inside the ATS
  300-900 words and bullet 30 words; PDF page count from the upload), route `/api/public/tools/length-check`,
  `LengthChecker.tsx`. Landing pages on existing tools (no new backend): `/naukri-profile-checker`
  (`ProfileChecker initialPlatform="naukri"`) and `/fresher-resume-checker` (`PublicScore initialYears="0"`); both
  tools take a `path` prop for the after-sign-up return. No more new tools for now (user, 2026-12-15): effort
  goes to blogs that link to the tools.
- Hand-written blog posts: `agent/blog_drafts.py` (POSTS), seeded once per DB as DRAFTS by `cms_seo.ensure_seed`
  (after its lock; setting `blog_drafts_*`); an existing slug is skipped. The admin publishes them in Admin -> Blog.
  For a new batch, add posts with a new SETTING key. `blog_ai.TOOL_LINKS` lists every tool page Gemini drafts may
  link. Test: every internal href in a draft must be an existing `frontend/src/app` route.
- Security (2026-12-14): "Log out" ends that login on the server (`db.revoke_session` -> `revoked_sessions`, checked in
  `deps.current_user`, `routes_tools.viewer`, `_is_admin_session`); password reset still ends all (`session_epoch`).
  API docs (/docs, /openapi.json) are off unless `API_DOCS=1`. Website CSP lives in `frontend/next.config.ts`
  (`CSP`); a GTM tag loading from a new site needs `CSP_EXTRA_HOSTS`.
- Comments/docstrings explain the *why* in plain words; match the existing style. User-facing text is plain English.

## Account gates (backend `account.gate`, enforced in `deps.current_user`, 403 + `X-Next-Step`)
- `verify_phone`: SMS OTP via MSG91 (`sms_otp.py`). Active only when `require_phone_verification` is on AND MSG91
  key + template id are set (or `SMS_OTP_DEV=1` locally: code printed in server log). Otherwise the older
  `verify_email` gate applies. Admins never gated. +91 numbers only; one number per account.
- Users with `phone_legacy=1` (email-verified before phone checks) may skip until the rollout deadline
  (`app_settings.phone_rollout`, set by Admin -> Site "Start" button, `phone_grace_days`). `/api/auth/me` gives
  `phone_prompt`.
- Email is no longer the gate in phone mode: it's required for the daily search (`daily_needs_email`) and 100%
  profile (`account.completion`). Platform AI is withheld when `providers.needs_verification(ctx)`.
- Frontend: `components/AccessGate.tsx` (PhoneStep/VerifyStep), `components/PhoneVerify.tsx`
  (form, Account card, ProfileCompletion). Extension: `renderVerifyPhone` (OTP typed in the panel) / `GATE_STEPS`.

## Extension vs website (decided 2026-12-14)
- They are separate products: plan each one's navigation and features on its own; don't make one mirror the
  other (user, 2026-12-14). Shared backend APIs are fine.
- Extension = quick work beside a job post; website = setup and big tools (daily search, resume builder, tracker,
  interview prep, billing history). Me tab's "More on ApplyAlter" group links there.
- Landing page `app/page.tsx` is extension-first (user, 2026-12-15): hero → demo video → 3 extension steps →
  "never fake" promise → web app as "more" (daily jobs etc.) → pricing → FAQ. Few words, nothing that changes
  daily. Demo = `DEMO_VIDEO`/`DEMO_POSTER` constants (file in `frontend/public/`; empty = placeholder frame).
  Header main desktop button = Add to Chrome; phone menu keeps Start free.
- Panel menu (decided 2026-12-14): signed in and panel >= 340px wide (`RAIL_MIN_WIDTH`), the `.tabbar` is a slim
  64px icon strip on the left (`body.rail-slim`, `applyRail()`); "Hide" (`#rail-pin`, saved as
  `applyalterRailHidden` in chrome.storage.local) folds it back to the ☰ slide-out menu, whose "Keep open" brings it
  back. Narrow panels always use ☰. Keep "This tab" (current page) first. "Daily jobs" view (`renderDaily`, from
  `/api/daily` + `/api/daily/jobs`): today's list first, then setup (hour, on/off, email); the badge counts new jobs
  until the view is opened (`applyalterDailySeen`).
- Search pages (`annotateSearchCardsInTab`): untracked cards get "New" / "Seen" (opened once; job keys kept in
  `applyalterSeenCards`, last 3000). Nothing is hidden for being seen; portal links stay newest-first where the
  site allows it (LinkedIn, Indeed, Reddit, X), elsewhere the chip says to sort by date there.
- Login / signup / 2FA happen in the panel (`authForm`, `authPost`, `authAct` in panel.js; never `act()` while
  logged out: it re-checks the account and redraws). Same session cookie as the website. Google/LinkedIn login
  and "forgot password" open the website. Extension signups send first-touch source `chrome_extension`.
- Sparks: `openSparks()` sheet lists `/api/billing` packs + "Your own amount"; "Buy" (`payInWindow`) opens the
  website's `/extension/pay?item=<code>[&sparks=N]` in a small popup window (`chrome.windows.create`), which runs
  the same Razorpay Checkout as the website (`useCheckout`; Razorpay can't run inside an MV3 extension). The panel
  polls the balance every 3 s and closes the window once it goes up. No payment links / UPI QR (user wants the
  website's payment flow only).
- Custom sparks (decided 2026-12-14): the user types a number of sparks (item `custom` + `sparks` in
  `/api/billing/order`); the server prices it (`coins.custom_quote`: rate of the biggest pack that number reaches,
  rounded up; points to a pack that gives as many for no more). Admin -> Sparks: `custom_enabled`, `custom_min_inr`
  (default ₹50), `custom_max_coins` (in `coins.EXTRA_DEFAULTS`). UI: `CustomBuy` in the Buy popup (a 402 starts it
  at the missing sparks), `/account?buy=custom&sparks=N`, `/extension/pay?item=custom&sparks=N`, extension
  `customSparksRow`.

## Location and sign-up source
- `geo.py`: IP -> country/state/city offline (DB-IP Lite mmdb in `<data dir>/geo/`, auto-downloaded monthly;
  `GEOIP_DB` to override). Saved as `signup_*` (signup / new OAuth) and `last_*` (login, MFA, hourly in deps).
  IP is never stored.
- First visit's source (utm > referrer > direct) kept in localStorage by `lib/analytics.ts` (`trackFirstTouchOnce`,
  consent-gated) and sent after sign-up to `/api/auth/first-touch` -> `users.signup_source/medium/campaign/...`.
- Admin: `/api/admin/signup-insights` -> `components/admin/SignupInsightsCard.tsx`; users list shows location/source.

## Theme
- Palettes riso | slate | forest in `frontend/src/app/palettes.css` + `lib/palette.ts` (default from
  `NEXT_PUBLIC_PALETTE`, `.env.example` = slate). Admin choice = setting `brand_palette`; root layout reads it from
  the public bootstrap (revalidates every 60 s); `/api/auth/me` also returns it. No reload button (user said no):
  `applyPalette()` in AccessGate paints it from /me, `broadcastPalette()` on admin save + `ThemeSync` (root layout)
  repaint other open tabs; the extension applies it at start.
- Future (not now): custom brands from one primary colour + automatic contrast, see ROADMAP.md.

## Tests
- `npm run db` (docker) then `npm test`. Tests empty their DB each test: never point them at real data.
- Without docker/venv (this machine): install deps with `pip install --target <scratch>/pydeps -r backend/requirements.txt pytest`,
  start a throwaway Postgres 16 (`/usr/lib/postgresql/16/bin/initdb -U applyalter --auth=trust`, port 5433,
  `createdb applyalter_test`), run `PYTHONPATH=<scratch>/pydeps python3 -m pytest` in `backend/`.
  Tests pick the DB from `APPLYALTER_TEST_DATABASE_URL` (not `DATABASE_URL`): never run two pytest runs at once.
  Known unrelated failures there: backup test (pg_restore newer than server), date-dependent `test_daily_coins`,
  2 resume-PDF tests.
- Frontend checks: copy `frontend/` to scratch, `npm ci --ignore-scripts`, `npx tsc --noEmit`, `npx eslint <files>`.
- `tests/conftest.py` pins env vars (MSG91_*, SMTP_*, PLATFORM_*...) so a dev `.env` can't leak in; add new
  secret env names there.
