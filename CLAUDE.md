# ApplyAlter: notes for Claude

Read this before exploring. README.md has the feature tour, the "Project layout" (every backend module) and the
table list; DEPLOY.md has hosting; ROADMAP.md has open items. Growth/SEO plans: GROWTH-PLAN.md,
SEO-AUDIT-REPORT.md, COMPETITOR-AUTOAPPLYMAX.md (competitor audit + plan to beat it, 2026-12-15),
PROFILE-CHECK-PLAN.md (profile check on LinkedIn/Naukri: what is marked and why, 2026-12-30; only "Update your profile" is built, not the marks),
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
  is tabbed too (admin: Profile & Security|Data & Account; user: inside Settings' left menu; hash anchors route,
  `?buy=` opens Sparks & Billing).
  A new admin tab goes in `lib/adminTabs.ts` AND in `ADMIN_GROUPS`.
- **Chrome extension source = `frontend/extension/`** (manifest version there, styles in panel.css + ui.css;
  build: `npm run build:extension` in frontend/ = root `scripts/build-extension.mjs`, not part of `npm run build`; form-fill test `node extension/test/autofill.test.cjs`, needs jsdom).
  The root `applyalter-extension/` + `.zip` are an OLD build: never edit or upload them.
  Store name (≤75) + summary (≤132) come from manifest `name`/`description`; dashboard cannot edit them. Current
  name "ApplyAlter AI-Powered Job Assistant: Resume Tailor, Cover Letter & Autofill" (2026-12-21; v4.0.1 now).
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
- Roles from skills (user, 2027-01-02, `agent/roles.py`, `POST /api/roles/suggest`, no AI): `AREAS` = one entry per kind of work (software to nursing) with
  its titles; skills + resume pick the area, `suggest` gives up to 8 titles. Work that isn't in the table = the person's own current title. New work = one
  `Area`. In setup the roles follow the skills until the user changes one (`rolesAreOurs`), Settings offers the rest (`RoleIdeas`). `title_must_include` follows
  the roles (`title_words`, `api._title_words_follow`); title checks are whole words (`prefilter._title_has`).
- Few requests to job sites (2027-01-02): first the jobs any user's search already stored (`jobpool.matching`, 10 days) and the catalog, on screen in the first
  second (`pipeline`), then sources. Every spelling of a role is one search (`roles.search_terms`), city names too (`sources._CITY`), so users share answers.
  Limits per run = `jobpool.PER_RUN`, never asked first, then oldest. Remotive, RemoteOK, Jobicy: one shared request, not one per role. A search that brought
  nothing new waits twice as long (`fetch_cache.quiet`).
- User row: `db.user_by_id` selects explicit columns and `db.update_user` whitelists fields: add new columns to both.
- Client IP: `geo.client_ip(request)` (api.py `_client` wraps it; tests monkeypatch `api._is_local`).
- Loading (decided 2026-12-14): never hold a whole page behind one `Promise.all`; each card loads and shows its
  own skeleton/"…", a reload keeps old content on screen. AccessGate draws from the user kept in sessionStorage
  (`rememberMe`/`rememberedMe` in api.ts, cleared on logout/account switch) while `/me` refreshes; use `useUser()`,
  not another `api.me()`. `request()` shares identical GETs already in flight.
  `/api/stats` from components: `lib/statsCache.ts` (`statsFresh()` reuses < 60 s, `statsNow()` forces).
- Public pages cost server time each time they are built (2027-01-01: Vercel paused the site, one rebuild a minute per page). Every
  server-side read of a public endpoint goes through `siteFetch` (`frontend/src/lib/siteFetch.ts`: a day, an hour without
  `SITE_REFRESH_SECRET`, 60 s when the backend didn't answer), page files say `revalidate = 86400`; never `no-store`, `force-dynamic`, a lower
  number or reading the request in a public page. After an admin's save `agent/site_refresh.py` (hook in `remember_request`, list `SAVES`: a new admin
  route whose data the public pages show goes there) calls the website's `/site-refresh`; also at start and when a scheduled post goes live. Public
  header/footer links are `prefetch={false}` (each prefetch runs the middleware).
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
  After a search the user runs on the dashboard, `DailyPrompt` asks once in a popup of its own (never a card on the page, user 2026-12-27; look + the time with −/+: user 2027-01-01, `dist/redesign/daily-popup-1.png`; localStorage `aa_daily_prompt`) "want this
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
  On Windows the computer's own clock is used (it takes the name for UTC: "today" was 5:30 h off in local runs).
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
  Layouts (user picked them 2027-01-02, `dist/redesign/layout-*.png`; keep them this plain): Jobs = one filter line with counts, then rows (`JobRow`: score, job,
  skills you have / miss, date; Skip/Save/Open take the date's place on the mouse), no number boxes and no cards/table switch. Tracker = the board, follow-ups above it
  only when one is due, `ResultsCard` behind "What works for you"; "Follow up" goes to the follow-ups, it never changes the stage. Resume = the sheet left; health (what to
  fix first, the rest in one line, words in `CHECK_WORDS`), skills, tailored versions right; the file card opens from the line under the title. Job sources = one band
  (career pages, remote, Indian cities [hidden while no such site has a key], alerts `#alerts`), every switch saves at once; then "Check yourself": one line of search, 12
  sites in three columns, each site's other links and "Copy search" behind its "…". A new site in `lib/portals.ts` needs `short` (a few plain words, no "Boolean", "X-Ray").
  Resume tabs (user, 2027-01-02, `dist/redesign/layout-resume-*.png`): Market score = `ScoreTab` (what to fix, best first; "Fix" opens that part of the builder; the AI review
  is in it, `MarketScoreView` is only the public page), Builder = `ResumeBuilder` (left the parts, middle the form, right the preview; its buttons stand in the page's title
  line), Get found = `GetFound`. Opened tabs stay in the page (`useOpened`), leaving with unsaved changes asks (`lib/useLeaveGuard.ts`, Settings too).
  `/share` and `/guide` are redirects only.
  No "Add a job" button (user, 2026-12-27: almost nobody used it; the extension saves a job on its own page). Only the
  Tracker has "+ Add application" (`AddJob`, `applied: true` = straight to Applied).
- Long lists have page numbers (`components/Pager.tsx`: Jobs 25 a page with `?page=`, Admin Users 50), never infinite scroll (user, 2026-12-27).
- Account menu (top right, `TopUserMenu`; user picked the third of `dist/redesign/account-menu-samples.png`, 2027-01-01): dark `.art-panel` top with the name and
  Sparks left, then Account, Settings, Invite a friend (only while `coins.summary` `invites`), last line "Log out" (never red) + theme icons.
- Speed of a click (2027-01-02): a page opened before shows its last content at once and refreshes behind it (`lib/kept.ts` `useKept`, emptied on log out);
  Resume tabs change the address with `history.replaceState`; settings pages are built ahead (`settings/[[...tab]]/layout.tsx`); `npm run dev` = turbopack
  (`scripts/dev-web.mjs`); it sometimes keeps giving open pages the old code after an edit (seen 2027-01-02): restart it before judging a change. Measure with `speed.cjs` in the `ui-walk` skill.
- Page changes (user, 2027-01-02: the whole page turned into a skeleton and no tab was active): what two pages share stays, only the part that changes loads.
  Settings and Account are one place: `SettingsFrame` (title + left menu: Profile, Apply profile, Job search | Account, Sparks & billing, Invite & your data),
  drawn by `AppRouteViewport` around /settings/* and /account; the pages are only the right side, `SettingsSkeleton` too. Addresses stayed the same; which part is
  open = `lib/settingsNav.ts` (`useSettingsTab`, `useAccountPart`). `pageKey` = pages whose tabs have their own address (/settings, /admin) are never drawn again on a tab.
  Opened parts stay in the page hidden (`useOpened`), and leaving Settings with unsaved changes asks. Admin's /account keeps its own title + 2 tabs.
  After a change to navigation, layout or loading run the `ui-walk` skill (`.claude/skills/ui-walk`): it clicks every menu and tab on an example backend.
  Never call a screen good from a feeling (user, 2027-01-02): score it with the `layout-judge` skill (10 questions, measured, under 14 of 20 = new layout, samples first).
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
  The extension does the same (user, 2026-12-27): `needsSetup`/`gated` in panel.js, `renderSetup` (`.su`, design B, full panel, no header, like the log-in screen; "Log out" only as small text at the bottom) = resume, only what it didn't give, then "Is this right?" (`SETUP_STEPS`: the same details as the website; at most 4 screens, user 2026-12-28 "too many steps": resume, what it didn't say [one screen], notice + salary, the list = `SETUP_SCREENS`; never add a screen, new details are lines on the list: also cities, email on forms,
  current job, notice period, CTC, years per skill, address, education, links, yes/no answers: every `apply.FIELDS` key is there, a new one needs its box too; `opt` steps may stay empty, as on the website; typed text kept in `applyalterSetupDraft` across page changes). Nothing else opens until it's saved, only Log out. Admins exempt.
  "Apply profile" counts as done by `setup.details` (`profileDone`), never by "something is saved". Test `test/setup.test.mjs`.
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
  asks `/api/auth/email-otp/status` (`useCodeState`/`CodeHelp`/`ChangeEmail` in `EmailCodeHelp.tsx`: sign-up screen has no ChangeEmail,
  its email box does that; VerifyModal has). Opening VerifyModal sends a code by itself (`keep: true` = not when the last one still works or bounced), and it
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
- One screen for log in and sign up, called "Join ApplyAlter" (user, 2026-12-28: never a separate "log in" or "create account" screen, heading or button; the
  password box opens under the email, everything else stays put, the button is always "Continue", the extension's Join and code screens (`authBrand`, user picked "A") = dark top like the intro with a small example job + slogan, the form on a light sheet to the bottom, no logo or name, changing the email closes the password box; website `AuthForm` on /login + /signup, extension `authForm`): email first, `POST /api/auth/email-check`
  (`account.login_step`: `password` | `new` | `google`; limited by `EMAIL_CHECK_LIMITER`), then the password to log in, a new password, or the Google button.
  Only a new account gets the emailed code. No name asked (it comes from the resume). A Terms tick kept from an earlier log-in never counts for a new
  account: it is asked again. No "create account" links, no line under the heading on the email step and no "Check again" (user, 2026-12-28). The code is typed on the same screen (website + extension
  `renderVerifyEmail`, user 2026-12-28): its box opens where the password box was; once a code is sent the address is locked, "Change" opens the email box alone (extension; the website still has an open email box, to do with its redesign). No separate "Check your inbox" page.
  Website look (user, 2026-12-31, from their picture; `dist/redesign/login-website.png`): dark panel on the left in every theme (`.auth-art` + `Ribbon`, slogan words `.auth-word`,
  glass example card `.auth-glass` that says "Example"; on /signup the real jobs preview), the form in a card on the right (`.auth-card`): Google first, then "or continue with email".
  Its two lights are `--art-1`/`--art-2` in each palette (palettes.css). No "Already have an account? Log in" link: one screen does both. The extension has the same look
  since 2027-01-01 (`authBrand`, Google first, `dist/redesign/login-extension.png`).
- Frontend: `components/AccessGate.tsx` (PhoneStep/VerifyStep), `components/PhoneVerify.tsx`
  (form, Account card, ProfileCompletion). Extension: `renderVerifyPhone` (OTP typed in the panel) / `GATE_STEPS`.

## Extension vs website (decided 2026-12-14)
- **`lean.js` (loaded last in panel.html) = what stands around a job: log in, unfinished setup, Home and the header's ⋯ menu** (jobs, tracker, resume, settings, Sparks, help open on the
  website). No tabs at the bottom, no tour, no intro. **The open job and its work are the older screens** (user, 2027-01-02: the "12 screens" for a job were taken out the same day; never again
  unasked; pictures `dist/redesign/job-purana-1.png`, `-2.png`): popups "Get this job ready?", "Find the recruiter?", "Mail the recruiter?", "Only Apply is left", "Applied", as described
  below (jobpage.js, getready.js, connect.js, gmail.js, finish.js). `lnJobView` says which of the two is on screen; `body.lean` is off for a job, so its styles never touch one.
  The full follow-up list stays in the panel until the website has one; its popup comes only at a job, Home has its own lines.
  First screen (`lnLogin`; user picked Sample B, 2027-01-02, `dist/redesign/extension-start-b.png`): all dark, the slogan, one glass card, one white button. On a job's page the card is that job
  (read on this computer only, nothing is sent before the log-in), elsewhere an "Example"; a setup that isn't finished shows its three steps.
  Log in, setup and the code are on the website: the button opens `/extension/continue` (`lib/fromExtension.ts`), which asks for whatever is missing and ends on
  `/extension/signed-in`, where `signInInTab` closes the tab and the user is back on the job. This website must be live before or together with an extension that has lean.js.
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
- Panel look (user, 2026-12-28, their own PNGs; the setup screens `.su` stay as they were): last section of ui.css ("The
  redesign") wins over everything above it; colours only from tokens, and "good" things (ticks, matched, verified) use
  `--success`, never `--green` (that is red in riso). Check 340px and dark too: text wraps, nothing runs under a pill.
- Home, Tracker and the open job (user, 2026-12-28, they picked the pictures: "exactly like this, nothing else"; last section "One clean look"
  of ui.css: `.cl-*` lists, `.jp-*` the job, `body.plain`): white page, one column, thin lines, no cards, no pills, one button. Never add to them unasked.
  Four tabs at the bottom: Home | Tracker | Resume | Account, no badge; an open job has none, only its own button. Home has no top bar (`body.home`; user, 2026-12-29; Sparks are on Account). Home (`renderHome`) = what is on this tab,
  the best 4 jobs of the start list (Show all) with one button "Start", the job sites; "Search settings" = a sheet (`openDailyPrefsSheet`). Tracker = Do today, Applied, Saved, search behind the icon.
- The open job = `jobpage.js` (plain script between panel.js and getready.js): one page (`jobMain`): its name and company in the top bar between the arrow and the stage (`body.jobtop`, the bar grows with it: `headerHeight`; user, 2026-12-29), the match small (`jpMatch`: number, word, bar, one line; user
  picked it over the big card, 2026-12-28; ring, Main | Tailored and all skills = `matchCard` on "Why?"), four lines in the popup's order (Resume, Find the recruiter, Mail the recruiter, Form; user, 2026-12-29; a Cover letter line only when the form asks for one or there is one: the mail is the letter) and ONE button that is always the next thing to do (`mainDock`; an open form comes before a message still to write). No tabs in a job (user again, 2026-12-28): a line
  opens its own page (`JOB_PAGES` by `state.tab`), the header's arrow goes back (`jobBack`). An unsaved job looks the same (`renderForm`).
  Resume page = score line, the resume, one question at a time (`resumeQuestion`), then lines to What changed, Skills this job asks for, Make it stronger,
  Projects. "Why?" = `matchCard` + the full report (`matchTab`). A tick only for what is really done: a filled, unsent form and a message without a person get a dot (`part`).
  LinkedIn company/city come from the job's header, never the "About the company" box (`test/linkedin.test.cjs`; `db.company_name` cuts "91 followers").
  Message page = one person, Email | LinkedIn note; "Someone else" = `openPeopleSheet`. We never send it ourselves.
- Intro before the first sign-in (user, 2026-12-22, `openIntro`, `.in-*` in ui.css): first time the panel opens logged
  out after install, a full-panel screen (deep brand colour, the slogan, 3 swipe cards) then
  "Get started" = the one Join screen, no "Log in" anywhere on it (user, 2026-12-28). Once per install (`applyalterIntroSeen`); any sign-in marks it seen.
- First sign-in (user, 2026-12-22): no welcome screen; `maybeOpenOnboarding` marks it seen and starts the 4-tab tour, only right after a log-in or sign-up in the panel (`TOUR_DUE_KEY`; user, 2026-12-29: never on just opening it; on Home only, never over an open job)
  (`startTabTour`, `TOUR_STEPS`; "End tour" skips, Guide -> "Replay tour"). The setup checklist / rate card wait
  until the tour ends (`mount`), and the daily gift after it. Tour text = what the code does (daily search reads job
  boards + company career pages, not LinkedIn/Naukri; follow-ups are shown, the user sends them).
- The box on the page (user, 2026-12-27: "remove the side panel, put all of ApplyAlter on the page"; no `sidePanel`
  permission any more): `box.js` = closed shadow root + iframe of `panel.html` (400px, top right until the user drags its bar or an edge: `applyalterBoxPlace`, all sites, double click = back; – folds it to a small
  button, × closes). Opened by the icon, Alt+A or the small "Open ApplyAlter" button (`JOB_PAGE` addresses only, never
  LinkedIn or our own site; × there = `applyalterPillOff`). It reads nothing but "is there a form", for its words.
  ONE panel per tab, and a page load destroys it: background.js keeps the open tabs (`applyalterOpenTabs`) and draws the
  box again on the next page and in a tab opened from it. So nothing may live only in the panel's memory across a
  page change (and over an update of the extension, which empties session storage: `SPARE` in background.js keeps what is going on a second time and draws the box again, user 2027-01-02): job per tab = `applyalterTabJobs`, form fill = `keepFill`/`restorePage`, a form submitted as its page left =
  `applyalterSentForms` (`takeSentForm`), all in `chrome.storage.session`. "The active tab" = `ownTab()`, never
  `tabs.query({active})`. Copy with `writeClipboard` (a page can forbid the clipboard to frames). The login cookie works
  in the frame (tested in Edge, also with third-party cookies blocked).
  Inside one page (single-page sites) `onPageChange`/`trackNavigation` as before: the page moving by itself ASKS first
  (`askSwitch`), what the user did re-reads unless work is open; a form's next page asks "Fill this page too?"
  (`askFormStep`). `detect` opens the opener tab's job on the Apply tab (`jobFromOpener`).
- "Get this job ready" (`getready.js`, plain script after panel.js; user, 2026-12-29: sparks must not go on what nobody needs yet): four steps, always in
  this order and shown as a numbered list in both popups (`readySteps`): 1 match the job, 2 resume, 3 find the recruiter, 4 mail the recruiter.
  Popup 1 (`askReady`, once per job: its number, address and title+company, `readyNames`) = 1 + 2: `beginReady` scores the job (`matchFirst`; under 40%
  asks before the resume), asks the missing skills one by one (`askSkills`, max 5, the live Fix tab's step look, in a sheet; closing it makes nothing;
  the choices are the companies of the resume [`workPlaces`: asked from the server, a job has them only after its resume], side project, course; answers go to the skill bank, never asked twice, `_bank_facts` puts them in resume, letter and mail), then writes the resume ONLY (`startReady`).
  Popup 2 (`askWho`, after the resume, not while a form is open) = 3: `findWho` finds people, then a checked email (up to 3 people). A mail is written only
  when there is an address (`noMail` otherwise: type one, or the LinkedIn note); an address the post gives for applying is used free (`postMail`).
  The mail step starts by itself (user, 2026-12-29): when the last person was asked to connect, the LinkedIn tab goes back to the job after 2.5 s (`goHome`, flow `finished`)
  and the job's tab asks "Mail the recruiter?" once (`mailAfterConnect` -> `askMail`; also right after `findWho` when nobody is left to connect with); yes = look up the email if
  needed, then Gmail opens at once (below), no page of ours in between. No address and no way to look (no Hunter key), or looked and none found = the same popup asks for one, never another page. "No, next step" is an answer
  and is kept (`skipMail`); without an answer it comes again each time the job is opened, and a press on the line without an address always asks (`openMail`; user, 2026-12-29).
  Skipped = its line says so (`skipMail`), and a form that isn't there says why (`noFormWords`: closed, Naukri, not open yet), both with a grey dash
  (`jp-mk off`; the form's line is then grey and can't be pressed, `dim`), so nothing looks forgotten (user, 2026-12-29). One leftover person doesn't hold the mail back (`askedSome`).
  A job opened again on its own page goes on with the step that is next (`readyNext`; from a list it asks nothing). Who was asked comes from the server, who was skipped from `applyalterReady`.
  The end (`finish.js`, after gmail.js; user, 2026-12-29, picked from `dist/redesign/apply-bacha-aur-done.png`): resume there and recruiter + mail done or skipped
  (`onlyApply`) = popup "Only Apply is left" once per job (`saidApply`), and the same words above the job's lines; the form's line is then "Apply" and can be pressed.
  "Show me Apply" puts a red line on the page's own button (`linkedInApply(true)`), never presses it. Applied (form seen as sent, or the stage set to Applied on the open job) =
  popup "Applied. This job is done" (`jobDone`) + the best job not applied to yet (`findNext`: the next one of the list "Start" goes through, else the best of all, never under 40%; none = "Applied. Find more jobs?"); "Close" = the toast
  with Undo, and the applied job's button is "Go to next job". It says "nothing left" only when that is true (mail sent, everybody asked).
  Cover letter = only when the user opens its line. "Mail the recruiter" (`gmail.js` after followup.js; user, 2026-12-29: "directly open Gmail, then start"): `startMail` opens Gmail's compose window with the
  address in a new tab; beside it (`state.view` "mail", session storage `applyalterMailing` by job) the mail is written (a page load in the middle never pays twice),
  put in above the signature, once (`gmailStep`, runs in the page), the resume attached (`putInGmail`, else downloaded), a red line on Gmail's Send. Send is the user's,
  always. Seen as sent = Gmail's "Message sent" (the mail stays on the page beside it: real Gmail, 2026-12-29), or Send was pressed and the mail closed; then the job's line says "Sent to ..." and the job's tab comes back after 2 s. Gmail leaves the sent mail standing in its editor: `gmailAway` hides it at
  once (user, 2026-12-29), keeps the Undo bar, and opens the Sent folder in that tab after 35 s; never leave the page earlier, Gmail may still hold the mail. Gone without
  either = "Did the mail go?"; never opened again by itself (it could go twice). Gmail account = the address on the resume (`gmailOf`). Only our own mail is
  looked at, never the inbox. Other app (Outlook, email app) = the mail page's "Other app". Test `test/gmail.test.cjs`; filling, the resume and the red line worked on the user's real Gmail (2026-12-29).
  What exists is never made again; person, notes and typed emails are kept in local storage `applyalterReady` (the newest 150 jobs; "once per job" outlives the browser); a page change mid-run waits 2 min for
  the server. A cut-off post (Adzuna) gets the open page's full text first. Submit, Send and Connect stay the user's. LinkedIn notes are max 200
  characters (free accounts). Test: `node --test extension/test/getready.test.mjs`.
  It is tied to the form (user, 2026-12-27): the same yes (`run.yes`, kept per job) fills the form too, once, as soon as the resume exists and the
  form is open (`readyFill`; the popup says so). Only when the job is certain (`readySure`: its own page, or a tab opened from it whose post has the
  same title); a guess (last job looked at) keeps the button.
  On LinkedIn the open form is asked about first (popup "Fill this form?", user 2026-12-27: LinkedIn is strict); that yes covers its next steps. What goes in is worked out at the
  press (`applyChoice`), never fixed when the tab was first drawn. A form filled with the main resume offers "Put it in the form" later:
  our own older file is replaced (`wantsFile`), a file the user picked never is; a site that hides its file box = "Remove it on the page, then Fill again".
- "Start connecting" (`connect.js`, after getready.js; user, 2026-12-29): the link under "Find the recruiter" opens the list (`connectPage`) and starts: the list shows what happens to each person (`personRow`: loader + the guide's words, then a tick), LinkedIn loads behind it and comes to the front when ready, and beside LinkedIn it is the same list; the current person's line says what to press, under it two lines of the note with "Edit note" and "Write again" (picked from pictures 2026-12-29: no big box, no full note), "I sent it" only after 20 s on one person. The job's line shows it too (`connectBusy`); its arrow only opens the list. One LinkedIn
  tab goes through the people one by one (`state.view` "connect", `connectHere` in `start()`; state in session storage `applyalterConnect`). `linkedInStep` runs in
  the page and its frames every 0.35 s, also while it still loads (`injectImmediately`; never wait for LinkedIn to finish loading, that takes many seconds; `connectEarly` shows the guide before the login check): sees the step, draws a red line around the button to press, puts the note in the box the user opened (or, for a 1st-degree
  contact, the message + resume in that person's chat), and sees that it went. It NEVER presses anything: Connect, Add a note and Send are the user's; the next profile opens by itself about a second after one was sent, no Stop button (`goOn`; user, 2026-12-29: four seconds were too long)
  (LinkedIn bans accounts whose invites are sent by software). LinkedIn's own window greys out the whole page and a click on our box closes it (seen on the real site 2026-12-29), so nothing may be needed from the box then: the note is on the clipboard before (`copyWords` on Start/Next/Skip, again on the user's press on Connect in the page) and the box says "Copied". The real window had no mark of a window we know, so it is found by its button "Add a note" (`around`). It also looks inside LinkedIn's own frames and web components, and again right after each press, so the note goes in at once. Notes come from the job without AI (`connectNote` by recruiter / manager / alumni, max 200,
  only true things: "emailed you" only after that mail was opened); "Write with AI" = the paid note.
  Who gets it (user, 2026-12-29, picked list "A"): a free LinkedIn account has 3 notes a month (LinkedIn help a563153; Premium unlimited), so one
  person a job (`noteTo`), the others "Send without a note" (`plainFor`, red line on that button; "Send a note too" = `wants`). Order =
  `personLevel` in getready.js, for the mail too: HR executives and recruiters first, then senior ones, then leads and people they know, heads/directors/
  founders last; someone already mailed gets no note. Once LinkedIn says no notes are left, none is offered for the rest of that month (`applyalterNotesOver`).
  Requests are limited too: heads/directors, a "recruiter" whose role isn't in hiring and everybody after the best 5 sit at the bottom under "Better to
  skip" with "Not recommended: ..." (`withAdvice`, `p.no`); the guide never opens them unless the user presses "Send anyway". `connectRows` draws the
  parts the same on the job's page and beside LinkedIn.
  "I sent it" and "Skip" always work when the page isn't
  understood. Test `test/connect.test.cjs`; its pages are written from memory, NOT checked on the real LinkedIn yet.
- "Follow up" (`followup.js` after connect.js, `agent/outreach.py`, table `outreach`; user, 2026-12-29, pictures `dist/redesign/follow-up-*.png`): everyone
  the user asked to connect is kept per job (`fuRecord`), with how far it is (sent, accepted, replied, messaged, answered, closed). Reminders only on working days: 1, 4 and 10
  after the request, one nudge 5 days after our message; the person never leaves the list, so one who accepts after weeks still gets an answer (its words follow the job:
  open, closed, interview; `fuAnswer`). Question once a day (`askFollow`, Home/Tracker/that job, after the Sparks popup); one yes goes through ALL jobs without asking again, then
  "Done for today". The reminder is part of the daily jobs email (never a mail of its own) + the bell (`notify.sync_outreach`); both open `/tracker?followup=1`, where
  background.js opens the box on the list. A check opens two LinkedIn pages (connections, messages), only on the user's press, never in the background; what can't be read is
  said so, isn't counted as checked, and works by hand (press a person). Send is always the user's. A recruiter's words never reach our server (only for "Write again" on a press, not
  stored; the kind of question is kept: `asked`). Facts come from the Apply profile; a missing one stands in [brackets] and can't be sent. `linkedin_tools` (Admin -> Settings, on by
  default) switches connect + follow-up off everywhere. Test `test/followup.test.cjs`, `tests/test_outreach.py`; both LinkedIn pages are written from memory, NOT checked on the real site.
  A tab the extension opens itself doesn't name its opener in `tabs.onCreated`: ask for the box by `{type: "applyalter-box", do: "open", tabId}`.
- "Update your profile" (`profile.js` after finish.js; user, 2026-12-30, picture `dist/redesign/profile-check-flow.png`): asked at the first Start, then once a week
  (`updateDue`, next point; nothing to do = no popup). One tab goes through LinkedIn and Naukri, the same way as
  the complete setup below but only the things in `WEEKLY` (words, jobs, schools, skills, notice period): read, the list, do, check. `state.view` "update", run in session storage `applyalterProfileRun`, no tabs at the bottom, no score. The page's own
  edit box opens with our text in it. Only the LAST press is the user's (user, 2027-01-02, after trying "we press nothing": too many presses): pencil or +, a name in the site's list and a choice are pressed by us (`step`: twice at most, then that thing gets the red line for the user); Save, Create, Activate, a switch, Delete, Gmail's Next/Proceed/Confirm and the filter's last Create are NEVER ours (its first one only opens the next window: ours) (the privacy page says so). Connect and Send on LinkedIn stay as they are (nothing pressed). Skills: the 5 most asked for. First setup: 2 alerts a site (`s.all` = all of them, so a good third role isn't called wrong), the rest with "Check" on that site. LinkedIn has no address for a new skill ("This page doesn't exist", real site): `details/skills/` and its +; any address that doesn't exist (`missing`) = the profile and its pencil. Stuck 12 s on a page that didn't open or a button we can't find (job alerts too) = one popup with what to do and "Skip" (`askStuck`, user picked `skills-nahi-khula-2-popup.png`), never only "Opening…"; it closes by itself once the user did it on the page. What is already right isn't touched
  (`profile_audit.plan`, asked through `/api/setup/plan`; `/api/profile/plan` only says if the week's question is due). Our box moves aside when it covers Save. × ends it (`stopUpdate` in background.js). The first AI-written
  headline + About of an account is free (`_first_rewrite`). `with_resume_skills` = the resume's own Skills section, since our word list knows software only; `social._role` adds "developer" only to a
  bare technology. Tests `test/profile.test.cjs`, `tests/test_profile_audit.py`; both sites' edit boxes are written from memory, NOT checked on the real LinkedIn/Naukri.
- The complete setup of the job sites (user, 2027-01-02: "the popup must be the whole setup, not just the profile"; they picked "A" of all three: `dist/redesign/setup-1-sawaal-a.png`,
  `setup-2-badlega-a.png`, `setup-3-hisaab-a.png`). `setup.js` (after alerts.js; its phases + the page functions `readSetupPage`, `setupPage`, `putResume`), `agent/profile_setup.py`
  (`parts` = the one place that decides what is right and what goes in), routes `/api/setup` (GET, PUT answers, `/plan`, `/site`), website `SetupSites.tsx`.
  1. Website popup, right after the details are saved (or the dashboard's "SETUP" line, or `/dashboard?setup=1`): questions only the person can answer. OPEN TO WORK IS ALWAYS ASKED FIRST (user)
     and so are hiding from the company, salary on Naukri, being found on Indeed: nothing is chosen beforehand, and without the answer it isn't touched. Never a page of its own.
  2. One site at a time in its own tab (LinkedIn, Naukri, Indeed, then Gmail when alert emails are taken in; the jobs come last): `read` (changes nothing) -> `list` ("9 things to change", each with
     a tick, old and new words, Edit, "Not me" = the wrong login) -> `do` -> `check` (read again: what isn't there says so). Order: who sees it first (network posts off, open to work, hide), then the profile.
     Look (user, 2027-01-02, `dist/redesign/setup-naya-3.png`, "the dark a little lighter"; in code `setup-code-1.png`, `-2.png`): `setuplook.js` only DRAWS (`psHead`, `psLi`, `renderRead`, `renderList`,
     `renderCheck`, `renderEnd`, `renderWait`, `psDo`), what happens is in profile.js, setup.js, alerts.js. Dark head = the ONE thing to do now + the sites as a line of progress; light sheet = every thing by its
     name and what it is in plain words (`WHAT_IS`: "Headline", "the line under your name"; a bare "Headline and About" said nothing to the user). No "Your profile" bar above it (`body.ps-on`).
     While a site is read (user, 2027-01-02, `renderRead`): a ring, what is read and what was found, and "What happens next"; never only "Opening…" on an empty page.
     The list goes on by itself after 10 seconds (user, 2027-01-02; `countDown`); touching it or "Stop" makes it wait. No timer when the profile looks like somebody else's or Sparks would surely go; an About that turns out to need AI then
     asks first (`byTimer`). "Posts about your changes" is not ticked by itself. In the steps whatever holds it up or is theirs to do is red with "!", green only what runs by itself (`stuck`).
     The look afterwards (user, 2027-01-02, `renderCheck`, `renderEnd`, `endRows`): every thing on one line with what came of it, what changed first. Only pages something was saved on are opened again, and
     not what was seen to arrive (`isSure`); max 15 s (+8 s for each more page), no answer = said and on, never an error line. Then "LinkedIn is done" and the next site opens by itself after 5 seconds ("Stay here" stops it; not when
     something is to be checked; `partAfter` = the website's `partsLeft`), the website's popup goes along.
  3. Back on the website (user, 2027-01-02, picked `setup-4-agla-a.png` + `setup-4-har-haal.png`): the NEXT site is the title and the one filled button, what came of the last one is a line above it ("LinkedIn: profile
     updated", "See what changed" -> the list, "Bring my old text back" = `undo`, the old headline + About are kept on this computer only). "See my N jobs" only when no site (`partsLeft`) and no Gmail (`gmail_left`) is left. It opens by itself after 10 seconds (`ToJobs`; user, 2027-01-02), not when something skipped or unseen is still to decide. Gmail `later` = "Waiting for Google's email" with "Finish it", never "Skipped" and never a tick.
     Never say a site "is ready": say what was done, the profile and the job alerts are two things (`doneWords`, `setupSaid`). The orange box with "Do it now" stays for what didn't arrive AND what was skipped (user, 2027-01-02: "why did you remove it"), above the next site; in the list a skipped thing is a plain line with
     "Do it now". A tab closed midway = "Go on with Naukri" / "Skip to Indeed". "Do it later" = one line on the dashboard (`nextPart`; × = a week of quiet, `aa_setup_later`).
     Skip on a line (user, 2027-01-02) asks first and says what it costs (`askSkip`, `SKIP_COSTS`: only true things, no numbers), then skips the WHOLE line; "Skip only this skill" is a link of its own. Never through `act()`:
     it asks the server first, each step is a new page with a new panel, and the press was lost. Job alerts that came in only after a site was done are a step of their own (`alerts_left`, part `linkedin-alerts`).
     A button on the website that needs the extension's tab never stays silent: not there any more = opened again (`show`). Locally alerts show only with `INBOUND_EMAIL_DOMAIN` set.
     Never a spinner without a way on: no login or no page while reading = "Open it again" / "Skip Naukri" (`skipSite`). A refresh of the website finds the run again (`run.part`). "Uploaded" only when the file's name stands on the page.
  Each thing has three ways: we fill it in, or the page is open with our words to Copy, or Skip. Never added twice: a part that couldn't be read is `unread` and left alone; a page with only its title is
  waited for 5 s; the + isn't pressed when the job already stands there. Never deleted; a job the resume doesn't know is only mentioned (`newer`). "Notify network" goes off in every box.
  The resume file goes in by itself after 5 seconds ("Uploading in 3", "Stop"; user, 2027-01-02: it was ticked in the list; `fileDock`, `countDown`; the privacy page says so).
  Indeed with a resume already there has no upload button (recorded 2027-01-02): the file's own ⋮ menu, "Replace" (`resumeMenu`, `replaceResume` in the page's own world: it hands over our file where the page would open the computer's
  file window). The same timer, and it says that the old file is gone for good. The menus stand hidden in the page (each button names its own, `aria-controls`); then Indeed asks "Replace your resume? This will delete your current resume": we press that too (user, 2027-01-02; the 10 s before say that the old file goes for good, "Stop"; the privacy page says it), the red line only when our press did nothing (`window.applyalterResume`); test `real-site-test/indeed-resume.cjs`. Without internet the setup only says so and waits (`u.offline` in `watchUpdate`), never another error (user, 2027-01-02). The same for a site whose page is still loading (`siteSlow`, `pageEmpty`: hardly a word on it): said, never "We can't find the button". After that Indeed opens `/document/review` ("Review your resume"): without "Save resume" there nothing is changed, so that is pressed by us too (`saveReview`; recorded 2027-01-02), "Uploaded" only after it. Job titles, remote and pay stand behind its tab "Preferences", which we open (`tab` in `BOXES`; its address is `/preferences`). Its job titles box (recorded): a line for each title, "Add another" makes the next (`TRY.rows`); the user's own titles are never written over (2027-01-02: five titles went one after the other into their first line); "ReactJS Developer" counts as "React Developer"; what stands there already is "Already right" and no box is opened. Its box opens empty and gets its fields a second or two later: it is waited for, never closed (`modal-back-button` is pressed only for a box an earlier step left open). Pay (recorded): its box says "Per month", so the year's pay goes in divided by 12; no month or year there = the user types it. Remote's box was NOT seen yet. Test `real-site-test/indeed-titles.cjs`. A profile page has few words of its own: `pageEmpty` counts under 60 letters as still loading. On Indeed (only there; user, 2027-01-02: "no risk: do it yourself, or a timer") Save and Activate are pressed by us after 5 seconds, with "Stop" (`ownSave`, `saveDock`, `pressOwn` in setup.js): never with something empty or refused, and not once the user touched the form. LinkedIn and Naukri: Save stays theirs. What is theirs to press is red in the panel. One load of Indeed takes ~25 s: its page is never loaded again between steps (only "Open it again", `u.fresh`); `inPage` must give back `false` as `false`. Left out on purpose: LinkedIn's industry, contact info, resume upload there, Naukri's recruiter mails; photo, projects, certificates are only advice.
  Seen on the real LinkedIn (2027-01-02): a list (Skills) comes seconds after its page, so it is waited for and looked at again right before each + (`at: "there"`: a skill that stands there is never added, "React" = "React.js");
  LinkedIn locks its box while it saves and can still say "already on your profile": a skill is "saved" only once the box is gone and it stands in the list. A short AI answer needs thinking off (`llm.ask`: Haiku under 4000 tokens).
  Seen on the user's real Naukri (profile page recorded 2027-01-02; its edit boxes only on screenshots): each part is a box `#lazyEmployment`, `#lazyKeySkills`... and is read whole (a job can have a line "Projects" in it); after each Save its "Pro" advert lies over the page (`closeAd` presses its ×, nothing else in it); lower parts (Employment and all below) are empty boxes until they come into view
  (reading waits up to 9 s; each step brings its own box into view first, every reload empties them again); cities are written "Delhi / NCR" (names are compared without signs); "Job role" in Career profile is today's job and is never touched, only "Preferred job role" and "Preferred work location"; words the site didn't take
  are cleared and named (`lacks`), never counted as done. Its Employment box (recorded): every list stands closed in the page (`aria-controls`), its line is chosen there; it also demands total experience, salary,
  salary breakdown and notice period (`_now_fields`; the salary only after their yes). What is demanded and empty, or what we couldn't fill, gets the red line one after the other (`todo`), with a small dark note right under it that says what to do (`hint`, `dist/redesign/fill-field-a.png`), Save only when nothing is left (user, 2027-01-02).
  This goes for EVERY empty box of any form, never a list of names (user, 2027-01-02: "not only the field I name"); one that isn't demanded can be passed. After a change to `setupPage` run
  `node .claude/skills/real-site-test/forms.cjs`: all recorded forms, each empty box against the red line. Nothing new is added unasked: ask first (user, 2027-01-02, "Keep it private?" was removed again).
  Old things are said (user, 2027-01-02): a job whose title, dates, place or (shorter) text differ from the resume is ONE change with old and new shown (`_job_change`; never half of it), a job the resume doesn't have is named and left (`extra_jobs`). Lines a PDF broke are joined (`_tidy`). LinkedIn sends the About late, even after Activity below it (recorded): not seen on the page is never "empty", its own edit box is
  opened and read first (`aboutLook`), a good one stays ("Already right"). What is to be written is written by itself after the yes in the list, no second button (user, 2027-01-02).
  Where the boxes are (`BOXES`) is from memory and the sites' help pages, NOT checked on the real LinkedIn/Naukri/Indeed. Tests `test/setup-sites.test.cjs`, `tests/test_profile_setup.py`.
  A browser test must send every other site to a local server (`--host-resolver-rules`): a route of Playwright misses the first page of a tab the extension opens.
- Job alerts (user, 2027-01-01, `alerts.js` after profile.js + `agent/alerts.py`): the last step of each site in the setup, and alone from Job sources (`AlertSites.tsx`, `startSetup({only})`); Gmail is connected once,
  at the end. Alerts come ONLY from the roles, cities and years the user typed (`alerts.plan`), never
  the resume. Old LinkedIn alerts are only read in the setup, never asked about (user, 2027-01-02: nobody understood "Delete the one with the red line"); only "Fix it" (the server saw wrong jobs, `clean`)
  asks for a wrong one to go: its pencil, Delete, or "Go on". The real list (seen 2027-01-02) = `/jobs/alerts`, window "Manage job alerts" over the Jobs page: title, place, "Frequency: ...", a pencil; "Top job picks for you" below isn't
  an alert. A click on our box closes that window, so nothing may be needed from the box then.
  LinkedIn's search page (seen 2027-01-02) doesn't read the city's name from the address and shows the city of the profile: `LI_PLACE` in share.js gives its number (`geoId`; works: recorded 2027-01-02, "Bengaluru (40 km)"; the new page says some filters are gone, so experience and remote in the address may do nothing), and the page's own
  place button is read before an alert counts (`elsewhere`). "On" = its words "This job search alert is on" or "Your job alert was created", the switch stands far from them. Every switch, Delete, Save, Create, Confirm is the user's press, the steps before it are ours; in Gmail only the
  settings and filter windows, never the inbox. Some Gmails have no "Add a forwarding address", only "Forward a copy of incoming mail to" (the user's own, 2027-01-02): that forwards EVERY mail, so it is never
  filled in, chosen or advised; there the step goes straight to the filter and types our address in it (`direct`, by its `#` only, `gmailTo`: a full load made Chrome ask "Leave site?"; its second window (seen) has "Forward it" greyed out and a button "Add forwarding address": that one first: it opens the box for the address (ours went in), Next, Google's "Verify it's you" (passkey), then "Proceed" in Google's own small window (another tab: `googleAsks`, red line there) and "A confirmation link has been sent", whose OK is ours (all seen; Google's mail to us NOT yet, it needs the live backend). An address that says "Verify" is not connected; a slow mail is never red or an order to the user (2027-01-02): we press "Re-send email" once, and after 60 s (every wait shows time, user 2027-01-02: `u.wait` = a ring that counts down, `renderWait`; no known end = the seconds so far, `waitClock`) it is left for later (`alertLater`, state `later`, the website offers Connect Gmail again and it goes on from there); once confirmed its list of filters is read first (`gm-list`, from memory): there already = "Already connected", nothing made twice; the real one takes no press of ours on the first "Create filter", so that is theirs, with the red line at once [on Gmail a box of our own over the button, `frame`: Gmail wipes a line on the button itself; test `real-site-test/gmail-box.cjs`]; a closed box is opened again, twice at most). `POST /api/alerts/setup {part, state}` keeps what was done; "Working" only after a real email came (`setup_status`).
  The website's popup stays while the run goes on in the other tab (messages `run`/`show`/`old`; results in a word, never words of the profile: `AA.resultOf`).
  No extension = the same box becomes "Add ApplyAlter to Chrome" (`AddToChrome.tsx`, picture `dist/redesign/add-to-chrome-3-v2.png`; alone for "Start": `askToAdd`), never a popup over a popup.
  Asked again at most once a week per site (`askAlerts`): nothing for 7 days, or most jobs left out. No forwarding domain set = no alert steps, Gmail says "Not available yet".
  Incoming mail: the worker's `x-recipient` says whose it is, DKIM must be LinkedIn's/Naukri's/Indeed's/Google's (dkimpy), `left_out_for` drops other roles/cities/levels; the
  sender addresses in `FILTER_FROM` and all four sites' pages are from memory, NOT checked on the real ones.
  Naukri makes an alert on `/free-job-alerts` (its public page read 2027-01-02; `/alert/custom` only shows the jobs of old ones), at most 5: with five there the new one is NOT made until an old one is replaced (`at: "full"`, which one is theirs to say); only the button of that form, its menu has a link with nearly the same words. Its success page = `/alert/results?aId=`.
  Page functions that look into closed web components must skip our own box (it hangs on `<html>` and is a `role="dialog"`), or they take it for the site's window.
  Mail of applyalter.in is at Hostinger: Cloudflare wants the root first and would end that mail (seen 2027-01-02), so job-alert mail has its own domain, `applyalter.com` + the Worker in `deploy/mail-worker/` (DEPLOY.md). Test `test/alerts.test.cjs`, `tests/test_alerts.py`.
- "Start" goes through a list of jobs one by one (user, 2026-12-30, pictures `dist/redesign/flow-1-website-se.png`, `flow-2-seedha-extension.png`, `flow-3-job-pehle-se-khuli.png`): list first, profile at Start,
  then each job on its own page with the box beside it. One list everywhere: `GET /api/jobs/start-list` (`dashboard.start_list`: best first, max 100, only jobs that can still be applied to, with the user's roles).
  `share.js` (loaded by background.js AND panel.html, uses no globals of theirs) = when the profile is due (`updateDue`: at the first Start, then once a week; skipped = a week, begun and not finished = the next day; never per job),
  its run, and the list (session storage `applyalterList`, `nextInList`, `openInList`: always in the list's own tab). `startlist.js` = Home's list + Start, `listedHere` (which list job this page is, also after a redirect), "Job 3 of 24 · Next job",
  the first search by itself on an empty Home (`firstSearch`, `drawSearch`), "Applied. Find more jobs?" (`askMore`). A job that was open already: the profile popup comes once before "Get this job ready?" (`askReady` -> `updateFirst`; the job's tab comes back after it).
  Website: `lib/startJobs.ts` (`useStartJobs`) on `SearchReady` (role chips, Start per row), the dashboard header and the Jobs page (the list as filtered there); `lg` and up only. It talks to the extension by window messages:
  `site.js`, put only on our own website by background.js (`meetSite`, also right after install, so "Add to Chrome" goes on by itself), checked again in `fromSite`. An extension from before this doesn't answer = "Add ApplyAlter to Chrome":
  the new version must be in the store BEFORE this website goes live. Tests `test/start.test.mjs`, `test/getready.test.mjs`, `tests/test_dashboard.py`.
- The line on the page that says "press here" is red (`#ff3b30`) on every site and goes around the button or switch itself, never the bar it stands in (user, 2027-01-02; it was green before).
- Panel layout (2026-12-22): only `.panel-body` scrolls (fixed between the header and the tab bar; `html, body`
  overflow clip). Reset scroll with `scrollMainTop()`, never `window.scrollTo`. Sticky bars inside: `bottom: 0`,
  never a tab-bar offset. Short of sparks (402) =
  popup only, never the fail screen (`lastActStatus`).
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
  sparks history + payments (`/api/billing`), feedback, data export/delete. No account avatar in
  the header; sparks chip on Home; an open job's stage + ⋯ menu sit there instead (`headerJobTools`). We never
  send LinkedIn invites ourselves (copy note + open profile).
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
- Messages. WEBSITE (user, 2027-01-01, `dist/redesign/toast-v2-2-dark-neeche-beech.png`): "saved", errors, waits = a dark bar at the
  top right, under the header (user, 2027-01-02: "not the centre"; max 420px wide; `Toast.tsx`, `.toast-card`, corners 20 like the cards; only the icon is coloured: green done, blue info, yellow = the user can
  fix it, red = our fault, with "Report this problem"). A button only when AI work ended while the user was on another page: "See cover letter", never "Open".
  Never at the bottom ("too low", user); `busyToast` = "Logging you out…"). Every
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
  or any `h("button", { onclick })` whose handler returns a promise (`showBusy`, `.is-busy`).
  A form that was sent = the popup "Applied. This job is done" (finish.js, 2026-12-29), then the toast with Undo; never a bar on the job page (user, 2026-12-28).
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
  Two buttons do show it, as in the user's design (2026-12-28): "Get this job ready" and "Write answers with AI".
  (user: nobody buys just the 1 they're short). Marketing/pricing pages still list prices.

- Invite a friend (2026-12-20, `agent/referral.py`): link `/?ref=CODE` (`users.referral_code`, made on first
  GET `/api/referral`). `ReferralCapture` (root layout) keeps the code in localStorage (first link wins, 30 days);
  AccessGate posts it once to `/api/auth/referral` (under /api/auth/ so it works before the phone check; only for
  accounts < 2 days old, never one's own). `maybe_reward` (every `_me`, after `ensure_signup`) pays both
  `referral_coins` once the friend is really verified (phone in phone mode, else email), at most
  `referral_max_month` for the inviter (friend still paid). Settings in `coins.REFERRAL_DEFAULTS` (Admin -> Sparks).
  UI: Account `InviteCard`, extension Me "Invite friends". Bell kind `referral`. Manual test: TEST-REFERRAL.md.

## Form filling: accuracy first (user, 2026-12-27: ahead of Simplify in quality and accuracy)
- What a field asks for is decided in ONE place, `keyFromLabel` in `applyForm` (panel.js): `RULES` + `RULED_OUT` (not the plain detail), `FOLLOW_UP`
  ("if yes, ..."), `ASKS_YES_NO`. Any doubt = leave it empty; it then shows as a question for the user. Numbers into ranges = `pickNumber`.
  Work permission/sponsorship answers are only for the user's own country (`abroad`, uses the job's place from `/apply/fill` `location`).
- `test/questions.json` = real questions from 480 public Greenhouse/Lever forms of jobs in India; `questions.test.cjs` (in `test:autofill`) checks each.
  Changing a rule: run it, and read what changed. A real form filled wrong = add its question there.
- Company and place in a plain resume ("Engineer, FinPay Labs, Jaipur") are told apart by `resume_builder._PLACES` (2027-01-02: it read "FinPay" in "Labs, Jaipur", and that name goes into
  forms and onto LinkedIn). The setup's list shows a new job whole (title, company, dates, place) before anything is saved.
- Saved answers (`apply.remember`/`match`): a question about work permission, visa or "this location" that doesn't name the place is never saved or
  reused (`one_place_only`): Germany's answer must not fill a US form. Apply profile has `current_fixed_lpa` + `relevant_experience_years` (a part, never
  more than its total); empty = the question goes to the user.
- Workday (2026-12-27; `test/forms/workday-real*.html` copy how it really behaves, never the easier older ones): the question is the
  legend of its `formField-` box; search boxes (`PROMPT`, `choosePrompt`) search only on Enter and show a pill; long lists draw only the
  rows in view (`pickFromLong` reads all before choosing); a date's parts go in together (`putDateParts`); skills come from
  `work_history` `skills`, exact matches only; a bot trap (`TRAP`, "beecatcher") is never filled. Not yet run on a live Workday form.
- Zoho Recruit and Keka (2026-12-27, measured on live public forms with every send blocked; `test/forms/zoho-recruit.html`, `keka.html`):
  Zoho's question is `cx-prop-label` on the component, the resume goes in its "Resume" box, never the reader at the top. Keka writes
  its own reading of the resume over the form, so there the resume goes in first and our details after. A salary box with ₹/INR
  gets full rupees. Every number is read back at the end: a box that turned "4.5" into 45 gets 4, or is emptied. Past jobs and
  education are tables on both (`TABLE_ROW`, `settleKeka`): one row per job from the resume, a row the user typed is never lost, Keka's
  misread rows go. Keka needs a month for each date: none known = left empty and named under "Still empty", never made up. Darwinbox blocks
  automated browsers (don't work around it): only checkable in a person's own Chrome.
- A half-filled Apply profile (user, 2026-12-27: name and email stayed empty): `routes_apply.form_profile` takes name, email and phone from the account
  and resume for the form (not saved); the email is the resume's before the login's (user, 2026-12-28), and setup asks which one when they differ.
  The Form page's "Your details" line shows the address that goes in and opens `openDetails` (setup's questions again, in the panel, only what is empty). "Fill again" then rewrites only boxes we filled ourselves and nobody touched (`data-applyalter-put`). Anything else it lacks is named under "Still empty" (`lacks`) with a way to add it. An AI answer the form calls
  "too long" loses its last sentences until it fits (`makeItFit`).
- The check before Submit (2026-12-27) = the Form page after a fill (`filledPage` in jobpage.js; applyForm mode `review`): what is still empty and what
  deserves a look are questions answered right there, then "Put these in the form" (`injectAnswers(..., "user")`: may overwrite, and counts as the
  user's own from then on); all else is two folded lines. After Submit = `jobDone` (finish.js), on the job's page. Always read from the page itself every 3 s, never from what we think we wrote. "Take a look" only with a reason
  (`lookAt`: AI wrote it, differs from the profile, form refuses it, cut off, no pay unit, old long answer): never mark ordinary boxes. Nothing of
  it goes to the server; passwords are never read. Test `test/review.test.cjs`.
- Ashby (2026-12-27, 17 live forms with every send blocked; `forms/ashby.html`): the question is the title of its `[data-field-path]` box (`ashbyTitle`);
  yes/no is two buttons (`matesOf`, `isOn`: never read `.checked` or `name` for a group directly); the resume goes in "Resume", never "Autofill from
  resume" at the top (`onlyReads`). Text/WhatsApp consent is the user's. Choices with numbers or cities ("30 days", "Pune") are picked from the profile.
  SmartRecruiters shows a bot check to an automated browser (don't work around it): only checkable in a person's own Chrome. Not checked yet.
- iCIMS, Taleo, SuccessFactors (2026-12-27): the application form is behind an account (seen on Tata Motors, Qatar Airways, Hong Kong's HA), so it is
  NOT checked and the website doesn't name them any more; don't make accounts to look. Seen: their login/register pages (`login` = never filled by
  itself; passwords never), Taleo's ". Required" in labels (`SAID_REQUIRED`), SuccessFactors' job list filter (`inSearch`). iCIMS sites didn't open.
- LinkedIn and Naukri (2026-12-27): never opened by an automated browser or with a login of ours; a real form comes only from a page the user saved.
  LinkedIn = only an open dialog (`noForm`), also inside a web component (`deepAll`, `home(el)` for ids and names, `watchInside` for steps); the page
  behind it is never filled. Naukri asks in a chat that keeps old questions on screen: nothing is filled there yet (`noForm`), and no page may say we
  do. The site's own job search (`inSearch`) is never filled anywhere. `dialog-steps.html`/`dialog-shadow.html` are written from memory, not from LinkedIn.
- New page of the same form: asked once, then `session.follow` fills the next pages by itself (never a sign-in page, never Next/Submit).

## Auto apply: removed (user, 2026-12-27)
- The round that went from job to job by itself is gone everywhere (extension tab, `/auto-apply`, `agent/apply_ready`, `bridge.js`, the admin
  switch): too many jobs don't open a plain form, and it was never wanted that way. "Get this job ready" replaces it. Don't bring it back
  unasked. The code is in git at 692c1f7. An old local database still has empty-use `ar_*` tables; nothing reads them.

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
  The box is on the email step (user, 2026-12-26: for log in too), website + extension, required; log in keeps it ticked once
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

## Look (user, 2027-01-01: one premium look, the Join screen's)
- Text sizes 11, 12, 13, 14, 15, 16, 20, 24, 28, 32, 40, 48, 52; corners 8, 12, 16, 20 or fully round (website + extension; the resume
  preview keeps the PDF's own sizes). One filled button per screen, for the next thing to do; all others are outlined or plain.
  Title first, its small line under it. Numbers that belong together = one band with thin lines, never a row of boxes; no box inside a box.
  `--mint` only where something is really to be collected or noticed, never as the normal background of a tag or card.
- Picked = dark (`--deep`), or the raised part of a grey track for one of a few; tags you can remove, company initials and icon tiles = `surface-2`;
  soft buttons are grey. Missing things are said in words ("Not added"), never a dash. The setup's last step is a plain list (`reviewRows`).
- No bare or half-made pages (user, 2027-01-01). A page between two others (email confirmed, payment closed, old link, page crashed) =
  `ResultCard` in `SmallPage` (`components/ResultCard.tsx`): the title says what happened, one line, ONE real button for the next step; no site menu
  or big footer. Nothing there yet = `EmptyState` (`bare` inside a card): one button, and no zeros, filters or second "Find jobs now" around it
  (Dashboard, Jobs, Tracker). In the extension = `bigMessage` (offline, server busy, `viewError`, empty Tracker) and a real button on an empty Home.
  A payment Razorpay took but we couldn't confirm (`useCheckout().unsure`) never offers to pay again.
- Setup on the website (user, 2027-01-01): form 1160px wide, four boxes a row from `xl`, two on tablets, one on phones, so a laptop hardly scrolls.
  A short step gets three true facts under it (`StepNotes`), only where the window has room. `OnboardingSkeleton` keeps the same width.
- Dark cards (match on the job page, best match, the landing page's end) = `.art-panel`, the same light as `.auth-art`.
- `components/PanelMock.tsx` = the extension's box on the home page and /chrome-extension. It must look like the real panel: change both.
- Extension pictures at 340px: compare before and after when the sizes in ui.css change.

## Theme
- Palettes riso | slate | forest in `frontend/src/app/palettes.css` + `lib/palette.ts` (default from
  `NEXT_PUBLIC_PALETTE`, `.env.example` = slate). Admin choice = setting `brand_palette`; root layout reads it from
  the public bootstrap (refreshed after the save, `siteFetch`); `/api/auth/me` also returns it. No reload button (user said no):
  `applyPalette()` in AccessGate paints it from /me, `broadcastPalette()` on admin save + `ThemeSync` (root layout)
  repaint other open tabs; the extension applies it at start.
- Future (not now): custom brands from one primary colour + automatic contrast, see ROADMAP.md.

## Tests
- LinkedIn, Naukri, Indeed (user, 2027-01-02: "test it yourself"): the `real-site-test` skill replays our page functions on real pages the user recorded (`dist/real-pages`, never in git). "Works on LinkedIn" is only
  said for a page that was replayed; pages written from memory prove nothing.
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
