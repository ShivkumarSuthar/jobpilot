# JobPilot: Job Hunting AI Agent

A personal AI job-hunting agent that runs on your own computer. It finds jobs, filters out the
ones that don't fit (wrong role, wrong city, too senior, duplicates), ranks the rest against your
resume with AI, writes tailored cover letters on request, and tracks your applications.

It is set up as a **personal tool**: your account is the admin, and new sign-ups are closed.
(Multi-user features still exist - you can open sign-ups in Admin - but they are off by default.)

```
frontend/  Next.js 15 + React 19 + Tailwind web app   (http://localhost:3000)
backend/   Python FastAPI + Claude API agent           (http://localhost:8000/docs)
```

## How it works

```
 Job sources (shared pool)  Python filter (free)        AI (own or platform key)     User
 remote boards, Adzuna,──►  title, city, skills   ──►   score 0-100 + reason   ──►  reviews in web app
 Jooble, Google Jobs,       dedupe per user             top N only per run           │
 company career pages                                                                ▼
                                                  "Generate with AI" ──► resume points, cover
                                                  (only when asked)      letter, HR message
```

The agent never applies on anyone's behalf. Users click the company link and apply themselves.

## Accounts, admin and API keys

- Sign up with name, email and password at `/signup`. Each user has their own resume, settings, jobs and tracker.
- **The first account is the admin.** On an existing install, the oldest account becomes admin.
  The admin sees an **Admin** page with:
  - **Platform API keys** shared by all users: Claude or Gemini (AI), Adzuna and Jooble (city jobs),
    JSearch (Google Jobs). AI keys are verified with a free call before saving.
  - **Platform settings**: signups open or closed, AI model for scoring and for cover letters,
    daily limits per user (AI runs, application kits), max jobs scored per run.
  - **Users**: usage today, AI cost this month, per-user limits, make admin, disable.
- Which key pays for AI: the user's **own key** if they added one (no limits), otherwise the
  **platform key** (daily limits apply; admins are exempt). Runs without AI are never limited.
- Users can still add their own keys in **Settings → API keys** (Claude, Gemini, Adzuna).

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

Every day at the admin's chosen hour (default 7:00, server time) the server runs the agent for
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
  this feature count as confirmed; the first account (admin) is confirmed automatically.
- Set `SMTP_*` and `APP_URL` in `backend/.env`. Without SMTP, emails are printed in the server log
  and verification is not enforced.

## How jobs are filtered (free, before any AI)

Every run says what it removed and why, e.g. `3840 not your role, 334 wrong location, 62 too senior,
23 mobile roles, 11 too few of your skills, 4 duplicates`.

| Check | What it does |
|---|---|
| Role | Title must contain one of your role words (Settings → What to search) |
| Excluded titles | Drops lead / manager / Java / PHP ... titles you excluded |
| Mobile roles | React Native, Android, iOS, Flutter jobs are dropped unless your skills include mobile |
| Location | Your cities (with spelling aliases like Bengaluru/Bangalore), or remote jobs open to India/Asia/worldwide |
| **Seniority** | Uses **Profile → Experience**. Drops titles above your level (Senior/Sr/SDE3/Staff when you have under 5 years) and jobs asking for more than your years + 1 ("7+ years of experience"). Turn off with "Hide jobs above my experience" |
| Skills | Enough of your skills must appear; generic titles ("Software Engineer") need one more |
| Duplicates | The same job on several boards is kept once ("Photon Interactive UK Limited" = "Photon"); the company's own board is preferred |

## Job sources

| Source | Covers | Key |
|---|---|---|
| Remotive, RemoteOK, Jobicy, Himalayas, We Work Remotely | Remote jobs (filtered to worldwide / India / Asia / APAC) | none |
| Arbeitnow | Mostly Europe (off by default) | none |
| Adzuna | Jobs in Indian cities | free key |
| Jooble | Aggregator, Indian cities | free key (request at jooble.org/api/about) |
| JSearch (Google for Jobs) | LinkedIn, Indeed, Glassdoor and other public job sites indexed by Google | paid (RapidAPI); capped at 6 searches per run, cached 24h |
| Greenhouse, Lever, Ashby, Recruitee | Company career pages; a built-in list of 31 companies that had open roles in India when it was made (Nov 2026), plus any the user adds | none |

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
| Per-run cap (max 50) | Settings → Cost limits | Hard limit on AI calls per run |
| Low reasoning effort for scoring | `agent/scorer.py` | Fewer tokens per score |
| Prompt caching of resume | `agent/llm.py` | Repeated resume text billed at ~10% when cached |
| Cover letters on demand only | Job page button | Pay only for jobs you actually want |
| Model choice | Admin / Settings → AI model | Haiku 5.5 is ~40x cheaper than Opus 5.5 |

Every run shows its exact cost on the dashboard.

## Quick start

**Daily use:** double-click `start.bat`. It installs everything on first run, builds the app
(about a minute), starts it, and opens http://localhost:3000. Pages open instantly in this mode.

**From a terminal** (project root):

```bash
npm run setup     # first time only: installs Python + Node packages
npm start         # fast mode for daily use (builds, then runs)
npm run dev       # developer mode: auto-reloads while editing code, pages compile on first visit
```

Then:
1. Open http://localhost:3000 and **create your account** (the first account is the admin; after that sign-ups are closed).
2. **Settings → Profile:** set your **years of experience** (needed to hide too-senior jobs).
3. **Settings → Resume:** upload your resume.
4. **Settings → API keys:** add a free **Gemini** key (AI scoring) and free **Adzuna** keys (jobs in Indian cities such as Jaipur).
   For Jooble (more Indian city jobs), add its free key under **Admin → Platform API keys**.
5. **Dashboard → Find jobs now.**

Press `Ctrl+C` once to stop. Both servers listen on `127.0.0.1` only, so nobody else on your Wi-Fi can open the app.

| Command | What it does |
|---|---|
| `npm start` | Fast mode: build + run backend and frontend |
| `npm run dev` | Developer mode with auto-reload |
| `npm run dev:api:watch` | Backend with auto-reload while editing Python |
| `npm test` | Backend tests + frontend typecheck + lint |
| `npm run backup` / `npm run backup:list` | Back up now / list backups |
| `npm run restore -- <backup-name>` | Restore a backup (stop the app first) |
| `npm run agent -- --email you@x.com run` | CLI run for an existing account |

If a port is busy, `npm start` / `npm run dev` stop with a message saying which one and how to free it.

## Backups

Your account, settings, encrypted keys and jobs live in `backend/data/`. Copies are kept in
`backend/backups/` (outside `data/`, so deleting `data/` doesn't delete them):

- automatically when the server starts and once a day (newest 14 kept),
- or any time with `npm run backup`.

Each backup includes `secret.key`; without it, saved API keys cannot be decrypted.
To restore: stop the app, `npm run backup:list`, then `npm run restore -- backup-20261126-213000-daily`.

The first account created inherits search settings and the resume from the old single-user
setup (`backend/config.yaml`, `backend/resume.*`) if those files exist.

## Server configuration (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `APP_SECRET` | auto-generated | Signs logins and encrypts API keys |
| `COOKIE_SECURE` | `false` | Set `true` when served over HTTPS |
| `JOBPILOT_DATA_DIR` | `backend/data` | Where the SQLite database and secret live |
| `PLATFORM_*_KEY` | empty | Optional platform keys (see `.env.example`); the Admin page is easier |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | empty | Outgoing email |
| `APP_URL` | `http://localhost:3000` | Public web address used in email links |
| `JOBPILOT_SCHEDULER` | `on` | `off` disables the daily automatic search in this process |
| `ADMIN_EMAIL` | empty | If set, only this email can create the first (admin) account |
| `JOBPILOT_BACKUP` | `on` | `off` disables automatic backups |
| `JOBPILOT_BACKUP_DIR` | `backend/backups` | Where backups are written |

## Tests

```powershell
npm test                      # backend pytest + frontend typecheck + lint
cd frontend; npm run build    # production build (goes to .next-prod, separate from dev's .next)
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
    providers.py   which key pays (own vs platform) + daily limits
    security.py    password hashing, JWT sessions, key encryption
    pipeline.py    fetch -> filter -> dedupe -> score (per user), usage record
    sources.py     all job sources, split into cacheable searches
    jobpool.py     shared job pool / cache across users
    runs.py        one run at a time per user (web + scheduler)
    scheduler.py   daily automatic search + match emails
    mailer.py      SMTP email (logs emails when SMTP is not set)
    prefilter.py   free filtering: role, location, seniority, skills, duplicates
    backup.py      database + secret backups and restore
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

Running this on the internet (not just your laptop) needs a few more steps: HTTPS with
`COOKIE_SECURE=true`, a fixed `APP_SECRET`, backups of the database, a spend limit in the
Anthropic Console, SMTP for email, and `APP_URL` set to the public address. Postgres instead of
SQLite and payments are not built yet.
