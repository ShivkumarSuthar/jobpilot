# ApplyAlter: get more interview calls from job applications

A multi-user web app (plus a Chrome extension) for job seekers in India who apply a lot but get few interview calls.
It finds fresh jobs every morning and keeps the ones that match each user's resume, writes tailored resumes, cover
letters and recruiter messages on request, helps users reach recruiters and alumni, and tracks every application.
Free public checkers (ATS, keyword, fake job, LinkedIn/Naukri profile, resume score) bring visitors in.

It runs like a small SaaS for India: the **admin** supplies all API keys (the admin pays the AI bill), and users
pay for AI actions with **Sparks** (called *coins* in the code, API and database), bought once through Razorpay (UPI, cards, netbanking). Nothing renews on its own.
Users cannot add their own keys. The agent **never applies on anyone's behalf**: the extension can fill an
application form, attach the resume and answer questions, but the user checks it and presses Submit.

```
frontend/            Next.js 15 + React 19 + Tailwind 4 web app   (http://localhost:3000)
frontend/extension/  Chrome extension (Manifest V3, a box on the page)
backend/             Python FastAPI + Claude / Gemini              (http://localhost:8000/docs)
```

## How it works

```
 Job sources (shared pool)   Python filter (free)        AI (platform key, coins)        User
 remote boards, Adzuna, ──►  title, city, skills,  ──►   score 0-100 + reasons    ──►  reviews in the web app
 Jooble, Google Jobs,        stack, seniority,           only when the user asks          │
 company career pages,       dedupe per user                                              ▼
 job-alert emails, admin                                         "Create" buttons ──► tailored resume, cover
 posts, jobs users add                                           (only when asked)    letter, mail, notes, prep
```

Searches are free and never run AI. A job gets its AI score when the user asks for it; every AI document is made
only when the user clicks its button.

## Features

| Area | What users get |
|---|---|
| **Jobs** | Search runs (manual and a daily automatic one), filters, quick-view drawer, "New today", "Is it still open?" check, scam / ghost-job warnings (`trust.py`), add any job from a link (`jobpage.py`), import job-alert emails from Naukri, LinkedIn, Indeed (`alerts.py`) |
| **Per job** | AI match score; **Create Job Resume** (whole resume rewritten for the job, edit in place, PDF); **Cover Letter**; **Write Mail** to the recruiter; one-click "resume + mail" bundle |
| **Reach people** | Recruiters and hiring managers at the company (Google results via Serper, LinkedIn is never scraped), alumni and ex-colleagues for a referral, AI LinkedIn connection notes (200 characters) |
| **Interview** | Prep pack (likely questions with STAR outlines, weak spots) and an interactive mock interview with feedback per answer and a final report. **Off by default** (`interview_prep_enabled` in Admin): users see "Coming soon" |
| **Resume** | Free resume checks, AI deep review with one-click fixes, a market score against real recent job posts (`/score`, and a public `/resume-score` page) |
| **Get found** | "Open to work" posts for LinkedIn, X, WhatsApp groups or a recruiter DM, written for the place, audience and reason the user picks (`/share`) |
| **Tracker** | Statuses Shortlisted, Applied, Interview, Offer; notes; follow-up reminders; a results funnel that also compares what was sent through the extension (resume version, cover letter, application system, AI answers) by reply rate |
| **Extension** | A box that opens on any job post (LinkedIn, Indeed, Naukri, career pages): save and score the job, tailor the resume, find recruiters, prep for the interview, with the same account |
| **Apply faster** | The extension fills the job's application form: details from the **Apply profile**, the tailored resume and cover letter as real PDFs, **saved answers** to questions answered before, and **AI answers** to open questions. The job becomes Applied when the page confirms it. See [Filling job applications](#filling-job-applications-extension) |
| **Account** | Coins and history, buy packs, download all data, delete the account, login with Google |

### AI work keeps running in the background

Every AI action that costs coins (scores, tailored resume, cover letter, mail, the resume + mail bundle,
recruiter and alumni searches, LinkedIn notes, interview prep, mock-interview turns, resume review, posts)
runs as a **background task** (`frontend/src/lib/tasks.ts`):

- The user can leave the page while it runs. A toast says *"Still working on your cover letter. Keep using
  the app; we'll let you know when it's ready."*, and a small **Working in the background** card stays in the
  corner with a link back.
- When it finishes, a toast says it is ready, with an **Open** button to the job or page.
- Coming back while it runs shows it still running. Coming back after it finished shows the result.
- The same task can't be started twice at once, so a second click never costs coins twice.
- Reloading or closing the tab while something runs asks first. The server still finishes and saves job
  documents (resume, cover letter, mail, prep pack, mock interview), but the answer to that tab is lost.
- If it fails while the user is elsewhere, an error popup names what wasn't made. A failed AI call gives its
  coins back (backend `coins.refund`).

To add a new AI action, use `useTask(key, { onDone, onError })` in the component and start it with
`task.run(fn, { label, doneMessage, href })`. See the comment at the top of `lib/tasks.ts`.

## Filling job applications (extension)

On a saved job's application form, the extension's **Apply** tab fills it. Free, except AI answers. Code:
`applyForm()` in `frontend/extension/panel.js` (runs inside the page), `backend/agent/apply.py`,
`backend/agent/routes_apply.py`, `backend/agent/pdf.py`.

**How it goes**

1. The user sets up the **Apply profile** once (Settings → Apply profile). It starts pre-filled from the account,
   the resume and the search settings: name, email, phone, address, city, state, PIN, country, current company
   and title, experience, notice period, current and expected CTC, relocation, LinkedIn / GitHub / portfolio,
   degree, college, graduation year.
2. On the form, the panel finds it (in any frame, or inside an Easy Apply dialog) and opens the Apply tab. The
   user picks the resume (tailored for this job, or the main one) and whether to add the cover letter.
3. **Fill this form** fills only empty fields, outlined by where the answer came from:
   - **green:** Apply profile fields, recognised by label, name, placeholder or `autocomplete`;
   - **blue:** saved answers (below);
   - **purple:** AI answers, only after the user presses **Write N answers with AI**.

   The resume and the cover letter go into the upload fields as PDF files. A cover letter can also be pasted
   into a cover-letter box.
4. The panel lists what is left: questions to write (with the AI button), choice questions, and required fields
   still empty. Each new step of a multi-step form is filled as it opens. The user presses Next and Submit.
5. When the page confirms the application ("Thank you for applying", "Your application was sent"), the job
   becomes **Applied**, with Undo. If the page doesn't say clearly, the panel asks "Did your application go
   through?". The answers the user typed are then saved for next time.

**What it never does:** submit, press Next, create accounts or fill passwords, or answer personal questions
(gender, caste or category, disability, date of birth, religion, nationality, ID numbers, consent and legal
declarations). "How many years of experience with React?" is not filled with total experience.

| Part | Details |
|---|---|
| Resume and cover letter PDFs | Made on the server with fpdf2, HarfBuzz text shaping and embedded Noto fonts (`backend/agent/fonts`, SIL OFL): ₹, accents and Devanagari print as written, links are clickable, and the text is real text that ATS software reads. File names like `Asha_Rao_Resume_Acme_Corp.pdf` |
| Saved answers | Answers to other questions, saved when a form is submitted (table `saved_answers`). Matched by the normalised question (same wording, or 80% of the same words). A choice question only takes an answer that is one of its options. An answer that names the company is used for that company only. Phone numbers, emails and ID numbers are never saved. Users can see, edit and delete them, or turn saving off, in Settings → Apply profile |
| AI answers | Open questions only (text boxes), at most 8 per call, written from the resume, the job post and the Apply profile (not CTC). Questions that need facts the AI doesn't have (salary, visa, joining date) come back empty for the user. **1 coin per answer written**; empty ones cost nothing |
| Application forms | Greenhouse, Lever, Ashby, Recruitee and most career pages (native fields); LinkedIn Easy Apply and Indeed (dialogs, multi-step); Workday, SuccessFactors, iCIMS, Taleo (custom dropdowns and search boxes are opened and the option is clicked; with a separate country-code field the phone goes in without +91). An apply page on another site, opened within 45 minutes of a saved job, is offered for that job ("Not this job" to refuse) |
| What was sent | Every filled form is recorded (table `applications`): the exact resume and cover letter content, the site and its application system, how many answers came from the profile, saved answers and AI, and when it was submitted. Job page → **What you sent** downloads the exact PDFs |
| Results report | Dashboard → results compares reply and interview rates by the resume sent (tailored, or each version of the main resume), cover letter or not, application system (Workday, Greenhouse, LinkedIn...), and AI answers or not |

API (all under the user's login): `GET/PUT /api/apply/profile`, `POST /api/jobs/{id}/apply/fill`,
`POST /api/jobs/{id}/apply/match`, `POST /api/jobs/{id}/apply/ai-answers`, `POST /api/jobs/{id}/apply/remember`,
`POST /api/jobs/{id}/applications/{app}/filled` and `/submitted`, `GET /api/jobs/{id}/applications`, `.../file`,
`.../cover-letter`, `GET/PATCH/DELETE /api/apply/answers`, `PUT /api/apply/remember`.

## Chrome extension

The extension lives in `frontend/extension` (Manifest V3, a box on the page, version in `manifest.json`). Details:
`frontend/extension/README.md`.

- **Users** download it from the site (`/extension/download` zips the folder with the site's address), unzip it,
  open `chrome://extensions`, turn on Developer mode and press **Load unpacked**. Chrome 120+ (Edge and Brave
  work too).
- **Developing:** load `frontend/extension` directly. It talks to `http://localhost:3000`; the panel's gear icon
  changes the address. After editing `panel.js`, press reload on `chrome://extensions` and reopen the panel.
- **Chrome Web Store:** bump `version` in `manifest.json`, then `npm run build:extension` writes the store zip
  to `dist/`.
- The panel uses the site's login cookie: log in on the site once.

## Sparks (coins) and payments

Users see **Sparks**; the code, API, database and event names still say *coins* (`coins.UNIT` / `lib/sparks.ts`
hold the display name). All rules live in `backend/agent/coins.py`. Payments are in `backend/agent/billing.py`. The admin can change
rates, packs and expiry under **Admin → Coins & Payments** without a deploy.

| AI action | Coins (default) |
|---|---|
| AI match score, recruiter mail, LinkedIn note, open-to-work post, one AI answer on an application form | 1 |
| Cover letter, resume review | 2 |
| Tailored resume, application kit, interview prep, recruiter search, alumni search | 3 |
| Mock interview (up to 15 answers) | 8 |

| Pack | Price | Coins |
|---|---|---|
| Starter | ₹99 | 450 |
| Popular | ₹199 | 1,000 |
| Pro | ₹499 | 2,700 |

- **Welcome Sparks:** 100, given once the email is confirmed. By default welcome and bought Sparks never expire
  (`signup_days` / `purchase_days` = 0; the admin can set days). Admin-given ones last the days the admin picks.
  Spending uses the ones that expire first.
- **Daily Sparks:** +5 to collect each weekday (Mon–Fri, India time; nothing on weekends), valid 7 days, plus a +10
  bonus for 5 weekdays in a row. A weekend doesn't break the streak. On by default (Admin → Coins & Payments).
- **Not enough coins:** the API answers `402`, and the web app opens the coin-pack popup.
- **Failed AI call:** the coins come back automatically.
- **Refunds:** packs are **not refundable**, except a failed or double charge (shown on `/refund-policy` and at
  checkout). `coins.REFUND_HOURS` / `REFUND_MAX_USE` are the old rule, no longer shown.
- **Reporting a real problem** ("Report this problem" on an error) can earn 10 bonus coins, at most once a day.
- **Payment flow:** the server creates a Razorpay order (the price comes from the server, never from the browser).
  After Checkout, the signature is verified. The `order.paid` / `payment.captured` webhook adds the coins too, so
  closing the tab right after paying still works. Each payment activates once.
- Admins pay with coins like users, so the numbers stay real. An admin can give themself coins in Admin → Users.
- Coin sales are off until the admin turns on **Sell coins** (`billing_enabled`) and adds the Razorpay keys.

## Accounts and admin

- Sign up with name, email and password at `/signup`, or with Google (when the
  admin set it up). Each user has their own resume, settings, jobs and tracker.
- **Admins are chosen, never automatic.** Put your email in `ADMIN_EMAILS` and sign up with it, or run
  `npm run admin -- add you@example.com` (`npm run admin:prod` for the live database). Admins can promote others.
- The **Admin** page (`/admin`) has these sections:
  - **Revenue:** sales, refunds, Razorpay fees, AI cost, profit, what sold, and a 30-day chart.
  - **Users:** search and filters. A detail panel to give coins, confirm an email, send a password reset,
    disable or delete a user.
  - **Coins & Payments:** rates, packs, expiry, payments, and marking a payment refunded.
  - **AI & Job sources:** platform keys (Claude or Gemini, Adzuna, Jooble, JSearch, Serper), the AI models for
    scoring and writing, limits, source health and quotas. AI keys are checked with a free call before saving.
  - **Email & site:** the Resend and Brevo senders and keys, the support reply-to, the site address, operator
    details for the legal pages, and job-alert forwarding.
  - **Announce:** an in-app banner and/or an email to all, free or paying users.
  - **Ops & Health:** errors users hit (also emailed to the admin), job reports, jobs the admin posts for users,
    and **Run now** for the daily search.
  - **Audit log:** every admin action.
- Every key and secret set in the admin panel is stored encrypted. All AI and job-source calls use these platform keys.

## Daily automatic search

Every day at the admin's chosen hour (default 6:00 AM, India time) the server runs a search for every active
user and emails each one their good new matches. This run is free: it never runs AI.

- Users turn it (and the email) on or off in **Settings → Daily search**.
- Accounts unused for 14 days are skipped until the user logs in again.
- If the server starts after the hour and today's search hasn't run, it runs right away. With several server
  processes, only one runs it.
- On hosts that sleep (Render free plan), set `CRON_SECRET` and have an outside cron call
  `POST /api/cron/daily` with the header `X-Cron-Secret`. This runs the daily search and the reminder emails.

## Email: password reset and verification

- **Forgot password** emails a one-time link, valid 1 hour. Resetting logs the account out on every other device.
- New users get a **confirmation link**, valid 48 hours. Until they confirm, they get no welcome coins and can't
  use AI, so throwaway sign-ups can't spend your credit. Accounts in `ADMIN_EMAILS` are confirmed automatically.
- Email goes out on **two channels that never stand in for each other** (`agent/mailer.py`):

  | Channel | Provider | Sender | Emails |
  |---|---|---|---|
  | Account | Resend | `no-reply@…` (no Reply-To) | Sign-up confirmation, password reset, error alerts to admins |
  | General | Brevo | `hello@…`, Reply-To the support inbox | Daily job emails, coin-expiry reminders, announcements, Contact-page messages |

  If Resend fails, the email is not sent through Brevo (and the other way round); the failure is logged. Email
  verification is enforced only when the account channel (Resend) works, so a Brevo key alone never locks users
  out. An SMTP host, if set, is used only by a channel that has no API key (older setups).
- **Daily limits and the queue** (table `email_queue`): general emails wait in a queue and go out within the Brevo
  limit set under Email & site (free plan: 300 a day; the providers' day starts at midnight UTC). Contact messages
  and coin reminders go first, announcements last; what doesn't fit goes the next day, unless it expires first
  (a daily job email after 20 hours, an announcement after 7 days). Account emails are sent at once and only
  counted against the Resend limit (free: 100), with a warning at 80%. A provider error that means the email
  wasn't taken (no connection, 5xx, 429) is retried up to 3 times; nothing is ever sent twice. Account emails are
  recorded without their body (it holds a one-time link), and every body is cleared once an email is done.
- **Admin → Email & site** shows, per provider, today's sent / limit, waiting, failed and expired emails and the
  latest failures; Ops & Health shows the same in short.
- Every email has a plain-text and an **HTML version** (one layout, readable on phones, a button for the main
  link). Job emails and announcements carry a **one-click unsubscribe** (List-Unsubscribe headers) and a link to
  `/unsubscribe`; it turns off Settings → Daily search → email.
- The **Contact page form** sends the message to the support inbox through Brevo, with Reply-To set to the visitor
  (3 messages per visitor per hour, 100 a day in all, a hidden field against bots). It shows only when Brevo is
  set up.
- Set it up under **Admin → Email & site** and press each channel's **Send me a test email**. With no provider,
  emails are printed in the server log on a local machine (never on a public https site) and verification is not
  enforced. DNS for both providers: [DEPLOY.md](DEPLOY.md#email-resend-and-brevo).

## Job sources

| Source | Covers | Key |
|---|---|---|
| Remotive, RemoteOK, Jobicy, Himalayas, We Work Remotely | Remote jobs (filtered to worldwide / India / Asia / APAC) | none |
| Arbeitnow | Mostly Europe (off by default) | none |
| Adzuna | Jobs in Indian cities | free key |
| Jooble | Aggregator, Indian cities | free key (request at jooble.org/api/about) |
| JSearch (Google for Jobs) | LinkedIn, Indeed, Glassdoor and other job sites indexed by Google | paid (RapidAPI); capped at 6 searches per run, cached 24h |
| Careerjet | Job search engine, Indian cities | free partner key (careerjet.co.in/partners) |
| Hacker News "Who is hiring" | The monthly thread: posts naming a place in India, or remote work open worldwide | none |
| **Company catalog**: Greenhouse, Lever, Ashby, Recruitee, SmartRecruiters, Workable boards, Zoho Recruit career sites, and companies' own careers pages | Companies hiring in India, read once a day for all users (Admin → Ops & Health → Company catalog). Careers pages are read from the schema.org JobPosting data they publish (only where it's in the page itself), honouring robots.txt | none |
| The user's own companies | Any company on the same systems, or a careers page link (Settings → Job Search → Company career pages) | none |
| Job-alert emails | Alerts users forward from Naukri, LinkedIn, Indeed | inbound email setup (DEPLOY.md) |
| Admin posts | Openings the admin posts for matching users (Admin → Ops) | none |
| Serper.dev | Recruiter and alumni search (Google results), not jobs | paid key |

**Shared job pool:** each search (for example "react" in "Pune", or one company's board) is fetched once and
cached (12h, or 24h for paid sources), then reused by every user. API cost stays flat as users grow. Filtering,
deduping and scoring still happen per user.

**Company catalog** (`agent/catalog.py`): the daily pass first reads every company in the catalog (oldest read
first, within a 20-minute budget, so a big catalog is covered over a few days). A user's run doesn't call those
boards: it asks the pool, in SQL, for catalog jobs whose title or keywords fit and that are in India, the user's
cities or remote. Admins add a company by pasting its careers link; the system is recognised from the link and the
board is read once at once. `agent/known_boards.json` is a list of more boards that had jobs open to India when
checked; Admin → Jobs → Catalog adds them a few at a time ("Add 50 checked companies"), never by itself. From these
only jobs someone in India could take are stored (in India, or remote and not limited to another country). The board
addresses come from the [LastRound AI ATS Company Directory](https://datahub.io/lastroundai-hiring-data/lastroundai-hiring-data/ats-directory)
(CC BY 4.0); the Zoho Recruit sites were found through Common Crawl. **Never read:** LinkedIn, Naukri, Indeed, Foundit, Glassdoor and other portals whose
terms forbid it (their jobs arrive through Google Jobs, forwarded alert emails and the extension), and Workday
sites, which rate-limit automated clients. Every request identifies itself as ApplyAlter; nothing is disguised.

## Security

| What | How |
|---|---|
| Passwords | bcrypt hash, never stored in plain text |
| Login session | Signed JWT in an `httpOnly`, `SameSite=Lax` cookie (7 days). Secure on HTTPS |
| Brute force | 5 failed logins per email + IP, then a 15-minute lockout |
| API keys | Encrypted at rest (Fernet). The API only returns a masked preview like `sk-ant-…3456` |
| Data isolation | Every query is filtered by the logged-in user. Covered by tests |
| One browser, one account | Every answer carries its account (`X-Account`). A tab that sees another account reloads instead of mixing data |
| Payments | Prices from the server only, Razorpay signatures checked, webhook signed |
| Application forms | The extension fills a form only when the user presses Fill, never submits it, and never reads or fills passwords or personal questions. Saved answers skip phone numbers, emails and ID numbers |
| Server secret | `APP_SECRET` env var, or auto-generated `backend/data/secret.key`. Back it up: if it changes, users are logged out and saved keys must be re-entered |

## Keeping the cost low

| Control | Where | Effect |
|---|---|---|
| Searches never run AI | `pipeline.py`, `scheduler.py` | Search all you like, at no AI cost |
| Shared job pool | `jobpool.py` | Each search fetched once for all users |
| Coins per AI action | `coins.py` | Every AI call is paid for. Default rates are about 2-3x the AI cost on Claude Haiku 5.5 |
| Daily platform budget | Admin → AI & Job sources | Caps total AI spend per day |
| Free Python pre-filter | Settings → What to search | Drops most jobs before AI sees them |
| Never score a job twice | per-user `job_key` | Re-runs only pay for new jobs |
| Saved results are free | recruiter / alumni searches | A company is searched once (cached 14 days) |
| Prompt caching of the resume | `llm.py` | Repeated resume text billed at ~10% when cached |
| Model choice | Admin → AI & Job sources | Haiku 5.5 is far cheaper than Opus 5.5 |

## Quick start

**Easiest:** double-click `start.bat` (Windows) or run `./start.sh` (Linux/macOS). It installs everything on
first run, starts the backend and frontend together, and opens http://localhost:3000.

**From a terminal** (project root, any OS, needs Python 3.10+, Node 20+ and Docker for the database):

```bash
npm run setup     # first time only: creates backend/.venv, installs Python + Node packages
npm run db        # starts the local Postgres (docker-compose.dev.yml, port 5433); it keeps running
npm run dev       # backend (port 8000) + frontend (port 3000) together
```

The app uses only Postgres, in development too. `npm run db` gives you two databases on `localhost:5433`
(user and password `applyalter`): `applyalter` for the app (`backend/.env.development` points at it) and
`applyalter_test` for the tests. Their data stays in a Docker volume until you remove it. Without Docker, any
Postgres 14+ works: set `DATABASE_URL` in `backend/.env.development` to it.

Open http://localhost:3000 and create an account (use an `ADMIN_EMAILS` address to be admin). Add platform keys
under **Admin**, then upload your resume. Press `Ctrl+C` once to stop both servers.

| Command | What it does |
|---|---|
| `npm run db` / `npm run db:stop` | Start / stop the local Postgres (Docker) |
| `npm run db:psql` | A `psql` prompt on the local app database |
| `npm run dev` | Backend + frontend together, development settings (the local Postgres) |
| `npm run dev:prod` | The same against the live settings (`backend/.env.production`) |
| `npm run dev:api` / `npm run dev:web` | Only one of them |
| `npm run dev:api:watch` | Backend with auto-reload while editing Python |
| `npm test` | Backend tests + frontend lint |
| `npm run admin -- add you@x.com` | Make an account admin (`admin:prod` for the live database) |
| `npm run agent -- --email you@x.com run` | CLI run for an existing account |
| `npm run backup` | A checked `pg_dump` of the database to `backend/data/backups/` (needs `pg_dump`) |
| `npm run build:extension` | Chrome Web Store zip of the extension, in `dist/` |

`npm run dev` checks that ports 3000 and 8000 are free first (`scripts/check-ports.mjs`). All Python commands go
through `scripts/py.mjs`, which uses `backend/.venv`.

## Server configuration

**Every key and secret is set in the admin panel** and stored encrypted. This covers the AI keys, job-source
keys, Razorpay keys and webhook secret, SMTP email, the site address, OAuth apps and job-alert forwarding.

Settings files (`backend/agent/__init__.py`):

| File | Used by |
|---|---|
| `backend/.env.development` | `npm run dev` (default): the local Postgres from `npm run db`, test data |
| `backend/.env.production` | `npm run dev:prod`, `npm run admin:prod`: the live database |
| `backend/.env` | Read after the chosen file, for settings both share. Never overrides it |

On a host such as Render there are no files: its dashboard sets the variables, and those always win.

| Variable | Default | Purpose |
|---|---|---|
| `APPLYALTER_ENV` | `development` | Which settings file to load (`production` on the live server) |
| `ADMIN_EMAILS` | empty | Accounts that become admin when they sign up |
| `APP_SECRET` | auto-generated in `data/secret.key` | Signs logins and encrypts saved keys. Back it up |
| `DATABASE_URL` | required | The Postgres database. The API doesn't start without it |
| `APPLYALTER_DATA_DIR` | `backend/data` | Where `secret.key` and local backups live (`JOBPILOT_DATA_DIR` still works) |
| `APPLYALTER_SCHEDULER` | `on` | `off` disables the daily search in this process (`JOBPILOT_SCHEDULER` still works) |
| `CRON_SECRET` | empty (off) | Enables `POST /api/cron/daily` for an outside cron |
| `PROXY_HOPS` | `1` | Proxies in front of the API that add `X-Forwarded-For` (`2` for Vercel → Render) |

Older setups with `PLATFORM_*`, `SMTP_*`, `APP_URL`, `COOKIE_SECURE`, `RAZORPAY_WEBHOOK_SECRET` or
`INBOUND_EMAIL_*` in `.env` keep working; a value saved in the admin panel wins. Login cookies are secure when
the site address is `https://`.

## Tests

```bash
npm run db                            # the tests need the local Postgres (its applyalter_test database)
npm test                              # backend pytest (about 740 tests) + frontend lint
cd frontend && npx tsc --noEmit       # type check
cd frontend && npm run build          # production build
```

Backend tests run on Postgres, like production: by default on `applyalter_test` from `npm run db`, or on the
database in `APPLYALTER_TEST_DATABASE_URL`. That database is emptied before each test, so never point it at one
with data. The tests never read `DATABASE_URL`, so they can't touch the app's database. Backup tests also need
`pg_dump` and `pg_restore` on the machine; they are skipped without them. The extension's form filling (`applyForm`) has one
automated test (`cd frontend && npm run test:autofill`, saved job forms in jsdom); still check it on real
application forms after changing it.

On GitHub, `.github/workflows/ci.yml` runs the backend tests (Postgres service), `tsc`, ESLint and the extension's
form-fill test on every pull request and push to `main`; the Oracle deploy waits for it to pass.

## Where the data lives

Everything is in one Postgres database (`DATABASE_URL`). The schema is in
`backend/agent/db.py`; new columns are added on startup (`_migrate`). A user's rows are deleted with the
account; the shared caches and platform settings belong to no user.

| Tables | What |
|---|---|
| `users`, `user_settings` | Accounts, search settings, the resume text |
| `jobs` | Each user's jobs, scores, status dates and AI documents (tailored resume, cover letter, mail, prep, mock interviews) |
| `coin_lots`, `coin_ledger`, `payments` | Coins by expiry, every spend and refund, Razorpay orders |
| `apply_profiles`, `saved_answers`, `applications` | Apply profile, saved answers, forms filled by the extension |
| `run_state` | Each user's last search run, so it survives a restart |
| `daily_runs` | Each user's daily search today: booked/ran/skipped (and why), new jobs, emailed; marks the in-app daily list |
| `phone_otps` | SMS codes for the mobile number check (only an HMAC of each code) |
| `resume_scores`, `alert_inbox`, `job_reports`, `auth_tokens` | Market scores, imported job-alert emails, scam reports, login / reset / verify tokens |
| `usage`, `app_errors`, `admin_audit`, `app_settings` | AI cost per call, errors for the admin, admin actions, platform settings |
| `job_pool`, `fetch_cache`, `people_cache`, `source_usage`, `curated_jobs` | Shared: fetched jobs and searches reused by everyone, recruiter search results, API quota use, jobs the admin posted |
| `passes`, `pass_packs` | From the old plans, before coins; kept for old payments |

Users download everything about them as JSON, and delete their account, under **Account → Your data**.

## Project layout

```
backend/
  agent/
    api.py               FastAPI routes for the web app: auth, jobs, AI documents, runs, settings
    admin_api.py         admin routes facade: re-exports the admin/ package (keys, settings, users, coins, revenue, ops)
    admin/               the admin routes by area (overview, users, money, jobs, contact, ops, settings), under /api/admin
    routes_public.py     legal info, data export, funnel, source status, health
    deps.py              login / admin checks shared by the routes
    account.py           signup/login, roles, per-user settings
    activity.py          what signed-in people do (actions, screens, visits, active minutes) for Admin -> Users
    oauth.py             login with Google (GitHub/LinkedIn removed 2026-12-24)
    email_check.py       is a sign-up email reachable: domain exists (DNS), "did you mean gmail.com?"
    sms_otp.py           mobile number check: 6-digit SMS code via MSG91 (the sign-up gate once set up)
    geo.py               country / state / city from the IP, offline (DB-IP Lite); the IP is never stored
    security.py          password hashing, JWT sessions, key encryption
    coins.py             coin rates, packs, lots, spending, refunds (the one place for these rules)
    billing.py           Razorpay orders, payment verification, webhook
    platform_settings.py platform keys, limits, models, switches
    providers.py         AI provider and models for a user
    llm.py, gemini.py    Claude and Gemini clients with cost tracking
    pipeline.py          one run: fetch -> filter -> dedupe -> (score) -> report
    sources.py           all job sources, split into cacheable searches; recognising careers links
    catalog.py           the shared company catalog: daily sweep, admin list, finding catalog jobs for a run
    jobpool.py           shared job pool / cache across users
    prefilter.py, skills.py, dedupe.py   free filtering, skills dictionary, duplicates
    scorer.py            AI fit score (structured JSON)
    writer.py            AI tailored resume, cover letter, mail, application kit
    resume.py, resume_check.py, market.py, personalize.py   resume text, checks, market score, starter settings
    roles.py                            skills -> job titles of that work, title words, one search per spelling
    people.py            recruiter and alumni search (Serper)
    interview.py         interview prompts (prep pack and mock interview run through api.py)
    social.py            open-to-work posts
    apply.py             Apply profile, saved answers (matching), the record of filled forms, application systems
    routes_apply.py      routes for the extension's form filling, incl. AI answers
    dashboard.py         the dashboard's job cards in one small answer (GET /api/dashboard)
    routes_tools.py      free tool pages (keyword, fake job, ATS, profile checker): teaser for visitors, full when logged in
    bullet_check.py, length_check.py   free resume bullet checker and resume length checker, plain Python
    profile_check.py     free LinkedIn / Naukri profile checker (4 gates), plain Python
    profile_audit.py, routes_profile.py   Get found: how findable a portal profile is, plus the AI headline/summary rewrite
    profile_setup.py                      the complete setup of LinkedIn, Naukri and Indeed: the answers only the person has, and what each profile still lacks
    freshness.py         when the user last updated each job-portal profile (Naukri ranks fresh profiles higher)
    talent.py, routes_talent.py   opt-in public talent page (/talent/<slug>) and its contact relay
    seo_jobs.py          public job-market pages (/jobs-in/<city>/<role>, /resume-keywords) from the shared job pool
    cms_seo.py, seo_routes.py   CMS pages, header navigation, redirects, sitemap/robots, SEO audit, and their routes
    cms_blog.py          blog and news CMS: posts, media in Postgres, SEO audit, AI topic studio
    blog_ai.py, blog_drafts.py   Gemini blog drafts and hand-written posts, saved as drafts for the admin to publish
    cms_guides_seed.py   seeds the core job-seeker guides once (python -m agent.cms_guides_seed)
    htmlsafe.py          cleans admin-written HTML (blog, CMS pages) before every visitor sees it
    integrations.py      PageSpeed Insights, GA4 Data API and Search Console for the admin
    pdf.py               resume and cover-letter PDFs (fpdf2 + HarfBuzz): ₹, Hindi and links work; ATS-readable text
    pdf_style.py         "My design" from a PDF upload: reads its fonts, sizes, margins and headings for pdf.py to copy
    docx_fill.py         "My design" from a Word upload: tailored words written into their .docx, printed by LibreOffice
    resume_builder.py    master resume builder helpers: validation, plain-text sync, starter template, text import
    resume_rules.py      the resume rulebook checked in code (claims under their job, years add up, fits), no AI
    requirements.py      tailoring step 1: the job post split into requirements, each with the resume's evidence
    versions.py          every tailored resume is a version; finds the closest one to reuse or adapt for a new job
    search_titles.py     the job titles a user's portal searches use (one small AI call per profile, kept per user)
    memo.py              remembers answers worked out from a post's text (skills, scam signs), keyed by its hash
    fonts/               Noto Sans + Noto Sans Devanagari, embedded in the PDFs (SIL Open Font License, OFL.txt)
    trust.py, liveness.py   scam / ghost-job checks, "still open?" check
    alerts.py, jobpage.py, curated.py   job-alert emails, add a job from a link, admin-posted jobs
    followup.py, funnel.py   follow-up reminders, results funnel (incl. what was sent through the extension)
    runs.py, scheduler.py    one run at a time per user (status kept in run_state), daily automatic search
    mailer.py            email: Resend (account emails) and Brevo (general), logged locally when not set
    errors.py            errors users hit, for the admin
    autofix.py           a new error -> GitHub issue labelled auto-fix, which .github/workflows/autofix.yml turns into a PR
    notify.py            the bell: short, actionable notices per user (and admins), one per key, pruned after 30 days
    auto_emails.py       admin-written automatic emails (who, when, text) sent by the scheduler to people who said yes
    email_templates.py   the HTML shell of every outgoing email (logo, brand colours, dark hero, blocks)
    mail_send.py, routes_mail.py   send the recruiter mail from the user's own Gmail (gmail.send only) with the resume
    contact_email.py     verified work emails for recruiters people.py found (never guessed)
    feedback.py          asks for feedback after a real result; shown on the site only with permission + admin approval
    outreach.py          LinkedIn follow-ups: who was asked to connect, per job, how far each one is, when to remind
    referral.py          invite a friend: referral codes and the sparks both get once the friend is verified
    claude_bill.py       Claude's real bill from Anthropic's cost API, next to our own per-call cost
    db.py, pg.py         schema and user-scoped queries; the Postgres connection pool and SQL translation
    backup.py, admin_cli.py   database backups, admin from the command line
    config.py, paths.py  settings validation and defaults, file locations
  default_config.yaml    starting settings for new users
  main.py                CLI
  tests/
frontend/
  src/app/(auth)/        login, signup, forgot-password, reset-password, verify-email
  src/app/(app)/         dashboard, jobs, jobs/[id], tracker, score, share, portals, guide, settings, account, admin
  src/app/               landing page, public resume-score, legal pages, extension download, sitemap
  src/components/        UI building blocks (admin/ for the admin sections)
  src/lib/api.ts         typed API client (friendly errors, coins events, one account per browser)
  src/lib/tasks.ts       background AI tasks (see "AI work keeps running in the background")
  src/middleware.ts      sends logged-out visitors to /login
  extension/             Chrome extension (box.js: the box on the page, panel.js: what is in it, extractFromPage and applyForm run in the job tab)
scripts/                 setup, port check, Python launcher, extension build
deploy/, docker-compose.yml   hosting (render.yaml: legacy, unused)
.github/workflows/       ci.yml (tests on every PR / push), deploy-oracle.yml (deploys after CI passes), autofix.yml
```

## Deploying for other people

Two ready setups:

- **One server with Docker: [DEPLOY.md](DEPLOY.md).** Docker Compose with Postgres, automatic HTTPS (Caddy) and
  daily `pg_dump` backups, one command on a fresh server.
- **Render + Vercel + Neon (legacy, not used any more; the live setup is Oracle + Vercel, DEPLOY.md section C):
  `render.yaml`, step by step in [DEPLOY.md](DEPLOY.md#b-render--vercel--neon).** The
  API runs on Render (Docker, Singapore), the web app on Vercel (`BACKEND_URL`, `NEXT_PUBLIC_SITE_URL`), and the
  database on Neon Postgres. On Render set `DATABASE_URL`, `ADMIN_EMAILS` and `APP_URL`; `APP_SECRET` and
  `CRON_SECRET` are generated. Point an outside cron at `/api/cron/daily` every 15 minutes, because the free plan
  sleeps.

Checklist before real users sign up:

1. **HTTPS in front.** Put Caddy or nginx in front of the Next.js server. It must add the visitor's address to
   `X-Forwarded-For`, so login rate limits work per visitor (Caddy does by default; nginx:
   `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`). The backend (port 8000) should only listen
   on localhost. It trusts `X-Forwarded-For` only from local / private addresses (see `PROXY_HOPS`).
2. **A fixed `APP_SECRET`**, for example from
   `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Keep a copy somewhere safe: without it, saved
   keys can't be decrypted and everyone is logged out.
3. **Admin → Email & site:** the site address `https://your-domain`, the Resend and Brevo keys and senders, and a
   test email on each channel.
4. **One backend process** (the Dockerfile runs uvicorn with `--workers 1`). Run progress lives in that process
   and is also saved in the database (`run_state`, `agent/runs.py`): the last run still shows after a restart, and
   a search that died with the server (redeploy, a free host going to sleep) shows as stopped with a "run it again"
   message instead of spinning forever. Fine for hundreds of users; beyond that, a bigger machine first.
5. **Keep the data.** The API never starts without `DATABASE_URL`. With the data folder in `/tmp` (as on Render's
   free plan), the live server (`APPLYALTER_ENV=production`) also refuses to start without `APP_SECRET`, because
   a restart would wipe `secret.key`. Elsewhere it only warns.
6. **Daily backups.** Docker Compose runs them for you (the `backup` service). Neon keeps its own restore history;
   for your own copies, from any machine with the Postgres client tools:

   ```bash
   npm run backup                                    # pg_dump -> backend/data/backups/, checked, keeps 14 days
   # cron, every night at 02:30, keep 14 days, copy to another disk:
   30 2 * * * cd /path/to/applyalter/backend && .venv/bin/python -m agent.backup --dest /mnt/backups/applyalter --keep 14
   # restore: pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" app-YYYYmmdd-HHMMSS.dump
   ```

   Store `APP_SECRET` separately from the backups.
7. **Admin panel:** add the platform keys, add the Razorpay keys and webhook secret, turn on coin sales, and fill
   in the operator name, address and privacy contact email (shown on `/privacy`, `/terms` and `/refund-policy`).
8. **A spend limit** in the Anthropic Console / Google AI Studio, plus the daily platform budget in the admin panel.

Users can download all their data and delete their account in **Account → Your data**. The Privacy Policy
(`frontend/src/app/privacy/page.tsx`) describes what the code and the extension store and send; update it when
that changes.
