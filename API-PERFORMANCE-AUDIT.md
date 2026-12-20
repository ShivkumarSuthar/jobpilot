# ApplyAlter API Performance & Deployment Audit Report

Date: 2026-12-18

## Current Production Deployment Architecture (Verified Live)

- **Frontend:** Next.js 15 App Router hosted on **Vercel** (`https://applyalter.in`, `www.applyalter.in`), DNS managed on Cloudflare.
- **Backend + Database:** **FastAPI (`uvicorn --workers 1`) + PostgreSQL 17** running on an **Oracle Cloud Free Tier Ubuntu VM** (`api.applyalter.in` → `129.154.226.140`), orchestrated by `deploy/docker-compose.api.yml` and `.github/workflows/deploy-oracle.yml` (`ORACLE_DEPLOY_MODE=api`), fronted by Caddy (`Caddyfile.api` / Cloudflare / `cloudflared` tunnel).
- **Proxy Path:** Browser & Chrome Extension call `https://applyalter.in/api/*`, which Vercel rewrites (`frontend/next.config.ts`) to `BACKEND_URL` (`https://api.applyalter.in/api/*`).

*(Note: `render.yaml` and Section B of `DEPLOY.md` are legacy Render + Neon configurations and are no longer the active production setup.)*

---

## Summary: Why the API Is Constantly Slow

The slowness is caused by **three compounding layers** verified directly from live HTTP timings and source inspection:

1. **Cross-Continent Vercel Hairpin (`bom1 → iad1 → Oracle India`):**
   - Live headers from `https://applyalter.in/` show `X-Vercel-Id: bom1::iad1::...` — Indian users hit Vercel Edge in Mumbai (`bom1`), which forwards `/api/*` rewrites and dynamic SSR all the way to **US East Virginia (`iad1`)**, which then calls Oracle India (`api.applyalter.in`), and returns across the Atlantic twice.
   - Measured live warm TTFB (`2026-12-18`):
     - Direct Oracle API (`https://api.applyalter.in/api/public/legal`): **~71 ms** warm TTFB
     - Proxied via Vercel (`https://applyalter.in/api/public/legal`): **~221–420 ms** warm TTFB (**3–6x slower** purely from missing `regions: ["bom1"]` in Vercel).
2. **Undeployed Backend Fixes & Live Middleware `404`:**
   - Earlier local edits adding `/api/public/seo/middleware-bootstrap`, `pg.py` `_req_cache`, and `db.py` `session_revoked` cache were never committed/deployed to Oracle (`https://api.applyalter.in/api/public/seo/middleware-bootstrap` currently returns **HTTP 404** in production).
3. **Heavy Unindexed Queries, Blob Transfers, Missing GZip, & Single-Worker CPU Contention:**
   - `db.settings()` (`SELECT * FROM user_settings`) fetches the entire base64 PDF column (`resume_file_b64`, hundreds of KB to MBs) inside `account.context()` and helper calls on almost every authenticated route.
   - `GET /api/auth/me` (`_me`) runs ~14 separate SQL queries per call; `app_settings` has no cross-request TTL cache.
   - Missing indexes on `usage(billing, created_at)` (causing a sequential scan inside `account.context()` via `db.platform_cost_since`), `jobs(user_id, url)`, `job_pool(company, title)`, and `job_reports(user_id, job_key)`.
   - `POST /api/jobs/manual` (called from Chrome extension) scans all saved rows for `user_id` and builds an `O(N)` `Seen()` object inside a Python loop per row.
   - FastAPI has no `GZipMiddleware` (so uncompressed JSON like the ~65 KB `/api/public/seo/bootstrap` payload travels uncompressed whenever `cloudflared` or local proxies hit `backend:8000` directly).
   - `backend/Dockerfile` runs `--workers 1` alongside the in-process `scheduler.py` / `catalog.py` / `market.py` / `seo_jobs.py` workloads on Oracle Free Tier CPU/RAM.

---

## 1. Network, Proxy & Hosting Bottlenecks

| Area | File / Evidence | What Happens |
|---|---|---|
| Vercel `iad1` default function region | No `frontend/vercel.json`; `X-Vercel-Id: bom1::iad1::...` | `/api/*` rewrites & SSR execute in Virginia (`iad1`) before calling Oracle India (`api.applyalter.in`), adding 150–350+ ms per API request. |
| Chrome extension double-hop | `scripts/build-extension.mjs` (`https://applyalter.in`) | Extension requests route through Vercel `iad1` instead of regional `bom1` (or direct Oracle). |
| Missing FastAPI compression | `backend/agent/api.py` (no `GZipMiddleware`) | Multi-KB JSON (`/api/jobs`, `/api/public/seo/bootstrap` ~65 KB) relies solely on Caddy; bypassed if `cloudflared` targets port 8000 directly. |
| Live `404` on `middleware-bootstrap` | `frontend/src/middleware.ts` vs live `api.applyalter.in` | Backend lacks the uncommitted `middleware-bootstrap` endpoint, forcing fallback retries every 30s. |
| Single-worker scheduler contention | `backend/Dockerfile` (`--workers 1`), `scheduler.py` | Background daily scrapes (`catalog.py`) and 60d/30d `job_pool` RAM rebuilds (`market.py`, `seo_jobs.py`) share the GIL and single worker with live HTTP requests. |

---

## 2. Database & Python Code Bottlenecks

| Area | File / Symbol | What Happens |
|---|---|---|
| Base64 PDF blob on every request | `backend/agent/db.py` (`settings`), `account.py` (`context`) | `SELECT * FROM user_settings` reads `resume_file_b64` on every authenticated call even though only `/api/resume/view` needs the uploaded binary file. |
| Missing composite SQL indexes | `backend/agent/db.py` (`SCHEMA`, `_migrate`) | Missing indexes on `usage(billing, created_at)`, `jobs(user_id, url)`, `job_pool(company, title)`, and `job_reports(user_id, job_key)`. |
| `O(N)` duplicate scan on save | `backend/agent/api.py` (`add_manual_job`) | Extension job save scans all `jobs WHERE user_id = ?` and instantiates a new `Seen()` per row. |
| ~14 queries on `/api/auth/me` | `backend/agent/api.py` (`_me`), `deps.py` (`current_user`), `coins.py` | Calls `all_settings`, `user_by_id`, `gate`, `coins.balance`, `coins.spent_today`, `coins.config`, `phone_prompt`, `completion` separately on every session poll. |
| Uncached `app_settings` across requests | `backend/agent/db.py` (`all_settings`, `get_setting`) | Queries Postgres for static platform settings/rates on every request (and previously lacked `_req_cache` in prod). |
| Ephemeral GeoIP / `trust` full scans | `backend/agent/trust.py` (`pool_context`), `backend/agent/geo.py` | `pool_context` pulled all historical `job_pool` rows per company regardless of title; `geo` downloads ~70+ MB `.mmdb` inside container if data dir isn't persistent. |

---

## 3. Code & Deployment Optimizations (Implemented 2026-12-18)

Pending commit & deploy to Oracle + Vercel (`main`):

1. **Regional Routing (`frontend/vercel.json`) & Middleware Bootstrap:**
   - Added `frontend/vercel.json` pinning Vercel Serverless/Rewrite execution to **`bom1` (Mumbai)** so Next.js SSR and `/api/*` proxies sit in the same region as Oracle India instead of Virginia (`iad1`).
   - Slim `GET /api/public/seo/middleware-bootstrap` (`cms_seo.py` + `seo_routes.py`, `Cache-Control: public, max-age=60, stale-while-revalidate=300`) + 300s middleware & nav cache (`frontend/src/middleware.ts`, `PublicHeader.tsx`).
2. **FastAPI Wire Compression (`backend/agent/api.py`):**
   - Added gzip compression middleware (bypassing NDJSON `/resume/stream` so live resume streaming flushes immediately without buffering) so large JSON responses shrink 5–10x over `cloudflared`, Caddy, or proxy hops.
3. **Eliminate Blob Overfetch (`db.settings`), Missing Indexes & Request Caching:**
   - `db.settings(conn, user_id, *, include_file: bool = False)` omits `resume_file_b64` / `resume_file_mime` unless explicitly requested (`view_resume`, `export_data`).
   - Added indexes in `db.py` (`SCHEMA` + `_migrate`): `idx_jobs_user_url`, `idx_usage_billing_time`, `idx_pool_company_title`, `idx_job_reports_user_key`.
   - Added `_req_cache` on `pg.Connection` (`backend/agent/pg.py`), 30s scope-aware `_REVOKED_CACHE`, `_SETTINGS_CACHE`, and 10s `_COST_CACHE` in `db.py` (all safely invalidated on writes and bypassed/isolated per `db.scope()`).
4. **Hot Route Speedups & Auth Safety (`api.py`, `security.py`, `trust.py`, `seo_jobs.py`):**
   - Replaced `O(N)` `Seen()` per-row instantiation in `add_manual_job` with single-pass normalized comparisons using `idx_jobs_user_url`.
   - Streamlined `_me` (`GET /api/auth/me`) to reuse one `plat` dict instead of calling `platform_settings.settings(conn)` repeatedly.
   - Added a unique `jti` claim to `security.create_token` (`backend/agent/security.py`) so fast sequential login/logout/MFA flows within 1 second never collide with `revoked_sessions`.
   - Filtered `trust.pool_context` against `wanted_cts` and streamed `seo_jobs.build` rows to reduce peak RAM.

---

## 4. Verification Status

- **Backend (`pytest`):** Targeted suite (`tests/test_api.py`, `tests/test_manual_job.py`, `tests/test_account_data.py`, `tests/test_cms_seo.py`, `tests/test_core.py`, `tests/test_security.py`, `tests/test_trust.py`, `tests/test_seo_jobs.py`, `tests/test_pg_compat.py`, `tests/test_extension_flow.py`) passed on isolated Postgres: **113 passed, 0 failed** (232.48s).
- **Frontend:** `npx tsc --noEmit`, `npx eslint src/middleware.ts src/components/PublicHeader.tsx`, and JSON validation of `frontend/vercel.json` passed with **0 errors**.

---

## 5. Deploy Next Steps

1. Commit and push these changes to `main` so GitHub Actions `.github/workflows/deploy-oracle.yml` rebuilds & restarts the Oracle backend (`api` mode) and Vercel deploys `frontend/vercel.json` (`bom1`).
2. In Vercel Dashboard → Project Settings → **Functions**, confirm Function Region shows Mumbai (`bom1`), and verify `BACKEND_URL` points to Oracle (`https://api.applyalter.in` or `cloudflared` tunnel URL).
3. On Oracle VM (`deploy/docker-compose.api.yml` or `cloudflared`), keep `DB_POOL_CHECK=0` (same-box Postgres) and optionally set `APPLYALTER_SCHEDULER=off` + external cron `/api/cron/daily` if CPU/RAM spikes during daily scrapes.
