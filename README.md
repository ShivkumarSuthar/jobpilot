# JobPilot: Job Hunting AI Agent

A multi-user web app with an AI agent that finds jobs every day, filters and ranks them against
each user's resume, writes tailored cover letters on request, and tracks applications.
Each user signs up and brings their **own API keys**, so they pay the AI provider directly.

```
frontend/  Next.js 15 + React 19 + Tailwind web app   (http://localhost:3000)
backend/   Python FastAPI + Claude API agent           (http://localhost:8000/docs)
```

## How it works

```
 Job APIs (free)            Python filter (free)        Claude AI (user's own key)    User
 Remotive / RemoteOK  ──►   title, city, skills   ──►   score 0-100 + reason   ──►  reviews in web app
 Jobicy / Adzuna            dedupe per user             top N only per run           │
 Greenhouse / Lever                                                                  ▼
                                                  "Generate with AI" ──► resume points, cover
                                                  (only when asked)      letter, HR message
```

The agent never applies on anyone's behalf. Users click the company link and apply themselves.

## Accounts and API keys

- Sign up with name, email and password at `/signup`. Each user has their own resume, settings, jobs and tracker.
- In **Settings → API keys** each user adds:
  - **Claude API key** (required for AI scoring and cover letters). Get one at https://console.anthropic.com/settings/keys. It is checked with a free API call before it is saved.
  - **Adzuna App ID + Key** (optional, free). Adds jobs from Indian cities. Sign up at https://developer.adzuna.com/signup.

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
| Free job APIs only | Settings → Job sources | No scraping, no paid data |
| Free Python pre-filter | Settings → What to search | Drops most jobs before AI sees them |
| Never score a job twice | per-user `job_key` | Re-runs only pay for new jobs |
| Per-run cap (max 50) | Settings → Cost limits | Hard limit on AI calls per run |
| Low reasoning effort for scoring | `agent/scorer.py` | Fewer tokens per score |
| Prompt caching of resume | `agent/llm.py` | Repeated resume text billed at ~10% when cached |
| Cover letters on demand only | Job page button | Pay only for jobs you actually want |
| Model choice | Settings → AI model | Haiku 5.5 is ~40x cheaper than Opus 5.5 |

Every run shows its exact cost on the dashboard.

## Quick start

**Easiest:** double-click `start.bat`. It installs everything on first run, starts the backend and
frontend together, and opens http://localhost:3000.

**From a terminal** (project root):

```powershell
npm run setup     # first time only: installs Python + Node packages
npm run dev       # starts backend (port 8000) + frontend (port 3000) together
```

Open http://localhost:3000, create an account, then in **Settings** add your API key and resume.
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

## Server configuration (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `APP_SECRET` | auto-generated | Signs logins and encrypts API keys |
| `COOKIE_SECURE` | `false` | Set `true` when served over HTTPS |
| `JOBPILOT_DATA_DIR` | `backend/data` | Where the SQLite database and secret live |

## Tests

```powershell
npm test                      # backend pytest (31 tests) + frontend lint
cd frontend; npm run build    # production build
```

## Project layout

```
backend/
  agent/
    api.py         FastAPI routes: auth, keys, jobs, runs, settings
    account.py     signup/login, per-user settings, encrypted keys
    security.py    password hashing, JWT sessions, key encryption
    pipeline.py    fetch -> filter -> dedupe -> score (per user)
    sources.py     Remotive, RemoteOK, Jobicy, Adzuna, Greenhouse, Lever
    prefilter.py   free rule-based filtering
    scorer.py      AI fit score (structured JSON output)
    writer.py      AI application kit
    llm.py         Claude client wrapper + cost tracking
    db.py          SQLite schema and user-scoped queries
    config.py      settings validation + defaults
  default_config.yaml   starting settings for new users
  main.py          CLI
  tests/
frontend/src/
  app/(auth)/      login, signup
  app/(app)/       dashboard, jobs, jobs/[id], tracker, settings
  components/      UI building blocks
  lib/             typed API client + shared types
  middleware.ts    redirects logged-out visitors to /login
```

## Deploying for other people

Running this on the internet (not just your laptop) needs a few more steps: HTTPS with
`COOKIE_SECURE=true`, a fixed `APP_SECRET`, backups of the database, and ideally email
verification and password reset, which are not built yet.
