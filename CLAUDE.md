# ApplyAlter: notes for Claude

Read this before exploring. README.md has the feature tour, the "Project layout" (every backend module) and the
table list; DEPLOY.md has hosting; ROADMAP.md has open items. Growth/SEO plans: GROWTH-PLAN.md,
SEO-AUDIT-REPORT.md, COMPETITOR-AUTOAPPLYMAX.md (competitor audit + plan to beat it, 2026-12-15),
COMPETITOR-SEO-2026-12.md (why the landing pages rank only for the brand name + ordered plan, 2026-12-20). **Keep this file current: when a change makes a
line here wrong or adds a new rule/flow worth knowing, update it in the same change.**

## Stack and where things are
- Backend: FastAPI + Postgres, `backend/agent/`. Routes in `api.py` (user), `admin_api.py` (`/api/admin`),
  `routes_*.py`. Schema + migrations in `db.py` (`CREATE TABLE` text for new DBs; `_migrate` adds missing columns
  to old ones; fill old rows there too).
- Frontend: Next.js 15 app router, `frontend/src/`. API client `lib/api.ts`, types `lib/types.ts`, UI kit
  `components/ui.tsx` (`Button`, `ErrorBox`, `Card`...), admin sections `components/admin/`. Admin structure
  (2026-12-24, max 2 levels): permanent flat left rail (`ADMIN_GROUPS` in `lib/adminTabs.ts`, NEVER swaps on Settings;
  `My Profile` pinned at bottom -> `/account`), groups Home | Daily Work (Inbox, Users, Jobs) | Growth & Revenue
  (Revenue, Comms, Website) | System (Ops, Settings); inline tabs = `ADMIN_SUB_TABS` (`Inbox`: All|Enquiries|Jobs|
  Scam|Reviews; `Users`: Accounts [stage column]|Activity|Insights; `Jobs`: Posted|Catalog|Sources; `Revenue`:
  P&L|Payments|Expenses|Plans; `Comms`: Emails|Templates|Announce; `Website`: Pages|Blog|Nav & Brand|Contact &
  Team|SEO [no hub]; `Ops`: Daily run|Errors|Audit log; `Settings`: General|Email|Auth & SMS [+ Phone rollout]|
  Payments|AI|Automation|Integrations [Job APIs + Auto-fix]). Old admin URLs/hashes go through `resolveLegacy`. `/account`
  is tabbed too (admin: Profile & Security|Data & Account; user: Profile|Sparks & Billing|More; hash anchors route,
  `?buy=` opens Sparks & Billing).
  A new admin tab goes in `lib/adminTabs.ts` AND in `ADMIN_GROUPS`.
- **Chrome extension source = `frontend/extension/`** (manifest version there, styles in panel.css + ui.css;
  build: `npm run build:extension` in frontend/ = root `scripts/build-extension.mjs`, not part of `npm run build`; form-fill test `node extension/test/autofill.test.cjs`, needs jsdom).
  The root `applyalter-extension/` + `.zip` are an OLD build: never edit or upload them.
  Store name (≤75) + summary (≤132) come from manifest `name`/`description`; dashboard cannot edit them. Current
  name "ApplyAlter AI-Powered Job Assistant: Resume Tailor, Cover Letter & Autofill" (2026-12-21; v3.14.0 now).
  "Is this page saved?" = `POST /api/jobs/find` (body, never a query string), only for pages that look like a job
  (`worthLookingUp`), with the address stripped to job-id params (`lookupUrl`); GET kept for old versions.
  Account check (3.12.4): `sameAccount()` trusts the `X-Account` header of any answer for 60 s (`noteAccount`,
  `ACCOUNT_FRESH_MS`) unless the ApplyAlter site navigated in some tab since (`siteNavAt`), else asks `/me`; a
  different id = the normal switch. Every panel call sends `X-Expect-Account`; `deps._resolve_user` refuses a
  write for another account with 409 (reads still answer). Start-up loads only `/api/jobs/counts` (`loadJobCounts`); views needing rows
  load the list themselves. Activity heartbeat 60 s.
- Hosting: Frontend (Next.js) on **Vercel** (`applyalter.in`, proxies `/api/*` via `next.config` rewrites to `BACKEND_URL`), Backend (FastAPI + Postgres 17) on **Oracle Cloud Free Tier** (`api.applyalter.in`, deployed via `.github/workflows/deploy-oracle.yml` in `api` mode with `deploy/docker-compose.api.yml`, fronted by Caddy / Cloudflare), or full-stack `docker-compose.yml`.

## Rules that are easy to get wrong
- HTTP from backend code: `requests` (httpx is test-only in requirements.txt).
- Platform settings: add to `platform_settings.DEFAULTS` + `BOOLS`/`LIMITS`/validation in `save_settings`; secret
  keys go in `KEY_ENV` (encrypted in DB, env fallback; read one with `platform_settings.key(conn, name)`).
  Admin UI for them: `components/admin/AdminKeysAndSettings.tsx` (`KEY_ROWS`, `KEY_GROUP`, sections).
- Job sources (2026-12-26, JOB-COVERAGE-AUDIT.md): Careerjet = API v4 (`careerjet_affid` holds the key, Basic login);
  its links change in every answer, so the job id is title+company+place; `pagesize` works, the documented
  `page_size` doesn't. A source that doesn't use `sources._get` must count its paid calls itself (`_CALLS.n`), or its
  limit never applies (DataForSEO did this). Excerpt-only sources go in `trust`/`market` `SNIPPET_SOURCES`.
  Checked company list (`agent/known_boards.json`, `catalog.add_known`): never added by itself; Admin -> Jobs ->
  Catalog adds `KNOWN_STEP` (50) per click because the server has 1 GB RAM. These boards store only
  `prefilter.maybe_open_to_india` jobs. Remote = judged per job, not per company: `open_to_india` (the place says
  India/Asia/worldwide), `maybe_open_to_india` (also a bare "Remote" with no country limit in its text).
  Zoho Recruit (`sources.fetch_zoho`, ident = `acme.zohorecruit.in/jobs/Careers`): jobs are JSON in the page's hidden
  inputs; never run a regex over those 2 MB pages (it hung for minutes). Admin adds these, users can't. Agencies use
  Zoho too, so it is never "verified" (`trust.SHARED_BOARDS`).
- User row: `db.user_by_id` selects explicit columns and `db.update_user` whitelists fields: add new columns to both.
- Client IP: `geo.client_ip(request)` (api.py `_client` wraps it; tests monkeypatch `api._is_local`).
- Loading (decided 2026-12-14): never hold a whole page behind one `Promise.all`; each card loads and shows its
  own skeleton/"…", a reload keeps old content on screen. AccessGate draws from the user kept in sessionStorage
  (`rememberMe`/`rememberedMe` in api.ts, cleared on logout/account switch) while `/me` refreshes; use `useUser()`,
  not another `api.me()`. `request()` shares identical GETs already in flight.
  `/api/stats` from components: `lib/statsCache.ts` (`statsFresh()` reuses < 60 s, `statsNow()` forces).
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
  After a search the user runs on the dashboard, `DailyPrompt` asks once in a popup (`swalChoose`, never a card on the page, user 2026-12-27; localStorage `aa_daily_prompt`) "want this
  every day, ready by …?". Admin "Run now" (`run_pass`) still runs everyone at once.
- First search (user, 2026-12-27): "Finish & find my jobs" in onboarding starts it by itself (`POST /api/run {first: true}`;
  not verified yet = `FIRST_SEARCH_KEY`, the dashboard starts it after the check). After the search `runs._score_best`
  AI-scores the 10 best (`FIRST_SCORES`, normal sparks, once per account); every other search stays free of AI. The live
  numbers are `RunState.live` (phase, searched/searches, found, fit, scored/to_score, `waiting` = names of found jobs, `ranked`), never read from the log
  lines. The dashboard shows any search already running. Its list = `dashboard.summary` `ranked`: good scores, not
  scored yet, weak scores.
  Look (user picked "B1"): `RunPanel` = 4 steps + bar; the first search has the whole dashboard page to itself, its list
  filling up best first, then `SearchReady` (once, until "Go to dashboard"; one job per row, never cards, user 2026-12-27). Other searches show only the steps, above
  the cards. The page is called "Dashboard" in the menu (not "Today", user 2026-12-27). Users see "% done" and
  jobs found so far, never the number of searches ("150 of 151" said nothing to them); part of the bar follows time
  (`live.elapsed`). DataForSEO only waits for its answer, so it has its own threads (`jobpool.WAITING_SOURCES`).
- Server clock = India time: `agent/__init__.py` sets `TZ=Asia/Kolkata` (`APP_TZ` overrides), so naive
  `datetime.now()` strings, `db.today()` / `db.month_start()` and the browser's display all agree (decided
  2026-12-14; rows written before that are UTC). Code that needs UTC uses `timezone.utc` explicitly (cms_blog).
- Deleting an account: `db.delete_user` (never a bare `DELETE FROM users`): payments and usage stay with
  `user_id` NULL so past revenue/AI cost don't change. Refunds store `refunded_paise` + `refunded_at`; Revenue
  counts sales by `paid_at`, refunds by `refunded_at`. "Paying" = a payment with status paid/partially_refunded
  (`admin_api._PAID`), the same everywhere. Admin counts leave out `role = 'admin'`; "active" = `last_seen_at`.
- Website pages (simplify plan, decided 2026-12-14): one job, one place. Jobs = finding/choosing (new, saved,
  skipped); applied/interview/offer/rejected live only in the Tracker (`TRACKED` in jobs/page.tsx; old
  `/jobs?status=applied` links go to /tracker). No skills/resume-health/
  weekly-goal cards on the dashboard.
  Dashboard (user picked the design 2026-12-27, `components/DashboardParts.tsx`): two layouts by `applications.applied`.
  Nobody applied yet = 4 first steps + dark best-match card ("Why it fits") + "More jobs, best first" + daily search line.
  After the first application = 4 numbers (to review, applied, replies, interviews), `TodayList` (interview, follow-up,
  `continue_items`, stale portal profile), best jobs (tabs only when there is a daily or saved list), and on the right a
  small applications summary, "Applied each week" and `DailySearchInfo`. The summary is only a glance; the Tracker
  stays the place to work on applications. No right rail, sparks card, streak or recent activity here. There is no
  interview date in the data (`interview_at` = when it was marked), so never show one.
  Data = `GET /api/dashboard` (`agent/dashboard.py`: exact counts in SQL, `applications` [stages + 4 weeks], `ranked`,
  `daily_jobs` = `daily_for_triage` [new/saved, no scams, `today` flag], `daily_status`, `continue_items`,
  `expiring_sparks`). One nudge strip (`Verify` > expiring Sparks > `Email` > `Resume` > `Profile%` > `Tips`); all lists open `JobDrawer`
  with `S`/`X`/`→`. `DailySearchCard` toggles/hour live ONLY in `/settings#daily`; `DailyGift` waits until verified,
  after setup & 4.5s calm; `FeedbackPrompt` fires only on milestone events (`FEEDBACK_EVENT`).
  Resume file (upload/paste/preview, `ResumeFileCard`) and Get found (`GetFound`, tab `/score?tab=found`) are on
  the Resume page only; Job sources (`/portals`: `SourcesCard` + search links + alert import) holds all sources.
  `/share` and `/guide` are redirects only.
  No "Add a job" button (user, 2026-12-27: almost nobody used it; the extension saves a job on its own page). Only the
  Tracker has "+ Add application" (`AddJob`, `applied: true` = straight to Applied).
- Long lists have page numbers (`components/Pager.tsx`: Jobs 25 a page with `?page=`, Admin Users 50), never infinite scroll (user, 2026-12-27).
- User app navigation = the top bar (user, 2026-12-27: a left sidebar was tried and removed the same day; do not bring it back unasked).
- Bell (decided 2026-12-14, `notify.py`, table `notifications` + `notify_prefs`): only what is about this user, new
  and actionable, each with a link. One row per key (`push` replaces + marks unread; `once=True` keeps it),
  `resolve` removes it when done, pruned after 30 days. Hooks: scheduler (daily_ready, daily_skip for fixable
  skips, admin failed count + job sources failing hourly), errors.record (new error / 10th/100th/1000th time, gone when
  marked fixed), AI budget used up (once a day, providers.no_key_message), billing (paid/refund, user + admins), coins.spend (low sparks once), feedback +
  report-problem (admins), follow-ups synced on read, AI task finished on another page (`lib/tasks.ts` ->
  `/api/notifications/task-done`). Admin kinds start with `admin_` (`?admin=1`). UI: `components/NotificationBell.tsx`
  (website only; per-kind mute in its settings). Extension gets no bell/notifications (user, 2026-12-14): its Daily jobs badge is enough. No announcements or emails-in-bell.
- Resume PDF typography (user, 2026-12-20, `agent/pdf.py`): 3 fonts only, `FONT_SETS` newsreader (Newsreader +
  DM Sans, Classic's default) | jakarta (Plus Jakarta Sans, Modern) | geist (Compact); static Regular + SemiBold
  cut from Google Fonts variable files (OFL); Noto only as fallback for ₹/Devanagari. Old keys (poppins, inter,
  lato, serif) fall back to the layout's font. Every part has one size + line height (`TYPE`) and fixed space
  (`SPACE`); Compact = `COMPACT` offsets. `one_page` (default true; `/api/resume/pdf` body, headers
  `X-Resume-Pages`/`X-Resume-Fit`): a 2-page resume is tightened by `FIT_STEPS` (space, then lines, then text,
  body never under `MIN_BODY`); 3+ pages or no fit = normal size + the extension warns. The extension preview copies
  these numbers (`PDF_TYPE`... + `pdfTypeVars` in panel.js; `test_extension_preview_uses_the_pdf_type_system`) and
  asks "Fit on 1 page / Keep N pages" in Choose a look only when the resume is longer than a page.
  The website preview (`ResumeDocument`, `.rd*` in globals.css) uses the same numbers from `lib/resumeType.ts`
  (pt units; `test_website_preview_uses_the_pdf_type_system`) and fonts (`lib/resumeFonts.ts`, `src/fonts/resume/`);
  `ScaledA4Preview` fits a 2-page resume on 1 page like the PDF (the website always downloads with one_page).
- "My design" (template `original`, user 2026-12-20): a tailored resume in the look of the user's own uploaded file
  (`apply.original_file` / `original_resume_pdf`). Word (.docx upload, `agent/docx_fill.py`): the tailored words are
  written into their file (headline, summary, job/project bullets matched by title/company, "Group: items" skills;
  everything else untouched), printed by LibreOffice (`to_pdf`, `SOFFICE_PATH` or PATH; missing = 503), also
  `/api/resume/docx`. PDF upload (`agent/pdf_style.py`): fonts/sizes/line height/margins/header/heading style read
  with pypdf, fonts matched to `agent/fonts/match` (OFL stand-ins: Carlito=Calibri, Caladea=Cambria, Arimo=Arial,
  Tinos=Times...), drawn by pdf.py with `style=`. Backend Dockerfile installs `libreoffice-writer-nogui` + Carlito/
  Caladea/Liberation fonts. `/api/resume` gives `file_kind`; header `X-Resume-Kept` = parts left as in the file.
  Extension: "My design" button above Layout in Choose a look (`pdfLookPicker`, fonts hidden), "Download as Word".
  Website: `lib/myDesign.ts` (`useResumeFileKind`); Tailor "Pick a look" menu and Resume Builder "Template style"
  card (download only: the builder's own template still draws the preview and is saved). Shared key `applyalter:pdf-template`.
- Tailored match % (2026-12-21): `writer.rescore_tailored` scores `tailored_resume_text` (the WHOLE tailored resume:
  location, other sections, education details) with the job's first score as the reference (it drifted lower
  otherwise). `tailor_audit.tailored_score_stale` = the resume changed after its score (PUT edits, free reuse, a
  failed re-score); `/api/jobs/{id}` gives `tailored_match.stale` and "Check the new score" calls
  `POST /api/jobs/{id}/resume/rescore` (charged as `score`). Score words everywhere = scorer bands 85/65/40
  (extension `scoreBand`/`fitLabel`).
- Extension job results (2026-12-21): an AI result is merged only into the job it ran for (`patchJob`/`isOpenJob`;
  after tailor/refine/reuse `refreshOpenJob`, never `loadJob`, which resets Apply/notes). "Work in progress" for the
  switch popups = `hasActiveExtensionWork`/`wouldLoseWork`: typed answers (`typedTailorAnswers`), this job's unsent
  fill (`openFillSession`), never just loaded Stronger questions. Off "This tab", page changes only set
  `state.pageStale`; `setView("tab")` re-checks. `clearJobWork()` on log out / account switch.
- Product activity (2026-12-24, `agent/activity.py`, tables `user_events` + `user_sessions`): first-party, signed-in
  only, web + extension. Actions = every POST/PUT/PATCH/DELETE seen by the `remember_request` middleware
  (`note_action`, route path with ids as {id}, status kept so 402/403 show where people get stuck; noise in
  `_SKIP_ACTIONS`). Screens + active time = `POST /api/events` (reads the cookie itself, works before the phone
  gate) from website `lib/activity.ts` (`ActivityTracker` in (app) layout + AccessGate gate steps) and extension
  `noteScreen`/`activitySend` in panel.js. Visit = new after 30 min idle; active time only while visible and used in
  the last minute. Queued in memory, saved in batches by one thread (`flush`; tests call it), kept 180 days. Never
  resume text, answers, query strings or IPs. Admin: Users -> "How people use ApplyAlter" (`ActivityCard`: visits,
  minutes, funnel from what people have, screens, actions) + Activity section in the user drawer (timeline).
  Also: `activity.note()` from server code (login from the new cookie `note_login`; `search_done`/`search_failed`
  in `runs.execute`; `error` from `errors.record`; the tailor stream's real ending, since `/stream` answers 200
  first), and client moments `trackMoment` (website) / `noteMoment` (extension): spark price "cancel", "Not enough
  sparks" answer, Razorpay closed/failed. `_is_stop` decides what is a wall (red in the timeline, "Where people hit a
  wall" list). API calls with no open visit (old extension) make an `api-` visit that a later heartbeat adopts.
  In the data export (`activity_visits`, `activity_events`). A new user-facing API path gets a words label in
  `activity.ACTION_LABELS`, a new moment one in `MOMENT_LABELS`. Privacy page lists it.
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
- Search-intent guides (2026-12-20, `components/GuideArticle.tsx`: Article + FAQPage JSON-LD): `/naukri-auto-apply`,
  `/linkedin-easy-apply-autofill`, `/best-ai-job-search-tools-india` (fair roundup; we say we make ApplyAlter). Rules:
  LinkedIn quotes only from its User Agreement 8.2 + Help a1341387 (checked 2026-12-20); NO Naukri rule or daily cap
  (we couldn't read Naukri's terms); roundup facts = the matching `lib/compare.ts` entry (myjobb, simplify, jobright
  added 2026-12-20), keep both in step. Product claims = what panel.js does today (never presses Submit).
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
- 2-step login = admin accounts only (user, 2026-12-24): `account.uses_mfa` (role admin + set up) decides login,
  Google sign-in and password reset (a reset link answers `mfa_required` instead of a session); setup/enable/recovery
  routes answer 403 to others; `db._migrate` clears a regular user's old setup. Wrong codes: 20 per 15 min and 10 a
  day (`MFA_DAY_LIMITER`, then a warning email `send_mfa_lockout_notice`). Extension has no 2-step settings.
- Audit fixes (2026-12-24, PRODUCT-AUDIT-2026-12.md): browser errors never auto-open GitHub issues
  (`autofix._SKIP_SOURCES`); free tools check the rate limit before reading an upload; .docx zip bombs refused
  (`docx_fill._check_zip`); LibreOffice prints an offline copy (`_offline_copy`: no external links but hyperlinks,
  no INCLUDE/LINK fields) with no secrets in its env, waits max 20 s (`OfficeBusy` = 503) and caches by file hash;
  `/api/events` drops logged-out cookies; no IP kept (phone_otps, error details); the tailor stream closes the login
  check's connection before streaming. Client IP: `TRUSTED_IP_HEADER` (+ optional `TRUSTED_IP_SECRET`), check with
  `/api/admin/ip-check` (DEPLOY.md "Client IP"). `/api/jobs?tracked=1` (Tracker, no 300 cap), `tailored=1`, `limit`.
  Money (`coins.py`): `pg_advisory_xact_lock(7301, uid)` (`_db_lock`) + `remaining >= ?` drains + CHECK, so sparks
  are safe with several processes; form answers charged before the AI (`give_back` for unused); no expiry reminders
  for daily sparks and none to unsubscribed people; deleted email/phone kept only as keyed hashes
  (`deleted_identities`) so re-signing up gives no second welcome/referral sparks. Scheduler re-claims daily runs
  lost in a restart (`_reclaim_lost`), prunes the bell once a day (reading it never deletes).
  Perf pass (2026-12-24, tests `test_audit_perf.py`): `GET /api/jobs/counts` (status counts; extension tab counts
  use it, not the 300-row list); `/api/stats` = one GROUP BY; `/api/jobs/find` + `/api/jobs/counts` are `soft_user`;
  `trust.pool_context` filters titles in SQL; Word print cache keyed by the deterministic `_offline_copy`;
  `pdf_style.read` cached by hash; seed-from-preview reads descriptions only for the picked jobs and runs max 3 a
  day (`SEED_LIMITER`); resume upload 30/h, typed save 200/h per account (`RESUME_*_LIMITER`, before reading the file).
- CI (`.github/workflows/ci.yml`: pytest on Postgres 16, tsc, lint, autofill test); the Oracle deploy runs only after
  CI passed on main, diffs against the last deployed commit, dumps the DB first, health-checks and rolls back to the
  previous sha-tagged image. `deploy/backup.sh` can copy off the server (`RCLONE_REMOTE`) and alert.
- Comments/docstrings explain the *why* in plain words; match the existing style. User-facing text is plain English.

## Account gates (soft web entry since 2026-12-24; strict `current_user` on AI/Sparks/emails)
- `deps.soft_user` allows unverified users on free browse/read/setup routes (`/api/stats`, `/api/dashboard`,
  `/api/jobs` read/status, `/api/jobs/seed-from-preview`, `/api/config`, `/api/resume` upload/save, `/api/daily`
  read, `/api/followups`, `/api/funnel`, `/api/profile/freshness`, `/api/notifications`, `/api/announcement`,
  `/api/feedback/prompt`, `/api/jobs/find`, `/api/jobs/counts`, and the Resume/Job sources page reads:
  `/api/resume/builder`, `/api/resume/check`, `/api/resume/market-score`, `/api/alerts`, `/api/sources/status`;
  a GET that answers 403 opens the verify popup on page load, so keep free reads soft) so they see real jobs before OTP (0 welcome Sparks until verified). `deps.current_user`
  stays strictly gated (403 + `X-Next-Step`) on welcome/daily Sparks, live runs, daily emails, and every AI call.
- Sessions: `security.SESSION_DAYS = 30` with sliding cookie renewal inside `deps._resolve_user` when `< 15 days` left.
  A renewal keeps the login's `jti` (`security.session_id`), and logout revokes by it too (`db._session_hashes`), so
  one "Log out" ends the renewed and the older copy. Secure flag: `mailer.is_public_deployment()` in both places.
- `/signup`: `GET /api/public/jobs-preview` (no login, no URLs leaked, offline `geo.py` nearest-city -> nearby km ->
  remote -> India order; widened = the all-India count); `SignupBody.name` optional; selected `{role, city}` saved in
  `localStorage` and seeded once via `POST /api/jobs/seed-from-preview`. Only a chip the visitor clicked
  (`chose_role`/`chose_city`) is saved as their search, with `meta.from_preview` (never `search_reviewed`, so a
  resume upload still fills role/skills); seeded jobs carry the user's own skill matches, not the post's skills.
- Setup can't be skipped (user, 2026-12-26: half-empty profiles send bad applications): no "Open dashboard anyway";
  `/me.setup` without `resume`, `target_role` or `details` (first name, mobile, city, years of experience; `api._setup`,
  same list as `missing` in `OnboardingFlow`) sends every non-admin from any app page but `/account` to `/onboarding`.
- Frontend: `AccessGate` opens the dashboard (once set up) and mounts `VerifyModal` (just-in-time modal triggered on
  AI/Sparks clicks or `403 X-Next-Step`, auto-resuming queued actions after OTP). Extension keeps `renderVerifyPhone`
  / `GATE_STEPS` unchanged.
- `verify_phone`: SMS OTP via MSG91 (`sms_otp.py`). Active only when `require_phone_verification` is on AND MSG91
  key + template id are set (or SMS dev mode: `SMS_OTP_DEV=1` or Admin -> Site `sms_otp_dev`, off the public site
  only (`dev_allowed`); codes in the server log + Admin -> Site panel). Otherwise the older `verify_email` gate
  applies. Admins never gated. +91 numbers only; one number per account. Test numbers (Admin -> Site
  `sms_test_numbers` + `sms_test_code`, max 10, code not weak; decided 2026-12-20): no SMS, fixed code, any site,
  no per-number limit, and verifying moves the number off the other test account (which stays verified). Test
  numbers alone never turn the check on (`configured` needs MSG91 or dev mode).
- Users with `phone_legacy=1` (email-verified before phone checks) may skip until the rollout deadline
  (`app_settings.phone_rollout`, set by Admin -> Site "Start" button, `phone_grace_days`). `/api/auth/me` gives
  `phone_prompt`; AccessGate opens VerifyModal for them once per browser session (`aa_phone_skip`, `legacyDeadline`).
- Email is no longer the gate in phone mode: it's required for the daily search (`daily_needs_email`) and 100%
  profile (`account.completion`). Platform AI is withheld when `providers.needs_verification(ctx)`.
- When the email code can't arrive (user, 2026-12-27; tests `test_email_reach.py`): `agent/email_check.py` asks DNS (dnspython,
  max 2.5 s; only a definite "no" refuses, and only when email is set up) and "Did you mean gmail.com?" (`email_sure`:
  False = the form can ask, True = they insist, missing = old extension, never asked). Wrong address = corrected in the
  SAME account (`/api/auth/email-otp/change`, unconfirmed accounts only; kills old codes + reset links). The code screen
  asks `/api/auth/email-otp/status` (`useCodeState`/`CodeHelp`/`ChangeEmail` in `EmailCodeHelp.tsx`: sign-up card and
  VerifyModal). Opening VerifyModal sends a code by itself (`keep: true` = not when the last one still works or bounced), and it
  says "sent" only once it was. Resend's webhook `/api/email/resend-webhook` (key `resend_webhook_secret`, Settings -> Email) fills
  `email_queue.delivery`; a failed account email rings the admin bell (`mailer.tell_admins`, kind `admin_email`, gone at
  the next one that works), never an email about it.
- Welcome email (`account.send_welcome`, general channel/Brevo): sent once, when the address is first proven
  (confirm link, reset link, password code, Google sign-in). Not when an admin marks it verified.
- Auto emails (user, 2026-12-23, `agent/auto_emails.py`, Comms -> Auto emails): the admin makes the emails (who =
  `CONDITIONS`, days after sign-up, text, button, answers to click), no code change per email. A new kind of
  condition = one line in `CONDITIONS` + its fact in `facts()`. Fixed in code: only people who said yes
  (`email_consents`, newest row counts; asked by the dashboard's EMAILS strip, from the day after sign-up:
  `/me.tips_ask`), one per rule per person, 2 a week, 9-20 h, unsubscribe `k=tips`. Starters are seeded switched off.
  The page shows 4 campaign KPIs, Brevo status, a Stage coverage bar linking to `/admin/users?stage=<key>`, and a
  rules table; the permission question wording (`EmailConsentCard`) lives in **Settings -> Email**. Answers land on
  `/email-reply` (saved only on Send).
- Direct email & reusable Templates CRUD (2026-12-24, `agent/admin/users.py`, `AdminUsers.tsx`,
  `AdminEmailTemplates.tsx`): `GET /api/admin/users` reuses `auto_emails.facts`, `STAGES`, and `reachable` to
  annotate each user with `stage`, `stage_label`, and `emails_ok`, return `stage_counts`, and support `?stage=`
  filtering (`_stages`: worked out once a minute or on a new sign-up, not per page). Reusable direct templates live in `app_settings.direct_email_templates` (zero DB migration; 4 starter
  templates seeded once; changes take `pg_advisory_xact_lock(7302, 1)` via `_templates_for_change` so two saves
  don't lose one) with full CRUD (`GET/POST/PUT/DELETE /api/admin/email-templates`) + branded HTML preview
  (`POST /api/admin/email-templates/preview` with real DB data for `user_id`) under **Comms → Templates**.
  `POST /api/admin/users/send-email` accepts optional `template_id`, resolves dynamic merge tags per user
  (`{name}`, `{full_name}`, `{email}`, `{sparks}`, `{role}`, `{city}`, `{jobs}`, `{applied}`), sends via
  `mailer.send_general_email` (`kind="admin_direct"`, `k=tips` unsubscribe when `respect_consent=True`; the
  no-consent "account notice" mode is max `NOTICE_MAX` = 5 people, needs a confirmed email and skips anyone who
  said no; unsubscribing always records consent "no"; 200 people max per send), and logs
  `direct_email_sent` in `admin_audit`. `UsersTable`'s **Send email** modal lets the admin pick a template (auto-fill +
  **Save as template**), preview the exact branded HTML iframe live for the first eligible user, and send.
- Email look (user, 2026-12-23): every email uses the one shell in `email_templates._shell` (real logo, dark hero with
  the headline, `brand_palette` colours copied in `COLORS`: keep in step with palettes.css). New email = a `template`
  of blocks; welcome has its own hero (`_welcome`). Block `otp` = one-time code, `code` = log/traceback.
- Frontend: `components/AccessGate.tsx` (PhoneStep/VerifyStep), `components/PhoneVerify.tsx`
  (form, Account card, ProfileCompletion). Extension: `renderVerifyPhone` (OTP typed in the panel) / `GATE_STEPS`.

## Extension vs website (decided 2026-12-14)
- They are separate products: plan each one's navigation and features on its own; don't make one mirror the
  other (user, 2026-12-14). Shared backend APIs are fine.
- Extension = quick work beside a job post; website = setup and big tools (daily search, resume builder, tracker,
  interview prep, billing history). Me tab's "More on ApplyAlter" group links there.
- **Extension-only mode (`lib/siteMode.ts`) is OFF since 2026-12-19** (user: back to the full web app, as before):
  `EXTENSION_ONLY` is true only when `NEXT_PUBLIC_EXTENSION_ONLY=true`; the panel's own `EXTENSION_ONLY` constant is
  `false`. When on, it hides `/dashboard`, `/jobs`, `/tracker`, `/score`, `/portals`, `/share`, `/guide`, `/settings`,
  `/print` from regular users (`middleware.ts`, `AccessGate.tsx`) and strips web-app links (`Nav.tsx`,
  `CommandPalette.tsx`, `extension/panel.js`).
- Two landing pages (user, 2026-12-19): `app/page.tsx` = web-app landing (restored from 81caa96, Start free);
  `app/chrome-extension/page.tsx` = extension landing (hero, `ExtensionPreview`/`DEMO_VIDEO`, features, steps,
  `SparksCalculator`, pricing, FAQ, Add to Chrome). `extension.<domain>/` is rewritten to `/chrome-extension` by
  `middleware.ts`; any other path there 308s to the main domain (one login cookie, one indexed copy). After login
  everyone lands in the web app.
- Slogan everywhere (user, 2026-12-22): "Don't get applied, get shortlisted." with "applied" struck through (home H1,
  website login, extension login card + intro, cms_seo home title). No other taglines.
- Public header (user, 2026-12-26, from their reference): logo | Tools ▾, Features, Pricing, Resources ▾ in the true
  centre | Log in + Add to Chrome. Home = the logo; legal pages only in the footer. Items come from Admin -> Website ->
  Nav (`cms_nav_items`, moved once by `cms_seo._seed_2026_12_header`); the built-in lists in `PublicHeader.tsx` must match
  `TOOL_NAV`/`RESOURCE_NAV`. A saved menu that still has "/" in `main` is the old list, so the built-in one shows.
- Landing copy (user, 2026-12-20, LANDING-COPY-DRAFT.md): title/meta/H1 lead with the search phrase in our
  wording ("AI-powered job assistant": never plain "AI", never "job search assistant"; AI helps, the user decides and presses Submit), the slogan stays the big
  H1 line. Every card/FAQ line must be something the product does today (interview prep is off: don't promise it).
  Defaults in `cms_seo` (HOME_*/EXT_*, moved once by `_seed_2026_12_landing_copy`), descriptions <= 155 chars.
- Panel menu (decided 2026-12-14): signed in and panel >= 340px wide (`RAIL_MIN_WIDTH`), the `.tabbar` is a slim
  64px icon strip on the left (`body.rail-slim`, `applyRail()`); "Hide" (`#rail-pin`, saved as
  `applyalterRailHidden` in chrome.storage.local) folds it back to the ☰ slide-out menu, whose "Keep open" brings it
  back. Narrow panels always use ☰. Keep "This tab" (current page) first. "Daily jobs" view (`renderDaily`, from
  `/api/daily` + `/api/daily/jobs`): today's list first, then setup (hour, on/off, email); the badge counts new jobs
  until the view is opened (`applyalterDailySeen`).
- Intro before the first sign-in (user, 2026-12-22, `openIntro`, `.in-*` in ui.css): first time the panel opens logged
  out after install, a full-panel screen (deep brand colour, the slogan, 3 swipe cards) then
  "Get started" = sign up, "Log in" = login. Once per install (`applyalterIntroSeen`); any sign-in marks it seen.
- First sign-in (user, 2026-12-22): no welcome screen; `maybeOpenOnboarding` marks it seen and starts the 5-tab tour
  (`startTabTour`, `TOUR_STEPS`; "End tour" skips, Guide -> "Replay tour"). The setup checklist / rate card wait
  until the tour ends (`mount`), and the daily gift after it. Tour text = what the code does (daily search reads job
  boards + company career pages, not LinkedIn/Naukri; follow-ups are shown, the user sends them).
- The box on the page (user, 2026-12-27: "remove the side panel, put all of ApplyAlter on the page"; no `sidePanel`
  permission any more): `box.js` = closed shadow root + iframe of `panel.html` (400px, top right; – folds it to a small
  button, × closes). Opened by the icon, Alt+A or the small "Open ApplyAlter" button (`JOB_PAGE` addresses only, never
  LinkedIn or our own site; × there = `applyalterPillOff`). It reads nothing but "is there a form", for its words.
  ONE panel per tab, and a page load destroys it: background.js keeps the open tabs (`applyalterOpenTabs`) and draws the
  box again on the next page and in a tab opened from it. So nothing may live only in the panel's memory across a
  page change: job per tab = `applyalterTabJobs`, form fill = `keepFill`/`restorePage`, a form submitted as its page left =
  `applyalterSentForms` (`takeSentForm`), all in `chrome.storage.session`. "The active tab" = `ownTab()`, never
  `tabs.query({active})`. Copy with `writeClipboard` (a page can forbid the clipboard to frames). The login cookie works
  in the frame (tested in Edge, also with third-party cookies blocked).
  Inside one page (single-page sites) `onPageChange`/`trackNavigation` as before: the page moving by itself ASKS first
  (`askSwitch`), what the user did re-reads unless work is open; a form's next page asks "Fill this page too?"
  (`askFormStep`). `detect` opens the opener tab's job on the Apply tab (`jobFromOpener`).
- Panel layout (2026-12-22): only `.panel-body` scrolls (fixed between the header and the tab bar; `html, body`
  overflow clip). Reset scroll with `scrollMainTop()`, never `window.scrollTo`. Sticky bars inside: `bottom: 0`,
  never a tab-bar offset. On a job site with no job open: `portalHome()` only ("Open any job on <site>" + 3 steps).
  Live run screens (fit check / tailoring) hide everything under them (`hideBelow`); short of sparks (402) =
  popup only, never the fail screen (`lastActStatus`). People tab ✉ always opens the email sheet (To/Subject/
  Message editable, AI "Write it for me", copy, send); with a Hunter key it looks the address up first.
- Search pages: OFF for now (`SEARCH_BADGES = false` in panel.js, user 2026-12-22: LinkedIn's /jobs/ home was taken
  for a search and showed "0 jobs" before loading; plan = find the job list from the page, not the URL). When on
  (`annotateSearchCardsInTab`): untracked cards get "New" / "Seen" (opened once; job keys kept in
  `applyalterSeenCards`, last 3000). Nothing is hidden for being seen; portal links stay newest-first where the
  site allows it (LinkedIn, Indeed, Reddit, X), elsewhere the chip says to sort by date there.
- Login / signup / 2FA happen in the panel (`authForm`, `authPost`, `authAct` in panel.js; never `act()` while
  logged out: it re-checks the account and redraws). Same session cookie as the website. "Forgot password" is a
  panel screen (`authForm("forgot")`: email -> `/api/auth/forgot` -> "Check your email" + resend); the email's link
  opens the website's /reset-password, then the user logs in here. Google (`signInInTab`, user 2026-12-22; GitHub/LinkedIn login removed 2026-12-24): a new tab next to the current one with
  `next=/extension/signed-in`; when it lands there (after 2FA too) the panel closes it, re-activates the tab the
  user came from and runs `start()`. Only the extension passes that next. Chrome's saved passwords don't fill in an
  extension page, so the login form fills the last email that logged in (`applyalterLastEmail`, never the password;
  removed on account delete). Extension signups send first-touch source `chrome_extension`.
- Sparks: `openSparks()` sheet lists `/api/billing` packs + "Your own amount"; "Buy" (`payInWindow`) opens the
  website's `/extension/pay?item=<code>[&sparks=N]` in a new tab next to the current one (decided 2026-12-19), which
  runs the same Razorpay Checkout as the website (`useCheckout`; MV3 extension pages can't load Razorpay's remote
  script, and the site sends `frame-ancestors 'none'` + Lax cookies, so no iframe). When the balance goes up, or the
  page sets `#back` (paid / "Go back"), the panel closes the pay tab and re-activates the tab the user came from;
  closing it by hand also returns. No payment links / UPI QR (user wants the website's payment flow only).
- Account in the panel (2026-12-19, user: no need to open the website): Me tab `accountSections()` = profile (name,
  email confirm), mobile (`renderVerifyPhone`), password (current or emailed code),
  sparks history + payments (`/api/billing`), feedback, data export/delete. No account avatar and no sparks chip in
  the header (both in Me); an open job's stage + ⋯ menu sit there instead (`headerJobTools`, every job page), and
  Overview has no stage card. Job tabs = Overview | Resume | (Apply) | People | (Prep): no Fit tab, the full report
  (`matchTab({ inline: true })`) opens under Overview's fit card (`state.fitOpen`); `state.tab = "fit"` still works
  and redirects there. Every job page, Overview included, mounts `jobSubNav()`. Reach tab = one card per person
  (LinkedIn, find email, note); the note/email is written in a sheet (`openMessageSheet`), never inline; we never
  send LinkedIn invites ourselves (copy note + open profile). The outreach tab is labelled "People", its step "Message the hiring team" (user: "Reach out" was wrong).
- What users read when we break (user, 2026-12-19): only the calm "Our server is under heavy load right now. Please
  try again in a minute." (`api.CALM_ERROR`, `MSG.broken`/`MSG.busy`), never the real cause. The admin gets all of
  it (admins, not in user mode, get the real error + traceback in the popup via `admin_detail`, "Copy details", and
  never "Report this problem": `Toast.tsx` `viewerIsAdmin`, user 2026-12-21): unexpected exceptions and every 5xx except 503 (503 = deliberate "not set up here, do X instead", passed
  through) go to `errors.record` (Admin -> Errors, email, bell) and to the plain file `<data dir>/logs/errors.log`
  (rotated 5 x 5 MB; `tail -f` it on the server). Browser crashes: website `GlobalErrorCatcher` (root layout) and the
  extension's `reportCrash` (window error/unhandledrejection) post to `/api/client-error` and show the popup.
- Auto-fix (user, 2026-12-21, built but not deployed or run for real): `agent/autofix.py` (from `errors.record`):
  a NEW error (count 1, not `report`) opens a GitHub issue in `autofix_repo` labelled `auto-fix` + `agent:<first AI>`
  (token key `github_autofix_token`; settings `autofix_enabled`/`_repo`/`_agent`/`_daily_limit`; email + IP
  removed from the body; one issue per fingerprint via `app_errors.issue_at`/`issue_url`). Admin -> Ops ->
  "Auto-fix errors with AI" for settings; Errors list has "Send to auto-fix" (skips the daily limit) / issue link.
  `.github/workflows/autofix.yml` runs the first AI, then the others as fallback (Claude, Gemini, Codex; one
  without its Actions secret is skipped). The AIs only edit files, following `.github/autofix-prompt.md`; the
  workflow commits and opens the PR (or comments + `needs-human`). Never auto-merge. Keep all three AIs.
  Error list status (`autofix.with_status`, on every `/api/admin/errors` load, GitHub answers cached 60 s): badge
  sending/working/pr_open/needs_human/closed/came_back/unknown; a merged PR marks the error fixed by itself and its
  fingerprint is kept 3 days (`autofix_merged` setting): if it comes back meanwhile, no new issue, badge "came back".
- Messages (user, 2026-12-26, from their own reference pictures). WEBSITE: "saved", errors, waits = a coloured card top
  right (`Toast.tsx`, `.toast-card`: tint + coloured edge + solid round icon + title + text + X; green done, blue info,
  yellow = the user can fix it, red = our fault, with "Report this problem"; `busyToast` = "Logging you out…"). Every
  path (`toast(msg, "error")`, `swalError`, `ErrorBox`) ends there; only an admin's traceback is a popup. Questions
  (delete, log out) = `swalConfirm`. EXTENSION: errors and questions = SweetAlert (`showErrorModal(msg, title, ours,
  kind)`, `confirmModal`), "saved" = its small bottom `toast`. Never a red/amber box inside the page; only whole-view
  load failures with a "Try again" (`viewError`, emptyState) stay there.
  Titles say what went wrong (`lib/errorTitle.ts` = `ERROR_TITLES` in panel.js, by the message's words; never one
  fixed line for everything).
  SweetAlert look = the classic one: its own animated ring icon, centred title and text, brand buttons side by side, red
  button for delete/remove/clear/disable. No logo, no own icons, no coloured header (all rejected 2026-12-26). CSS:
  `.applyalter-swal-popup` in globals.css = `.applyalter-ext-popup` in ui.css, keep in step.
  Every action shows it's working (user, 2026-12-26). Website: `Button`, or `AsyncButton` for a plain-looking one (`swap`
  for icon-only); the handler must RETURN its promise (`() => save()`, never `() => void save()`). Extension: `act()`,
  or any `h("button", { onclick })` whose handler returns a promise (`showBusy`, `.is-busy`); Auto apply = its own `act`.
  Exception, a field breaking its own rule (empty, email without @, too short; user 2026-12-22): a red bubble
  under that field instead of Chrome's grey one (`noValidate` + website `lib/fieldTips.ts` `useFieldTips`,
  extension `withFieldTips`; same words in both, `.ft-tip` CSS in globals.css + ui.css). Login/signup/2FA use it.
  Exception, login and verification forms (login, signup, email/phone code, 2FA, forgot, reset; user 2026-12-26): what
  the server refuses (wrong password, wrong code) is the same red bubble under the box it's about (`.ft-tip`), never a
  toast or popup; about no box (offline, "wait 30 seconds") = a red line in the form; only our own fault pops up. Website `components/FormError.tsx` (`badField`), extension `showFormError`/`authBadField`: same
  rules in both.
- Owed sparks (user, 2026-12-19): when an AI action's real cost (`coins.settle_extra`) is more than the whole
  balance, it still finishes; the rest is written to `spark_debts` (ledger kind `owed`, delta 0, note says why) and
  comes out of the next daily sparks (`claim_daily` -> `_repay_from_daily`, ledger `owed_repaid`) until 0. Never
  out of bought sparks. The user is always told: bell `sparks_owed`, `/me.coins_owed` (extension popup after the
  action, Me -> Sparks history note), website Coins card + daily gift/toast text.
- Custom sparks (decided 2026-12-14): the user types a number of sparks (item `custom` + `sparks` in
  `/api/billing/order`); the server prices it (`coins.custom_quote`: rate of the biggest pack that number reaches,
  rounded up; points to a pack that gives as many for no more). Admin -> Sparks: `custom_enabled`, `custom_min_inr`
  (default ₹50), `custom_max_coins` (in `coins.EXTRA_DEFAULTS`). UI: `CustomBuy` in the Buy popup (never preset
  from a 402), `/account?buy=custom&sparks=N`, `/extension/pay?item=custom&sparks=N`, extension
  `customSparksRow`.
- No spark prices and no low-balance hints on action buttons (user, 2026-12-19, website + extension; `cost()` /
  `costPill()` return nothing, website `costLabel` is gone). The price is in the tooltip (extension `costTip`), the
  website's confirm dialog (`confirmCoinAction`; never pass `quick`), the extension's "N sparks used" toast
  (`refreshCoins`) and the "What things cost" list in its sparks sheet. Not enough sparks for a click: ONE question
  "Not enough sparks · Add sparks / Not now" (extension `needSparks` on a 402, website `confirmCoinAction`), then the
  normal buy options (extension `openSparks`, website `openBuyCoins`) with NOTHING preset: the user picks how many
  (user: nobody buys just the 1 they're short). Marketing/pricing pages still list prices.

- Invite a friend (2026-12-20, `agent/referral.py`): link `/?ref=CODE` (`users.referral_code`, made on first
  GET `/api/referral`). `ReferralCapture` (root layout) keeps the code in localStorage (first link wins, 30 days);
  AccessGate posts it once to `/api/auth/referral` (under /api/auth/ so it works before the phone check; only for
  accounts < 2 days old, never one's own). `maybe_reward` (every `_me`, after `ensure_signup`) pays both
  `referral_coins` once the friend is really verified (phone in phone mode, else email), at most
  `referral_max_month` for the inviter (friend still paid). Settings in `coins.REFERRAL_DEFAULTS` (Admin -> Sparks).
  UI: Account `InviteCard`, extension Me "Invite friends". Bell kind `referral`. Manual test: TEST-REFERRAL.md.

## Auto apply (2026-12-26, not deployed, never run on a real company form yet)
- Name for users: "Auto apply". Off for everyone but admins until Admin -> Settings -> AI "Auto apply"
  (`apply_ready_enabled`, default off); `/me.apply_ready` says who sees it, `/api/ar/*` answers 404 otherwise.
- Backend `agent/apply_ready/` (tables `ar_*`, schema in its `store.py`, run by `db.connect` after `_migrate`): `routes.py`
  setup / jobs / sessions, `routes_work.py` opened jobs, proof, follow-ups, report; `rank.py` groups jobs without AI.
  Jobs = the user's own new + saved jobs. Its AI work goes through the normal endpoints, so sparks work as always.
- Extension `frontend/extension/ready/` (ES modules after panel.js, using its globals): 6th tab. Goes from job to job by itself
  (user, 2026-12-27; setup `mode` auto, the default): one Start -> `startRound` gets 5 jobs ready ahead (`run.js` `pickRound`: own roles,
  good fit, never `low`; scored under the admin's `good` = skipped before its resume, the next job takes its place) -> opens
  the best ready one, follows its one plain "Apply" link (`pageState`), fills the form as soon as it opens (`look`, every
  1.5 s, only on the job's own tab), AI answers open questions -> the USER presses Submit -> 5 s -> next job. `s.live` =
  the user pressed Start/Continue; without it nothing opens by itself. `sameJob` checks the page is about this job before
  any filling (a resume for one company was offered on another's page). Mode manual = the old step by step screens.
  Only plain links are followed (`mayFollow`, not on LinkedIn/Naukri/Indeed...), never a button, Next or Submit; never read or fill LinkedIn pages here, never answer personal questions.
  A form this tab filled is recorded by it alone (`ApplyReady.owns`, checked by panel.js's submit listener).
- From the list to applying (user, 2026-12-27): when the first list is ready the website ASKS by itself (SweetAlert, `StartAutoApply` with
  `ask`), the button stays beside "Review one by one" (also in the dashboard header). Computers only, only with `/me.apply_ready`. "Start" ->
  `lib/extensionBridge.ts` -> `extension/bridge.js` (content script on our site only) -> background opens the box in that
  tab and leaves the note `applyalterStartAuto` (with the `tabId`) -> panel.js `autoApplyAsked` -> `ApplyReady.go()` starts the round.
  No answer from the bridge = no extension or an old one (before 3.13; the store version never answers on localhost): the popup says how to get the newest. `/api/ar/jobs` has the website list's order.
- Website `/auto-apply`: tabs Today (sent, follow-ups `#followups`, last 30 days) | Roles & skills. Applying is in the extension only.
- Across tabs (2026-12-27): the round lives in session storage (`saveRun`/`saveForms`, `resume` after each page load); opening the next job
  hands it to that tab's box (`handTo`, `goLive`); only the tab that holds the round goes on, the old one says so (`s.handed`).
- Follow-ups (`followups.tick`, every scheduler tick): max 2 per job, the first mail is always sent by the user, announced a day before.
- The old separate prototype (`apply-ready/`) was removed 2026-12-26; its plans stay in APPLY-READY-PLAN.md and APPLY-READY-DEV-PLAN.md.
- Tests: `backend/tests/auto_apply/`, `frontend/extension/test/ready.test.mjs`. Manual: TEST-AUTO-APPLY.md.

## Phones and the Terms record (2026-12-26, INDUSTRY-MOBILE-AUDIT-2026-12.md)
- A window over a page (`JobDrawer`, `AddJob`) uses `lib/useBackCloses.ts`: the phone's Back closes it; links inside call
  `leaving()` and navigate with `replace`. New windows of this kind do the same.
  `NavProgress` starts the skeleton after the click (setTimeout 0): during it, React loses the link and the browser reloads.
- Extensions don't install on phones: every "Add to Chrome" is `lg` and up only; below that `SendToComputer` (share sheet
  or copied link) or "Start free". Touch screens get 16px form text (globals.css), or iPhones zoom in on tap.
- Sign-up on phones: form first, the jobs preview under it (`jobsPreview` in AuthForm, drawn once per layout).
- Terms line look (user, 2026-12-26, from their reference): ONE line "I agree to the Terms of Service and Privacy Policy",
  brand-colour links with a thin underline, thin rounded box (`.agree-box` = extension `.au-agree input`); nothing under
  the Google button, its small grey line sits last on the page. The page is called "Terms of Service".
  The box is on sign-up AND log in (user, 2026-12-26), website + extension, required on both; log in keeps it ticked once
  the person ticked it in that browser. Only sign-up is written to `terms_consents`.
- Agreeing to the Terms is kept in `terms_consents` (`account.record_terms`): `signup` = ticked, `google` = the line at the
  button. Editing /terms or /privacy: change the page's "Last updated" AND `TERMS_VERSION`/`PRIVACY_VERSION` in account.py.
  `terms` missing in the sign-up call = an old extension: allowed, nothing recorded.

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
  Tests pick the DB from `APPLYALTER_TEST_DATABASE_URL` (not `DATABASE_URL`): never run two pytest runs at once on
  one DB (a second DB on the same server is fine).
- Speed (2026-12-24, ~11 min -> ~3.5 min): conftest sets `BCRYPT_ROUNDS=4` (+ `APPLYALTER_TESTING`, else the floor is
  10); the schema is built once and later tests only empty the tables with rows (`pg.empty_tables`, checked against
  `pg.schema_fingerprint`). A test that changes the schema must go through `old_database`/`start_empty` or call
  `db.reset_ready()` so the next one rebuilds.
  Known unrelated failures there: backup test (pg_restore newer than server), 
  2 resume-PDF tests.
- Frontend checks: copy `frontend/` to scratch, `npm ci --ignore-scripts`, `npx tsc --noEmit`, `npx eslint <files>`.
- `tests/conftest.py` pins env vars (MSG91_*, SMTP_*, PLATFORM_*...) so a dev `.env` can't leak in; add new
  secret env names there.
