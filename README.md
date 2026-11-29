# ApplyAlter: AI Job Search Agent

A multi-user web app with an AI agent that finds jobs, filters and ranks them against each user's
resume, writes tailored cover letters on request, and tracks applications.
It runs like a small SaaS: the **admin** supplies all API keys (the admin pays), and users buy short passes
(Base, Max, Max Sprint) for more AI. Rules and prices: `backend/agent/plans.py`.
Users cannot add their own keys.

```
frontend/  Next.js 15 + React 19 + Tailwind web app   (http://localhost:3000)
backend/   Python FastAPI + Claude API agent           (http://localhost:8000/docs)
```

## How it works

```
 Job sources (shared pool)  Python filter (free)        AI (platform key)           User
 remote boards, Adzuna,──►  title, city, skills   ──►   score 0-100 + reason   ──►  reviews in web app
 Jooble, Google Jobs,       dedupe per user             top N only per run           │
 company career pages                                                                ▼
                                                  "Generate with AI" ──► resume points, cover
                                                  (only when asked)      letter, HR message
```

The agent never applies on anyone's behalf. Users click the company link and apply themselves.

## Accounts, admin and API keys

- Sign up with name, email and password at `/signup`. Each user has their own resume, settings, jobs and tracker.
- **Admins are chosen, never automatic.** Put your email in `ADMIN_EMAILS` (backend/.env.development locally, the host's settings live) and sign up with it,
  or run `npm run admin -- add you@example.com`. Admins can promote others on the Admin page.
  The admin sees an **Admin** page with: **Revenue** (sales, refunds, Razorpay fees, AI cost, profit, what sold,
    free-to-paid and renewal rates, a 30-day chart), **Users** (search, filters, a detail panel to give, extend or end a
    pass, confirm an email, send a password reset, disable or delete), **Plans & Payments** (edit every plan's price,
    days and limits, and the add-on packs), **Announce** (an in-app banner and/or email), and an **Audit log** of every
    admin action. It also has:
  - **Platform API keys** shared by all users: Claude or Gemini (AI), Adzuna and Jooble (city jobs),
    JSearch (Google Jobs). AI keys are verified with a free call before saving.
  - **Platform settings**: signups open or closed, AI model for scoring and for cover letters,
    max jobs scored per run, and the switch to sell plans.
  - **Users**: usage today, AI cost this month, per-user limits, make admin, disable.
- All AI and job-source calls use the **platform keys**. Users have no API-key settings.
- **Plans** (one UPI payment, no auto-renewal): Free (1 AI score a day, 1 application, top 20 jobs a day),
  Base ₹199 / 7 days, Max ₹349 / 7 days, Max Sprint ₹599 / 14 days, and Max 30 days ₹999 after 2 passes.
  Searches are free and never run AI; a job gets its AI score when the user asks for it. Admins are never limited.
  Users get an email about 2 days before a pass ends and when it has ended (not if they already bought the next one).

## Applying to a job: resume, cover letter, mail

On each job's page, next to **Apply now**:
- **Create Job Resume**: the AI rewrites the whole resume for this job (summary, skill order, every
  bullet) using only facts from the user's resume. Edit any line in place, then **Download PDF**.
  It also lists the job keywords it used and what the job asks for that the resume doesn't show.
- **Create Cover Letter**: a letter for this company and role. Edit, copy, or download as PDF.
- **Write Mail**: subject and message for the recruiter. Edit, copy, or **Open in email app**.

Each is one AI call, created only when the user clicks, and saved with the job. They share the
daily AI-document allowance with the full application kit. The agent never applies on its own.

## Daily automatic search

Every day at the admin's chosen hour (default 6:00 AM, India time) the server runs the agent for
every active user, one after another, and emails each user their good new matches.
- Users switch it (and the email) on or off in **Settings → Daily search**.
- Accounts unused for 14 days are skipped until the user logs in again, so idle accounts cost nothing.
- AI scoring is used when the user's AI is available and within the daily limit; otherwise the run
  still fetches and filters jobs for free.
- If the server starts after the hour and today's search hasn't run, it runs right away. With several
  server processes, only one runs it. The admin can also press **Run now**.

## Email: password reset and verification

- **Forgot password** on the login page emails a one-time link (valid 1 hour). Resetting logs the
  account out on every other device.
- New users get a **confirmation link** (valid 48 hours). Until confirmed they cannot use the
  platform's AI key, so throwaway sign-ups can't spend your credit. Accounts that existed before
  this feature count as confirmed; accounts listed in `ADMIN_EMAILS` are confirmed automatically.
- Set up email under **Admin → Email & site** (SMTP host, port, user, password, from address, site address) and
  press **Send me a test email**. Without SMTP, emails are printed in the server log
  and verification is not enforced.

## Job sources

| Source | Covers | Key |
|---|---|---|
| Remotive, RemoteOK, Jobicy, Himalayas, We Work Remotely | Remote jobs (filtered to worldwide / India / Asia / APAC) | none |
| Arbeitnow | Mostly Europe (off by default) | none |
| Adzuna | Jobs in Indian cities | free key |
| Jooble | Aggregator, Indian cities | free key (request at jooble.org/api/about) |
| JSearch (Google for Jobs) | LinkedIn, Indeed, Glassdoor and other public job sites indexed by Google | paid (RapidAPI); capped at 6 searches per run, cached 24h |
| Greenhouse, Lever, Ashby, Recruitee | Company career pages; a built-in list of 29 companies with open roles in India (re-checked live 27 Nov 2026), plus any the user adds. Most big Indian startups are not on these boards; their jobs come through JSearch | none |

**Shared job pool:** each search (e.g. "react" in "Pune", or one company's board) is fetched once
and cached (12h, or 24h for paid sources), then reused by every user. API cost stays flat as users
grow. Filtering, deduping and scoring still happen per user.

> Jooble and JSearch request/response formats could not be checked against live docs without a key.
> They are built defensively; verify them on your first run with a real key (the run log shows any failure).

### Security

| What | How |
|---|---|
| Passwords | bcrypt hash, never stored in plain text |
| Login session | Signed JWT in an `httpOnly`, `SameSite=Lax` cookie (7 days). Set `COOKIE_SECURE=true` on HTTPS |
| Brute force | 5 failed logins per email + IP, then a 15-minute lockout |
| API keys | Encrypted at rest (Fernet). The API only returns a masked preview like `sk-ant-…3456` |
| Data isolation | Every query is filtered by the logged-in user. Covered by tests |
| Server secret | `APP_SECRET` env var, or auto-generated `backend/data/secret.key`. Back it up: if it changes, users are logged out and saved keys must be re-entered |

## Keeping the cost low

| Control | Where | Effect |
|---|---|---|
| Shared job pool | `agent/jobpool.py` | Each search fetched once for all users |
| Daily limits on the platform key | Admin → Platform settings | Caps what each user can cost you |
| Free Python pre-filter | Settings → What to search | Drops most jobs before AI sees them |
| Never score a job twice | per-user `job_key` | Re-runs only pay for new jobs |
| Per-run cap (max 50) | Admin → Platform settings | Hard limit on AI calls per run, for every user |
| Low reasoning effort for scoring | `agent/scorer.py` | Fewer tokens per score |
| Prompt caching of resume | `agent/llm.py` | Repeated resume text billed at ~10% when cached |
| Cover letters on demand only | Job page button | Pay only for jobs you actually want |
| Model choice | Admin → Platform settings | Haiku 5.5 is ~40x cheaper than Opus 5.5 |

Every run shows its exact cost on the dashboard.

## Quick start

**Easiest:** double-click `start.bat` (Windows) or run `./start.sh` (Linux/macOS). It installs
everything on first run, starts the backend and frontend together, and opens http://localhost:3000.

**From a terminal** (project root, any OS):

```bash
npm run setup     # first time only: installs Python + Node packages
npm run dev       # starts backend (port 8000) + frontend (port 3000) together
```

Open http://localhost:3000 and create an account (use an `ADMIN_EMAILS` address to be admin). Add platform
keys under **Admin**, and upload your resume.
Press `Ctrl+C` once to stop both servers.

| Command | What it does |
|---|---|
| `npm run dev` | Backend + frontend together |
| `npm run dev:api` / `npm run dev:web` | Only one of them |
| `npm run dev:api:watch` | Backend with auto-reload while editing Python |
| `npm test` | Backend tests + frontend lint |
| `npm run agent -- --email you@x.com run` | CLI run for an existing account |

The first account created inherits search settings and the resume from the old single-user
setup (`backend/config.yaml`, `backend/resume.*`) if those files exist.

## Server configuration

**Every key and secret is set in the admin panel** (stored encrypted): AI keys, job-source keys, Razorpay keys and
webhook secret, SMTP email, the site address, job-alert forwarding. Locally the settings file is `backend/.env.development` (`npm run dev`, own SQLite database); `backend/.env.production` holds the live database URL and is used only with `npm run dev:prod` / `npm run admin:prod`. On a server, `backend/.env` (or the host's environment) only needs:

| Variable | Default | Purpose |
|---|---|---|
| `ADMIN_EMAILS` | empty | Accounts that become admin when they sign up (or use `npm run admin -- add`) |
| `APP_SECRET` | auto-generated in `data/secret.key` | Signs logins and encrypts the saved keys. Back it up |
| `APPLYALTER_DATA_DIR` | `backend/data` | Where the SQLite database and secret live (`JOBPILOT_DATA_DIR` still works) |
| `APPLYALTER_SCHEDULER` | `on` | `off` disables the daily automatic search in this process (`JOBPILOT_SCHEDULER` still works) |

Older setups with `PLATFORM_*`, `SMTP_*`, `APP_URL`, `RAZORPAY_WEBHOOK_SECRET` or `INBOUND_EMAIL_*` in `.env` keep
working; a value saved in the admin panel wins. Login cookies are marked secure when the site address is `https://`.

## Tests

```powershell
npm test                      # backend pytest (84 tests) + frontend lint
cd frontend; npm run build    # production build
```

## Project layout

```
backend/
  agent/
    api.py         FastAPI routes: auth, keys, jobs, runs, settings, limits
    admin_api.py   admin routes: platform keys/settings, users, usage
    deps.py        login / admin checks shared by both
    account.py     signup/login, roles, per-user settings, encrypted keys
    platform_settings.py  platform keys, limits, models, signup switch
    providers.py   AI provider and models (platform keys)
    plans.py       plans, passes, packs and what each plan includes
    security.py    password hashing, JWT sessions, key encryption
    pipeline.py    fetch -> filter -> dedupe -> score (per user), usage record
    sources.py     all job sources, split into cacheable searches
    jobpool.py     shared job pool / cache across users
    runs.py        one run at a time per user (web + scheduler)
    scheduler.py   daily automatic search + match emails
    mailer.py      SMTP email (logs emails when SMTP is not set)
    prefilter.py   free rule-based filtering (with city aliases)
    scorer.py      AI fit score (structured JSON output)
    writer.py      AI application kit
    llm.py         Claude client wrapper + cost tracking
    db.py          SQLite schema and user-scoped queries
    config.py      settings validation + defaults
  default_config.yaml   starting settings for new users
  main.py          CLI
  tests/
frontend/src/
  app/(auth)/      login, signup, forgot-password, reset-password, verify-email
  app/(app)/       dashboard, jobs, jobs/[id], tracker, settings, admin
  components/      UI building blocks
  lib/             typed API client + shared types
  middleware.ts    redirects logged-out visitors to /login
```

## Deploying for other people

**Quickest way: [DEPLOY.md](DEPLOY.md)**: Docker Compose with automatic HTTPS (Caddy) and daily backups, one command on a fresh server. The checklist below explains what that setup takes care of, for other ways of hosting.

Checklist before real users sign up:

1. **HTTPS in front.** Put Caddy or nginx in front of the Next.js server (port 3000 / 8001). It must
   add the visitor's address to `X-Forwarded-For`, so login rate limits work per visitor:
   - Caddy: `reverse_proxy localhost:3000` (adds the header by default).
   - nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`

   The backend (port 8000) should only listen on localhost (`--host 127.0.0.1`, the default); it
   trusts `X-Forwarded-For` only from local / private addresses.
2. **Admin → Email & site:** the site address `https://your-domain` (this also makes login cookies secure). In
   `backend/.env`, optionally a fixed `APP_SECRET` (e.g. `python -c "import secrets; print(secrets.token_urlsafe(48))"`). Keep a copy of
   the secret somewhere safe: without it, saved API keys can't be decrypted and everyone is logged out.
3. **Email:** fill in the SMTP settings under Admin → Email & site and send a test email, so password reset and
   email confirmation work.
4. **One backend process.** Run uvicorn with a single worker (run progress is kept in memory).
   Fine for hundreds of users; beyond that, move to Postgres and a shared store.
5. **Daily backups** (consistent copy while the app runs, old copies pruned):

   ```bash
   npm run backup                                    # -> backend/data/backups/
   # cron, every night at 02:30, keep 14 days, copy to another disk:
   30 2 * * * cd /path/to/applyalter/backend && .venv/bin/python -m agent.backup --dest /mnt/backups/applyalter --keep 14
   ```

   Store `APP_SECRET` separately from the backups.
6. **Admin panel:** add platform keys, switch on plan sales, and fill in **Site operator name** and
   **Privacy contact email** (shown on `/privacy` and `/terms`).
7. **Spend limit** in the Anthropic Console / Google AI Studio.

Users can download all their data and delete their account in **Settings → Your data**. The
Privacy Policy (`frontend/src/app/privacy/page.tsx`) describes what the code stores and sends;
update it if that changes. Payments are not built yet.
