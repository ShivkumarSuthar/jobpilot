"""REST API for the Next.js web app (multi-user).

Run:  uvicorn agent.api:app --port 8000   (from the backend/ folder)
Docs: http://localhost:8000/docs
"""
from __future__ import annotations

import base64
import hashlib
from datetime import datetime, timedelta
import hmac
import json
import logging
import os
import re
import threading
import time
import traceback
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Literal

from urllib.parse import parse_qsl, urlencode, urlparse

from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.gzip import GZipMiddleware
from fastapi import Body, Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel, Field

from . import requirements as jd_reqs
from . import talent
from . import versions
from . import resume_rules
from . import feedback  # noqa: E402 - the router is included below
from . import referral  # noqa: E402 - invite-a-friend bonus; router included below
from . import auto_emails  # noqa: E402 - admin-written emails; router included below
from . import activity  # noqa: E402 - what signed-in people do (admin Users -> Activity); router included below
from . import roles as job_roles, account, contact_email, mail_send, outreach, admin_api, apply, paths, alerts, billing, coins, db, email_otp, market, notify, errors, followup, social, funnel, interview, jobpage, liveness, oauth, pdf, resume_builder, resume_check, mailer, people, personalize, pipeline, platform_settings, routes_apply, routes_mail, routes_profile, routes_public, routes_talent, routes_tools, runs, scheduler, security, seo_jobs, seo_routes, site_refresh, sms_otp, trust, geo
from .account import AccountError
from .config import ConfigError, blank_template_search, search_ready
from .deps import COOKIE, admin_cost_fields, current_user, get_conn, soft_user
from .llm import LLMError, verify_api_key, emit as llm_emit  # noqa: F401  (admin_api validates platform keys through api.*)
from .providers import BUDGET_MSG, choose, gemini_models, make_ai, no_key_message, over_budget  # noqa: F401
from .dedupe import Seen
from .prefilter import skill_matches
from .scorer import build_system_prompt, score_job
from .sources import Job
from .resume import ResumeError, extract_text
from .writer import fix_summary_years as _fix_years
from .writer import (
    analyze_tailor_fit,
    clean_email,
    clean_resume,
    compute_jd_coverage,
    draft_github_project,
    evaluate_tailor_quality,
    fetch_github_repo,
    parse_github_input,
    refine_resume,
    stronger_questions,
    rescore_tailored,
    review_resume_projects,
    tailor_resume,
    tailor_resume_verified,
    tailored_skill_match,
    write_application,
    write_connection_note, write_linkedin_answer,
    write_cover_letter,
    write_hr_email,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("api")

@asynccontextmanager
async def lifespan(_app: FastAPI):
    from . import APP_ENV
    from urllib.parse import urlparse

    if not db.DATABASE_URL:
        raise RuntimeError(db.NO_DATABASE_MSG)
    host = urlparse(db.DATABASE_URL).hostname or "localhost"
    log.info("ApplyAlter backend: environment=%s, database=Postgres at %s", APP_ENV, host)
    if APP_ENV != "production" and host not in ("localhost", "127.0.0.1", "::1"):
        log.warning("Environment %s is using the database at %s: make sure it isn't the live one.", APP_ENV, host)
    try:
        try:  # say plainly when the database isn't there, instead of failing on the first request
            db.connect().close()
        except Exception as e:  # noqa: BLE001 - psycopg / pool errors
            hint = " Start the local one with `npm run db` (needs Docker)." if APP_ENV == "development" else ""
            raise RuntimeError(f"Can't reach the database at {host} ({e.__class__.__name__}).{hint}") from e
        # Data that a restart would wipe: refuse to serve the live site that way; warn anywhere else.
        problems = paths.storage_problems(db.DATABASE_URL, os.getenv("APP_SECRET", ""))
        if problems and APP_ENV == "production":
            raise RuntimeError("Not starting: " + "; ".join(problems) + ".")
        if APP_ENV == "production":
            if not mailer.app_url().startswith("https://"):
                # Email links, Google login and canonical URLs would point at localhost.
                raise RuntimeError("Not starting: set APP_URL (or Admin → Settings → site address) to the live "
                                   "https:// address, e.g. https://applyalter.in.")
            if not account.admin_emails():
                log.warning("ADMIN_EMAILS is empty: nobody can become admin except with `npm run admin -- add`.")
        for p in problems:
            log.warning("Data would be lost on restart: %s.", p)
        # Routes run in worker threads (40 by default). An AI reply keeps its thread waiting up to minutes, so allow
        # more: the waiting threads hold no database connection (agent/llm.ai_turn), and logins stay quick.
        import anyio.to_thread

        anyio.to_thread.current_default_thread_limiter().total_tokens = max(
            40, int(os.getenv("API_THREADS", "100") or 100))
        scheduler.start()  # daily automatic run (no-op when APPLYALTER_SCHEDULER=off)
        geo.start_background_update()  # the IP -> city file, when missing or a month old (agent/geo.py)
        yield
    finally:
        from . import pg

        pg.close_pools()


# The API docs (/docs, /openapi.json) list every route: off unless API_DOCS=1 (set it locally when you want them).
_DOCS = os.getenv("API_DOCS") == "1"
app = FastAPI(title="ApplyAlter - AI-Powered Job Assistant", version="0.4.0", lifespan=lifespan,
              docs_url="/docs" if _DOCS else None, redoc_url=None, openapi_url="/openapi.json" if _DOCS else None)


class _StreamSafeGZipMiddleware(GZipMiddleware):
    """Compress JSON payloads >= minimum_size without buffering chunked NDJSON streams."""

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http" and scope.get("path", "").endswith("/stream"):
            await self.app(scope, receive, send)
            return
        await super().__call__(scope, receive, send)


app.add_middleware(_StreamSafeGZipMiddleware, minimum_size=500)
app.include_router(admin_api.router)
app.include_router(routes_public.router)
app.include_router(routes_apply.router)
app.include_router(routes_mail.router)
app.include_router(routes_profile.router)
app.include_router(routes_talent.router)
app.include_router(seo_routes.router)
app.include_router(routes_tools.router)
app.include_router(feedback.router)
app.include_router(referral.router)
app.include_router(auto_emails.router)
app.include_router(activity.router)
app.include_router(outreach.router)


def _request_info(request: Request) -> dict:
    """Who and where, for error logs (errors.REQUEST). Never the request body or cookies."""
    session = security.read_session(request.cookies.get(COOKIE) or "")
    query = f"?{request.url.query}" if request.url.query else ""
    return {"method": request.method, "path": request.url.path + query,
            "user_id": session[0] if session else None, "ip": _client(request),
            "agent": request.headers.get("user-agent", "")}


@app.middleware("http")
async def remember_request(request: Request, call_next):
    """Errors recorded while serving this request (AI, search, anything) say which user and which page."""
    info = _request_info(request)
    token = errors.REQUEST.set(info)
    client_token = activity.CLIENT.set(activity.client_of(request))  # background work it starts keeps the client
    try:
        res = await call_next(request)
        try:  # what the person did, for Admin -> Users -> Activity (in memory here; saved in batches)
            route = request.scope.get("route")
            path = re.sub(r"\{[^}]+\}", "{id}", getattr(route, "path", "") or request.url.path)
            activity.note_action(info["user_id"], activity.client_of(request), request.method, path, res.status_code)
            if res.status_code < 400:  # a login answer: the person is in the new cookie, not the request
                activity.note_login(info["user_id"], path, res.headers.getlist("set-cookie"))
        except Exception:  # noqa: BLE001 - never let analytics break a request
            log.exception("activity note failed")
        site_refresh.after_request(request.method, request.url.path, res.status_code)
        # Clear any stale/invalid session cookie on 401 so Next.js middleware won't bounce /login back to /dashboard.
        if res.status_code == 401 and request.cookies.get(COOKIE):
            res.delete_cookie(COOKIE, path="/")
        if request.url.path.startswith("/api/admin"):
            res.headers.setdefault("Cache-Control", "private, no-store, no-cache, must-revalidate")
            res.headers.setdefault("Pragma", "no-cache")
            res.headers.setdefault("Vary", "Cookie")
        return res
    finally:
        activity.CLIENT.reset(client_token)
        errors.REQUEST.reset(token)


def _is_admin_session(request: Request) -> bool:
    """Verify the session cookie belongs to an active, non-disabled admin before exposing diagnostics."""
    raw = request.cookies.get(COOKIE) or ""
    sess = security.read_session(raw)
    if not sess:
        return False
    try:
        conn = db.connect()
        try:
            u = db.user_by_id(conn, sess[0])
            return bool(u and not u["disabled"] and sess[1] == u["session_epoch"] and u["role"] == "admin"
                        and not db.session_revoked(conn, raw) and not account.admin_needs_mfa(conn, u))
        finally:
            conn.close()
    except Exception:  # noqa: BLE001
        return False


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    """Give verified admins readable field errors on admin endpoints; keep standard 422 JSON for others."""
    errs = exc.errors()
    if request.url.path.startswith("/api/admin/") and await run_in_threadpool(_is_admin_session, request):
        parts = []
        for e in errs[:6]:
            loc = ".".join(str(x) for x in e.get("loc", ()) if x != "body") or "input"
            parts.append(f"{loc}: {e.get('msg', 'invalid')}")
        return JSONResponse(
            status_code=422,
            content={"detail": "Validation error — " + "; ".join(parts), "admin_detail": json.dumps(errs, default=str)[:2000]},
        )
    return JSONResponse(status_code=422, content={"detail": errs})


# What users read when anything breaks on our side (user, 2026-12-19): calm, never the real cause, so a bug never
# looks like a broken product. The real cause goes to the admin (Admin -> Errors, email, data/logs/errors.log).
CALM_ERROR = "Our server is under heavy load right now. Please try again in a minute."
# 5xx texts already written for users about money ("...nothing was charged"): they reassure, so they are shown as
# they are (still recorded for the admin).
_MONEY_SAFE = re.compile(r"nothing was charged|no sparks were (used|taken)|not charged", re.I)


@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    """4xx answers are for the user (wrong input, not found, no sparks) and pass through unchanged, and so does 503:
    it is only raised on purpose for "not set up / turned off here" with what to do instead (email us...). Any other
    5xx (AI gave a bad format, GitHub or search down) is our problem: record it with where it was raised, and give
    users the calm message instead of the provider's words. Admins get the real detail."""
    if exc.status_code < 500 or exc.status_code == 503:
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail}, headers=getattr(exc, "headers", None))
    route = request.scope.get("route")
    place = f"{request.method} {getattr(route, 'path', request.url.path)}"
    info = _request_info(request)
    real = str(exc.detail)

    def record_and_check():
        token = errors.REQUEST.set(info)
        try:
            cause = exc.__cause__ or exc
            errors.record("api", place, cause, kind=f"HTTP{exc.status_code}", message=real)
        finally:
            errors.REQUEST.reset(token)
        return _is_admin_session(request)

    is_admin = await run_in_threadpool(record_and_check)
    if not is_admin:
        shown = real if _MONEY_SAFE.search(real) else CALM_ERROR
        return JSONResponse(status_code=exc.status_code, content={"detail": shown}, headers=getattr(exc, "headers", None))
    return JSONResponse(status_code=exc.status_code, content={"detail": real, "admin_detail": f"{place}\nHTTP {exc.status_code}: {real}"},
                        headers=getattr(exc, "headers", None))


@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    """A bug, not a user mistake: record it for the admin and give users a calm message.
    Verified admins also receive the scrubbed exception & traceback for fast debugging."""
    route = request.scope.get("route")
    place = f"{request.method} {getattr(route, 'path', request.url.path)}"
    log.exception("Unhandled error in %s", place)
    info = _request_info(request)  # this handler runs outside the middleware above, so set it again

    def record_and_check():
        token = errors.REQUEST.set(info)
        try:
            errors.record("api", place, exc)
        finally:
            errors.REQUEST.reset(token)
        return _is_admin_session(request)

    is_admin = await run_in_threadpool(record_and_check)  # database write & session check off the loop
    if not is_admin:
        return JSONResponse(status_code=500, content={"detail": CALM_ERROR})

    err_msg = errors._scrub(f"{type(exc).__name__}: {exc}")[:400]
    tb = errors._scrub("".join(traceback.format_exception(type(exc), exc, exc.__traceback__)))[-3000:]
    admin_detail = f"{place}\n{err_msg}\n\n{tb}"
    # Admins see the real error on every page, not only /api/admin (user, 2026-12-21: the calm text hid the cause).
    return JSONResponse(status_code=500, content={"detail": err_msg, "admin_detail": admin_detail})


@app.get("/api/health")
def health():
    """For uptime monitors: 200 when the app and its database answer, 503 otherwise. No login, no data."""
    try:
        conn = db.connect()
        try:
            conn.execute("SELECT 1").fetchone()
        finally:
            conn.close()
    except Exception:  # noqa: BLE001
        return JSONResponse(status_code=503, content={"ok": False, "db": False})
    return {"ok": True, "db": True, "version": app.version}


@app.get("/api/ping")
def ping():
    """For keep-awake pings on hosts that sleep when idle (Render free): answers without touching the database,
    so pinging every few minutes doesn't also keep Neon's compute running."""
    return {"ok": True}


@app.post("/api/cron/daily", status_code=202)
def cron_daily(request: Request):
    """For an outside cron service (cron-job.org) on hosts that may sleep: starts the daily searches that are due
    (each user's own slot, as the built-in scheduler; call it every 15 minutes or more often) and the reminder emails. Needs the
    header `X-Cron-Secret: <CRON_SECRET>`; without CRON_SECRET set on the server it is switched off."""
    secret = os.getenv("CRON_SECRET", "")
    given = request.headers.get("x-cron-secret", "")
    if not secret or not hmac.compare_digest(given.encode(), secret.encode()):
        raise HTTPException(403, "Forbidden")

    def work():
        for name, fn in (("cron daily run", scheduler.tick), ("cron pause notices", scheduler.send_pause_notices),
                         ("cron coin reminders", scheduler.send_coin_reminders),
                         ("cron auto emails", auto_emails.run_due),
                         ("cron email queue", mailer.flush_queue)):
            try:
                fn()
            except Exception as e:  # noqa: BLE001
                log.exception("%s failed", name)
                errors.record("scheduler", name, e)

    threading.Thread(target=work, name="cron-daily", daemon=True).start()  # the run takes minutes
    return {"started": True}


CLIENT_ERRORS: dict[str, list[float]] = {}


class ProblemReport(BaseModel):
    message: str = Field(default="", max_length=500)   # what the user saw
    page: str = Field(default="", max_length=300)
    note: str = Field(default="", max_length=1000)     # what they were doing (optional)



@app.post("/api/report-problem")
def report_problem(body: ProblemReport, request: Request, conn=Depends(get_conn)):
    """"Report this problem" on an error message. The admin gets it at once (with who/where, errors.REQUEST).
    A logged-in user whose problem the server really recorded gets bonus coins (coins.give_report_reward)."""
    ip = _client(request)
    REPORT_LIMITER.check(ip)
    REPORT_LIMITER.fail(ip)  # counts every report
    session = security.read_session(request.cookies.get(COOKIE) or "")
    uid = session[0] if session else None
    page = re.sub(r"/\d+", "/{id}", (body.page or "unknown page").split("?")[0])[:200]
    errors.record("report", f"User report: {page}", kind="UserReport", message=body.message or "(no message)",
                  detail=f"What the user wrote: {body.note.strip() or '(nothing)'}\n", user_id=uid)
    notify.push_admins(conn, "admin_report", f"report:{datetime.now():%Y%m%d%H%M%S}:{uid or ip}",
                       f"Problem reported on {page}", (body.note.strip() or body.message or "")[:140], "/admin/ops")
    reward = 0
    u = db.user_by_id(conn, uid) if uid else None
    if u and not u["disabled"] and not (u["role"] == "admin" and not u["act_as_user"]):
        reward = coins.give_report_reward(conn, uid)
    return {"ok": True, "coins": reward}


class ClientError(BaseModel):
    message: str = Field(max_length=500)
    stack: str = Field(default="", max_length=4000)
    page: str = Field(default="", max_length=200)


@app.post("/api/client-error", status_code=204)
def client_error(body: ClientError, request: Request):
    """A crash in someone's browser (the page's error screen reports it). Rate-limited per address."""
    ip = _client(request)
    now = time.time()
    recent = [t for t in CLIENT_ERRORS.get(ip, []) if now - t < 3600]
    if len(recent) >= 20:
        return Response(status_code=204)
    if len(CLIENT_ERRORS) > 5000:  # one entry per address: drop the ones with nothing in the last hour
        for k in [k for k, ts in CLIENT_ERRORS.items() if not ts or now - ts[-1] > 3600]:
            del CLIENT_ERRORS[k]
    CLIENT_ERRORS[ip] = recent + [now]
    page = re.sub(r"/\d+", "/{id}", body.page.split("?")[0])[:200]
    errors.record("browser", page or "unknown page", kind="BrowserError", message=body.message, detail=body.stack)
    return Response(status_code=204)
def _cookie_secure() -> bool:
    """Secure cookies on HTTPS: the site address in the admin panel starts with https:// (or COOKIE_SECURE=true)."""
    return mailer.is_public_deployment()

Status = Literal["new", "shortlisted", "skipped", "applied", "interview", "rejected", "offer"]


# ================================================================== auth plumbing
def _set_session(resp: Response, conn, user_id: int) -> None:
    epoch = db.user_by_id(conn, user_id)["session_epoch"]
    resp.set_cookie(
        COOKIE, security.create_token(user_id, epoch), max_age=security.SESSION_DAYS * 86400,
        httponly=True, samesite="lax", secure=_cookie_secure(), path="/",
    )


class LoginLimiter:
    """Counts attempts per key in a sliding window. Default: 5 failed logins per email+IP per 15 min."""

    def __init__(self, window: int = 15 * 60, max_fails: int = 5,
                 message: str = "Too many failed attempts. Try again in 15 minutes.") -> None:
        self.WINDOW, self.MAX_FAILS, self.message = window, max_fails, message
        self.fails: dict[str, deque] = defaultdict(deque)
        self.lock = threading.Lock()
        self._calls = 0

    def _recent(self, key: str) -> deque:
        q, now = self.fails[key], time.time()
        while q and now - q[0] > self.WINDOW:
            q.popleft()
        return q

    def check(self, key: str) -> None:
        with self.lock:
            q = self._recent(key)
            if not q:
                self.fails.pop(key, None)  # don't keep empty entries forever
            elif len(q) >= self.MAX_FAILS:
                raise HTTPException(429, self.message)

    def fail(self, key: str) -> None:
        with self.lock:
            self._recent(key).append(time.time())
            self._calls += 1
            if self._calls % 500 == 0:
                # keys that failed once and were never checked again would stay for ever (one per visitor IP)
                now = time.time()
                for k in [k for k, q in self.fails.items() if not q or now - q[-1] > self.WINDOW]:
                    del self.fails[k]

    def count(self, key: str) -> int:
        with self.lock:
            return len(self._recent(key))

    def reset(self, key: str) -> None:
        with self.lock:
            self.fails.pop(key, None)


LIMITER = LoginLimiter()
# Each resume upload reads a file (PDF/Word parsing is CPU) and is allowed before the phone check: 30 an hour
# per account is far more than a person needs. Typed saves (Resume builder) are cheaper and more frequent.
RESUME_UPLOAD_LIMITER = LoginLimiter(window=3600, max_fails=30,
                                     message="Too many resume uploads. Try again in an hour.")
RESUME_SAVE_LIMITER = LoginLimiter(window=3600, max_fails=200,
                                   message="Too many resume saves. Try again in a little while.")
# Starter jobs from the sign-up preview: a new account needs it once; a few tries cover a reload or a change.
SEED_LIMITER = LoginLimiter(window=24 * 3600, max_fails=3, message="Starter jobs were already added.")
# 2FA codes for one account from any number of addresses: 20 wrong codes per 15 min, then wait.
MFA_USER_LIMITER = LoginLimiter(max_fails=20, message="Too many wrong codes. Try again in 15 minutes.")
# ...and 10 wrong codes in a day stop it for the day: 20 every 15 minutes, for ever, would find a code in months.
MFA_DAY_LIMITER = LoginLimiter(window=24 * 3600, max_fails=10,
                               message="Too many wrong codes today. Try again tomorrow, or reset your password.")
MFA_COOKIE = "aa_mfa"  # the pending 2FA step after a Google sign-in (httpOnly, 5 minutes)
# Password spraying (many emails from one address): 30 failed logins per IP per 15 min.
IP_LIMITER = LoginLimiter(max_fails=30, message="Too many failed logins from your network. Try again in 15 minutes.")
# Each email costs us a send and could be used to spam someone: 3 per address+IP per hour.
EMAIL_LIMITER = LoginLimiter(window=3600, max_fails=3, message="Too many emails requested. Try again in an hour.")
# New accounts per visitor address: stops bots from mass-creating accounts (each one sends a verification email).
SIGNUP_LIMITER = LoginLimiter(window=3600, max_fails=5, message="Too many new accounts from your network. Try again in an hour.")
# "Report this problem": 10 an hour per address is plenty for a person, too few to flood the admin.
REPORT_LIMITER = LoginLimiter(window=3600, max_fails=10, message="Thanks, we already have your reports. "
                                                                   "Please try again in a little while.")


# ================================================================== auth routes
class SignupBody(BaseModel):
    name: str = Field(default="", max_length=100)
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)
    tips: bool | None = None  # the "email me reminders" checkbox; None = the form didn't show it (extension)
    terms: bool | None = None  # the required Terms box; None = an older extension that has no box: nothing is recorded
    email_sure: bool | None = None  # False = may ask "did you mean gmail.com?", True = they said it's right, None = can't ask


class EmailCheckBody(BaseModel):
    email: str = Field(max_length=254)
    email_sure: bool | None = None  # as in SignupBody


class LoginBody(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


def _setup(conn, uid: int) -> dict:
    """What the user has set up, so the website and the extension can show one checklist ("next: add your
    resume") instead of letting an action fail. Cheap: one row each."""
    row = conn.execute("SELECT resume_text, config_json FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
    try:
        cfg = json.loads(row["config_json"] or "{}") if row else {}
    except (TypeError, ValueError):
        cfg = {}
    saved = conn.execute("SELECT data FROM apply_profiles WHERE user_id = ? AND data != '{}'", (uid,)).fetchone()
    try:
        details = json.loads(saved["data"]) if saved else {}
    except (TypeError, ValueError):
        details = {}
    return {
        "resume": bool(row and (row["resume_text"] or "").strip()),
        "target_role": search_ready(blank_template_search(cfg) if isinstance(cfg, dict) else {}),
        "apply_profile": saved is not None,
        # what no company form goes out without; the website keeps /onboarding open until it's there
        "details": isinstance(details, dict) and all(
            str(details.get(k) if details.get(k) is not None else "").strip()
            for k in ("first_name", "phone", "city", "experience_years")),
    }


def _me(conn, uid: int) -> dict:
    u = db.user_by_id(conn, uid)
    plat = platform_settings.settings(conn)
    # next_step: what the user must do before the app opens ("verify_phone" / "verify_email"), or None
    step = account.gate(conn, u)
    if step is None:
        coins.ensure_signup(conn, uid)  # the welcome coins, once the account may use AI (admins too)
        referral.maybe_reward(conn, uid)  # invite bonus for both, once the invited friend is verified
    setup = _setup(conn, uid)
    return {"id": u["id"], "email": u["email"], "name": u["name"], "role": u["role"],
            "email_verified": bool(u["email_verified"]), "next_step": step,
            "phone": sms_otp.mask(u["phone"]), "phone_verified": bool(u["phone_verified"]),
            "phone_otp_channel": sms_otp.channel(conn),
            # joined before phone checks: asked (skippable) to add a number, with the deadline if one is set
            "phone_prompt": account.phone_prompt(conn, u),
            # the daily search waits for a confirmed email
            "daily_needs_email": account.daily_needs_email(conn, u),
            "profile": account.completion(conn, u, setup),
            # may we email reminders and tips? null = not asked yet (the dashboard asks once)
            "tips_emails": auto_emails.consent(conn, uid), "tips_text": plat["tips_consent_text"],
            # not on the first day: then the new jobs matter more than a question about emails
            "tips_ask": str(u["created_at"] or "")[:10] < db.today(),
            "mfa_enabled": bool(u["totp_enabled"]),
            "setup": setup,
            "recovery_codes_left": account.recovery_codes_left(conn, uid) if u["totp_enabled"] else 0,
            # an admin on the live site must turn on 2FA before the admin panel opens
            "admin_mfa_required": account.admin_needs_mfa(conn, u),
            "act_as_user": bool(u["act_as_user"]) if u["role"] == "admin" else False,
            "coins": coins.balance(conn, uid),
            # sparks still owed from an AI action that cost more than the balance (paid back from daily sparks)
            "coins_owed": coins.owed(conn, uid),
            "interview_prep_enabled": bool(plat.get("interview_prep_enabled")),
            "linkedin_tools": bool(plat.get("linkedin_tools")),
            # the extension paints itself in the site's colour variant (Admin -> Email & site -> Brand theme)
            "brand_palette": plat.get("brand_palette") or "",
            # for the extension: what each AI button costs, today's spend, and daily gift status
            "coin_rates": coins.config(conn)["rates"],
            "coins_spent_today": coins.spent_today(conn, uid),
            "daily_coins": None if u["role"] == "admin" else coins.daily_status(conn, uid)}


# "Does this email have an account?", asked by the log-in form. Many people share one address (mobile networks, offices),
# so it is roomy for them and still far too slow for working through a list of emails.
EMAIL_CHECK_LIMITER = LoginLimiter(max_fails=40, message="Too many tries from your network. Try again in 15 minutes.")


@app.post("/api/auth/email-check")
def email_check_step(body: EmailCheckBody, request: Request, conn=Depends(get_conn)):
    ip = _client(request)
    EMAIL_CHECK_LIMITER.check(ip)
    EMAIL_CHECK_LIMITER.fail(ip)
    try:
        return {"account": account.login_step(conn, body.email, email_sure=body.email_sure)}
    except AccountError as e:
        raise HTTPException(400, str(e)) from e


@app.post("/api/auth/signup")
def signup(body: SignupBody, request: Request, response: Response, conn=Depends(get_conn)):
    if body.terms is False:
        raise HTTPException(400, "Please agree to the Terms of Service and Privacy Policy first.")
    ip = _client(request)
    SIGNUP_LIMITER.check(ip)
    try:
        uid = account.signup(conn, body.email, body.name, body.password, email_sure=body.email_sure)
    except AccountError as e:
        raise HTTPException(400, str(e)) from e
    SIGNUP_LIMITER.fail(ip)  # counts successful signups
    geo.remember(conn, uid, ip, signup=True)
    if body.terms:
        account.record_terms(conn, uid, "signup")
    if body.tips is not None:
        auto_emails.set_consent(conn, uid, body.tips, "signup")
    _set_session(response, conn, uid)
    return _me(conn, uid)


def _is_local(host: str) -> bool:
    return geo.is_local(host)


def _client(request: Request) -> str:
    """The visitor's IP address, for rate limits (agent/geo.py explains which header is trusted)."""
    return geo.client_ip(request, _is_local)


@app.post("/api/auth/login")
def login(body: LoginBody, request: Request, response: Response, conn=Depends(get_conn)):
    ip = _client(request)
    key = f"{body.email.strip().lower()}|{ip}"
    LIMITER.check(key)
    IP_LIMITER.check(f"ip|{ip}")
    try:
        uid = account.login(conn, body.email, body.password)
    except AccountError as e:
        LIMITER.fail(key)
        IP_LIMITER.fail(f"ip|{ip}")
        raise HTTPException(401, str(e)) from e
    LIMITER.reset(key)
    u = db.user_auth_by_id(conn, uid)
    if account.uses_mfa(u):
        return {"mfa_required": True, "mfa_token": security.create_mfa_token(uid, u["session_epoch"])}
    db.touch_user(conn, uid)
    geo.remember(conn, uid, ip)
    _set_session(response, conn, uid)
    return _me(conn, uid)


class MfaVerifyBody(BaseModel):
    # From the password login answer; after a Google sign-in it comes in the aa_mfa cookie instead.
    mfa_token: str = Field(default="", max_length=1000)
    code: str = Field(max_length=32)  # a 6-digit authenticator code or a recovery code (abcd-efgh)


@app.post("/api/auth/mfa/verify")
def verify_mfa_login(body: MfaVerifyBody, request: Request, response: Response, conn=Depends(get_conn)):
    ip = _client(request)
    IP_LIMITER.check(f"ip|{ip}")
    parsed = security.read_mfa_token(body.mfa_token or request.cookies.get(MFA_COOKIE) or "")
    if not parsed:
        raise HTTPException(401, "Your login verification expired. Please log in again.")
    uid, epoch = parsed
    key = f"mfa|{uid}|{ip}"
    LIMITER.check(key)
    MFA_USER_LIMITER.check(f"mfa|{uid}")
    MFA_DAY_LIMITER.check(f"mfa|{uid}")
    u = db.user_auth_by_id(conn, uid)
    if not u or u["disabled"] or epoch != u["session_epoch"] or not account.uses_mfa(u):
        raise HTTPException(401, "Please log in again.")
    used = account.check_second_factor(conn, uid, body.code)
    if not used:
        LIMITER.fail(key)
        MFA_USER_LIMITER.fail(f"mfa|{uid}")
        MFA_DAY_LIMITER.fail(f"mfa|{uid}")
        IP_LIMITER.fail(f"ip|{ip}")
        if MFA_DAY_LIMITER.count(f"mfa|{uid}") == MFA_DAY_LIMITER.MAX_FAILS:
            # whoever is guessing already has the password: tell the owner once, so they can change it
            account.send_mfa_lockout_notice(conn, uid)
        raise HTTPException(401, "Wrong or already used code. Enter the current code from your authenticator "
                                 "app, or one of your recovery codes.")
    LIMITER.reset(key)
    db.touch_user(conn, uid)
    geo.remember(conn, uid, ip)
    _set_session(response, conn, uid)
    response.delete_cookie(MFA_COOKIE, path="/api/auth/mfa")
    me = _me(conn, uid)
    if used == "recovery":
        me["used_recovery_code"] = True  # the app nudges: you have N codes left, make new ones
    return me


@app.post("/api/auth/logout")
def logout(response: Response, request: Request, conn=Depends(get_conn)):
    token = request.cookies.get(COOKIE) or ""
    if token and security.read_session(token):  # end it on the server too, not only in this browser
        db.revoke_session(conn, token, security.SESSION_DAYS)
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


# ------------------------------------------------------------------ Continue with Google / GitHub / LinkedIn
def _site(request: Request) -> str:
    """The site address the browser uses (the redirect URL registered with the provider must match exactly).
    The admin's site address when set; else (a local install) the host the request came through."""
    if configured := mailer.configured_app_url():
        return configured
    peer = request.client.host if request.client else ""
    host = (request.headers.get("x-forwarded-host") if _is_local(peer) else None) or request.headers.get("host", "")
    proto = (request.headers.get("x-forwarded-proto") if _is_local(peer) else None) or request.url.scheme
    return f"{proto.split(',')[0].strip()}://{host.split(',')[0].strip()}"


def _oauth_fail(message: str) -> RedirectResponse:
    resp = RedirectResponse(f"/login?{urlencode({'oauth_error': message[:200]})}", status_code=303)
    resp.delete_cookie(oauth.STATE_COOKIE, path="/api/auth/oauth")
    return resp


@app.get("/api/auth/oauth/providers")
def oauth_providers():
    """The login buttons to show (only providers the admin set up)."""
    cached = oauth.enabled_cached()
    if cached is not None:
        return {"providers": cached}
    try:
        conn = db.connect()
        try:
            return {"providers": oauth.enabled(conn)}
        finally:
            conn.close()
    except Exception:  # noqa: BLE001
        stale = oauth.enabled_cached(allow_stale=True)
        return {"providers": stale if stale is not None else oauth.enabled_from_env()}


@app.get("/api/auth/oauth/{provider}/start")
def oauth_start(provider: str, request: Request, next: str = Query("/dashboard", max_length=300),
                conn=Depends(get_conn)):
    if provider not in oauth.PROVIDERS or not all(oauth.credentials(conn, provider)):
        return _oauth_fail("That sign-in option isn't available.")
    state, nonce = oauth.make_state(provider, oauth.safe_next(next))
    resp = RedirectResponse(oauth.authorize_url(conn, provider, _site(request), state), status_code=303)
    resp.set_cookie(oauth.STATE_COOKIE, nonce, max_age=oauth.STATE_MINUTES * 60, httponly=True,
                    samesite="lax", secure=_cookie_secure(), path="/api/auth/oauth")
    return resp


@app.get("/api/auth/oauth/{provider}/callback")
def oauth_callback(provider: str, request: Request, code: str = Query("", max_length=2000),
                   state: str = Query("", max_length=2000), error: str = Query("", max_length=200),
                   conn=Depends(get_conn)):
    if provider not in oauth.PROVIDERS:
        return _oauth_fail("That sign-in option isn't available.")
    if error or not code:  # the person pressed Cancel on the provider's page
        return _oauth_fail(f"{oauth.PROVIDERS[provider].name} sign-in was cancelled.")
    ip = _client(request)
    try:
        next_path = oauth.read_state(state, request.cookies.get(oauth.STATE_COOKIE), provider)
        email, name = oauth.profile(conn, provider, code, _site(request))
        if not db.user_by_email(conn, email):
            SIGNUP_LIMITER.check(ip)
        uid, is_new = account.oauth_login(conn, email, name)
    except HTTPException as e:
        return _oauth_fail(str(e.detail))
    except (oauth.OAuthError, AccountError) as e:
        return _oauth_fail(str(e))
    if is_new:
        SIGNUP_LIMITER.fail(ip)
        account.record_terms(conn, uid, "google")  # every Google button has "you agree to our Terms" next to it
    geo.remember(conn, uid, ip, signup=is_new)
    u = db.user_by_id(conn, uid)
    # Admins land on the admin panel (as with an email login), others where they were going.
    dest = "/admin" if u["role"] == "admin" and not u["act_as_user"] and next_path == "/dashboard" else next_path
    auth = db.user_auth_by_id(conn, uid)
    if account.uses_mfa(auth):
        # Google proved the email, not the second factor: ask for the authenticator code first.
        resp = RedirectResponse(f"/login?{urlencode({'mfa': '1', 'next': dest})}", status_code=303)
        resp.delete_cookie(oauth.STATE_COOKIE, path="/api/auth/oauth")
        resp.set_cookie(MFA_COOKIE, security.create_mfa_token(uid, auth["session_epoch"]), max_age=5 * 60,
                        httponly=True, samesite="lax", secure=_cookie_secure(), path="/api/auth/mfa")
        return resp
    db.touch_user(conn, uid)
    resp = RedirectResponse(dest, status_code=303)
    resp.delete_cookie(oauth.STATE_COOKIE, path="/api/auth/oauth")
    _set_session(resp, conn, uid)
    return resp


@app.get("/api/auth/me")
def me(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return _me(conn, uid)


# Which AI assistant a new account came from (the browser remembers the first AI visit; lib/analytics.ts).
AI_SOURCES = {"chatgpt", "perplexity", "claude", "gemini", "copilot", "deepseek", "grok", "meta_ai", "you", "phind", "andi"}
AI_TOUCH_MAX_AGE = timedelta(days=2)   # only a new account: an old user arriving from ChatGPT is not an AI sign-up


class AiTouchBody(BaseModel):
    source: str = Field(max_length=30)
    landing: str = Field(default="", max_length=300)


@app.post("/api/auth/ai-touch")
def ai_touch(body: AiTouchBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    source = body.source.strip().lower()
    if source not in AI_SOURCES:
        raise HTTPException(400, "Unknown source.")
    landing = body.landing.split("?", 1)[0].split("#", 1)[0].strip()[:200]
    if not landing.startswith("/") or landing.startswith("//"):
        landing = ""
    u = conn.execute("SELECT created_at, ai_source FROM users WHERE id = ?", (uid,)).fetchone()
    created = datetime.fromisoformat(u["created_at"]) if u and u["created_at"] else None
    if not u or u["ai_source"] or not created or datetime.now() - created.replace(tzinfo=None) > AI_TOUCH_MAX_AGE:
        return {"saved": False}
    conn.execute("UPDATE users SET ai_source = ?, ai_landing = ? WHERE id = ? AND ai_source IS NULL",
                 (source, landing or None, uid))
    conn.commit()
    return {"saved": True}


class FirstTouchBody(BaseModel):
    source: str = Field(max_length=100)
    medium: str = Field(default="", max_length=100)
    campaign: str = Field(default="", max_length=150)
    referrer: str = Field(default="", max_length=255)
    landing: str = Field(default="", max_length=500)


def _tag(v: str, n: int = 60) -> str:
    """A source / medium / campaign tag: lower case letters, digits and . _ - only."""
    return re.sub(r"[^a-z0-9._-]+", "_", (v or "").strip().lower()).strip("_")[:n]


@app.post("/api/auth/first-touch")
def first_touch(body: FirstTouchBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """How a new account found us: the first visit in this browser (lib/analytics.ts trackFirstTouchOnce): utm tags,
    else the referring site (google, linkedin, whatsapp...), else 'direct'. Kept once, for an account made in the
    last two days (an old user's visit is not a sign-up source)."""
    source = _tag(body.source)
    if not source:
        raise HTTPException(400, "Missing source.")
    landing = body.landing.split("?", 1)[0].split("#", 1)[0].strip()[:200]
    if not landing.startswith("/") or landing.startswith("//"):
        landing = ""
    referrer = re.sub(r"[^a-z0-9.-]", "", (body.referrer or "").strip().lower())[:120]  # a host name only
    u = conn.execute("SELECT created_at, signup_source FROM users WHERE id = ?", (uid,)).fetchone()
    created = datetime.fromisoformat(u["created_at"]) if u and u["created_at"] else None
    if not u or u["signup_source"] or not created or datetime.now() - created.replace(tzinfo=None) > AI_TOUCH_MAX_AGE:
        return {"saved": False}
    conn.execute("""UPDATE users SET signup_source = ?, signup_medium = ?, signup_campaign = ?, signup_referrer = ?,
                    signup_landing = ? WHERE id = ? AND signup_source IS NULL""",
                 (source, _tag(body.medium) or None, _tag(body.campaign, 100) or None, referrer or None,
                  landing or None, uid))
    conn.commit()
    return {"saved": True}


class ForgotBody(BaseModel):
    email: str = Field(max_length=254)


class ResetBody(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=200)


class TokenBody(BaseModel):
    token: str = Field(max_length=200)


@app.post("/api/auth/forgot")
def forgot_password(body: ForgotBody, request: Request, conn=Depends(get_conn)):
    """Always the same answer, so nobody can find out which emails have accounts."""
    if not mailer.auth_configured():  # the same for every address, so it reveals nothing about accounts
        raise HTTPException(503, "Password reset by email isn't set up on this server yet. "
                                 "Please contact the admin to reset your password.")
    key = f"forgot|{body.email.strip().lower()}|{_client(request)}"
    EMAIL_LIMITER.check(key)
    EMAIL_LIMITER.fail(key)
    account.request_password_reset(conn, body.email)
    return {"ok": True, "message": "If an account exists for that email, we sent a link to reset the password."}


@app.post("/api/auth/reset")
def reset_password(body: ResetBody, response: Response, conn=Depends(get_conn)):
    try:
        uid = account.reset_password(conn, body.token, body.password)
    except AccountError as e:
        raise HTTPException(400, str(e)) from e
    if db.user_by_id(conn, uid)["disabled"]:
        return {"ok": True}
    MFA_DAY_LIMITER.reset(f"mfa|{uid}")  # the lockout email says a reset is the way back in
    auth = db.user_auth_by_id(conn, uid)
    if account.uses_mfa(auth):
        # The reset link proves the mailbox, not the authenticator: the new password is saved, but the session
        # waits for the code, as at a normal login (else a hacked mailbox would skip an admin's 2-step login).
        return {"ok": True, "mfa_required": True, "mfa_token": security.create_mfa_token(uid, auth["session_epoch"])}
    _set_session(response, conn, uid)  # new epoch: other devices are now logged out
    return _me(conn, uid)


class EmailOtpVerifyBody(BaseModel):
    code: str = Field(min_length=4, max_length=12)


class EmailOtpSendBody(BaseModel):
    keep: bool = False  # the popup opened by itself: send only if no earlier code still works


@app.post("/api/auth/email-otp/send")
def send_email_otp(body: EmailOtpSendBody | None = None, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    try:
        return email_otp.send(conn, uid, keep=bool(body and body.keep))
    except email_otp.EmailOtpError as e:
        raise HTTPException(e.status, str(e)) from e


@app.post("/api/auth/email-otp/verify")
def verify_email_otp(body: EmailOtpVerifyBody, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    try:
        email_otp.verify(conn, uid, body.code)
    except email_otp.EmailOtpError as e:
        raise HTTPException(e.status, str(e)) from e
    return {"ok": True, "user": _me(conn, uid)}


class EmailChangeBody(BaseModel):
    email: str = Field(max_length=254)
    email_sure: bool | None = None


EMAIL_CHANGE_LIMITER = LoginLimiter(window=3600, max_fails=15, message="Too many tries. Please try again in an hour.")


@app.post("/api/auth/email-otp/change")
def change_unverified_email(body: EmailChangeBody, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """A wrong address typed at sign-up: correct it in the same account and send the code there."""
    EMAIL_CHANGE_LIMITER.check(str(uid))
    EMAIL_CHANGE_LIMITER.fail(str(uid))
    try:
        return email_otp.change_email(conn, uid, body.email, sure=body.email_sure)
    except email_otp.EmailOtpError as e:
        raise HTTPException(e.status, str(e)) from e


@app.get("/api/auth/email-otp/status")
def email_otp_status(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    try:
        return email_otp.status(conn, uid)
    except email_otp.EmailOtpError as e:
        raise HTTPException(e.status, str(e)) from e


@app.post("/api/email/resend-webhook")
async def resend_webhook(request: Request, conn=Depends(get_conn)):
    """Resend -> us: an account email was delivered, delayed or bounced. Signed with the admin's signing secret."""
    body = await request.body()
    try:
        known = await run_in_threadpool(lambda: mailer.resend_event(
            conn, body, request.headers, platform_settings.key(conn, "resend_webhook_secret") or ""))
    except mailer.WebhookError as e:
        raise HTTPException(400, str(e)) from e
    return {"ok": True, "known": known}


@app.post("/api/auth/verify")
def verify_email(body: TokenBody, conn=Depends(get_conn)):
    try:
        uid = account.verify_email(conn, body.token)
    except AccountError as e:
        raise HTTPException(400, str(e)) from e
    return {"ok": True, "email": db.user_by_id(conn, uid)["email"]}


@app.post("/api/auth/resend-verification")
def resend_verification(request: Request, uid: int = Depends(current_user), conn=Depends(get_conn)):
    if db.user_by_id(conn, uid)["email_verified"]:
        return {"ok": True, "message": "Your email is already confirmed."}
    if not mailer.auth_configured():
        raise HTTPException(503, "Email isn't set up on this server, so no confirmation link can be sent. "
                                 "Confirmation is not required until it is.")
    key = f"verify|{uid}|{_client(request)}"
    EMAIL_LIMITER.check(key)
    EMAIL_LIMITER.fail(key)
    account.send_verification(conn, uid)
    return {"ok": True, "message": "Confirmation link sent. Check your inbox (and spam folder)."}


# ================================================================== mobile number (SMS code)
class PhoneBody(BaseModel):
    phone: str = Field(max_length=24)


class PhoneCodeBody(BaseModel):
    code: str = Field(max_length=12)


# Each SMS costs money: 15 code requests per visitor address per hour (agent/sms_otp.py limits each account/number)
PHONE_IP_LIMITER = LoginLimiter(window=3600, max_fails=15, message="Too many codes asked for from your network. "
                                                                   "Try again in an hour.")
PHONE_CODE_LIMITER = LoginLimiter(max_fails=15, message="Too many wrong codes. Try again in 15 minutes.")


@app.post("/api/auth/phone/send")
def phone_send(body: PhoneBody, request: Request, uid: int = Depends(current_user), conn=Depends(get_conn)):
    ip = _client(request)
    PHONE_IP_LIMITER.check(ip)
    try:
        out = sms_otp.send(conn, uid, body.phone, ip)
    except sms_otp.OtpError as e:
        raise HTTPException(e.status, str(e)) from e
    PHONE_IP_LIMITER.fail(ip)  # counts codes sent
    return {"ok": True, **out}


@app.post("/api/auth/phone/verify")
def phone_verify(body: PhoneCodeBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    key = f"phone|{uid}"
    PHONE_CODE_LIMITER.check(key)
    try:
        sms_otp.verify(conn, uid, body.code)
    except sms_otp.OtpError as e:
        PHONE_CODE_LIMITER.fail(key)
        raise HTTPException(e.status, str(e)) from e
    PHONE_CODE_LIMITER.reset(key)
    return _me(conn, uid)


# ================================================================== email: unsubscribe and the contact form
@app.get("/api/email/unsubscribe")
def unsubscribe_check(u: int, t: str = "", k: str = "", conn=Depends(get_conn)):
    """For the /unsubscribe page: is the link valid, and are emails still on? Changes nothing (mail scanners open
    links, so only a POST unsubscribes)."""
    user = db.user_by_id(conn, u) if security.check_unsubscribe(u, t) else None
    if not user:
        raise HTTPException(400, "This unsubscribe link is not valid. Turn emails off in Settings -> Daily search.")
    return {"ok": True, "email": mailer._mask(user["email"]), "kind": "tips" if k == "tips" else "all",
            "subscribed": bool(auto_emails.consent(conn, u)) if k == "tips" else _emails_on(conn, u)}


@app.post("/api/email/unsubscribe")
def unsubscribe(u: int, t: str = "", k: str = "", conn=Depends(get_conn)):
    """One-click unsubscribe (RFC 8058: mail apps POST here from the List-Unsubscribe header) and the button on the
    /unsubscribe page: turns off the daily job emails, announcements and reminders; from a reminder (k=tips), only
    the reminders. Settings -> Daily search turns them on again."""
    user = db.user_by_id(conn, u) if security.check_unsubscribe(u, t) else None
    if not user:
        raise HTTPException(400, "This unsubscribe link is not valid. Turn emails off in Settings -> Daily search.")
    # always record the "no" (also when never asked): admin notice emails check it too
    auto_emails.set_consent(conn, u, False, "unsubscribe")
    if k != "tips" and _emails_on(conn, u):
        cfg = account.context(conn, u).cfg
        cfg.setdefault("schedule", {})["email_digest"] = False
        account.save_config(conn, u, cfg)
        log.info("email.unsubscribed user=%s", u)
    return {"ok": True, "email": mailer._mask(user["email"]), "kind": "tips" if k == "tips" else "all",
            "subscribed": False}


def _emails_on(conn, uid: int) -> bool:
    row = conn.execute("SELECT config_json FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
    try:
        return bool(json.loads((row["config_json"] if row else None) or "{}").get("schedule", {}).get("email_digest", True))
    except ValueError:
        return True


CONTACT_TOPICS = {"account": "Account or login", "coins": "Sparks and payments", "refund": "Refund",
                  "extension": "Chrome extension", "privacy": "Privacy or my data",
                  "careers": "Careers / role application", "other": "Something else"}
# A contact message costs a Brevo email and lands in the support inbox: 3 per visitor per hour, 100 a day in all.
CONTACT_LIMITER = LoginLimiter(window=3600, max_fails=3, message="You've sent a few messages already. "
                                                                  "Please wait an hour, or email us directly.")
CONTACT_DAILY_MAX = 100


class ContactBody(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=200)
    topic: str = Field(default="other", max_length=32)
    message: str = Field(min_length=10, max_length=5000)
    website: str = Field(default="", max_length=200)  # honeypot: hidden from people, filled in by bots


@app.post("/api/contact")
def contact(body: ContactBody, request: Request, conn=Depends(get_conn)):
    """The Contact page form: emails the message to the support inbox (Brevo), with Reply-To set to the sender so
    the team answers with a plain reply. Nothing is sent back to the address given (it could be anyone's)."""
    name = " ".join(body.name.split())
    addr = body.email.strip().lower()
    if not name:
        raise HTTPException(400, "Enter your name.")
    if not re.fullmatch(r"[^@\s<>\",;]+@[^@\s<>\",;]+\.[a-z]{2,}", addr):
        raise HTTPException(400, "Enter a valid email address, so we can reply.")
    text = body.message.strip()
    if len(text) < 10:
        raise HTTPException(400, "Write a little more (at least 10 characters).")
    if body.website.strip():  # a bot filled the hidden field: answer as if sent, send nothing
        log.info("contact.honeypot ip=%s", _client(request))
        return {"ok": True}
    st = platform_settings.settings(conn)
    if not st.get("contact_form_enabled", True):
        raise HTTPException(503, "The contact form is turned off right now. Please email us at the address on this page.")
    inbox = mailer.support_inbox()
    if not mailer.general_configured() or not inbox:
        raise HTTPException(503, "The contact form isn't available right now. Please email us at the address on "
                                 "this page.")
    key = f"contact|{_client(request)}"
    CONTACT_LIMITER.check(key)
    since = (datetime.now() - timedelta(days=1)).isoformat(timespec="seconds")
    if conn.execute("SELECT COUNT(*) FROM email_queue WHERE kind = 'contact' AND created_at >= ?",
                    (since,)).fetchone()[0] >= CONTACT_DAILY_MAX:
        raise HTTPException(429, "We're getting a lot of messages right now. Please email us directly.")
    CONTACT_LIMITER.fail(key)
    topics_map = {t["id"]: t["label"] for t in platform_settings.contact_topics_for(st)}
    topic_id = body.topic if body.topic in topics_map else "other"
    topic = topics_map.get(topic_id) or CONTACT_TOPICS.get(topic_id, CONTACT_TOPICS["other"])
    account_note = "has an ApplyAlter account" if db.user_by_email(conn, addr) else "no account with this email"
    template = {
        "headline": f"Message from {name}",
        "blocks": [
            {
                "type": "kv",
                "rows": [
                    ("From", f"{name} <{addr}> ({account_note})"),
                    ("Topic", topic),
                ],
            },
            {"type": "quote", "text": text},
            {"type": "muted", "text": f"Reply directly to this email to answer {name}."},
        ],
    }
    mailer.send_general_email(
        inbox, f"[Contact] {topic} - {name}"[:150],
        f"From: {name} <{addr}> ({account_note})\nTopic: {topic}\n\n{text}\n\n"
        "Reply to this email to answer them.",
        kind="contact", reply_to=addr, template=template)
    db.insert_contact_message(conn, name=name, email=addr, topic_id=topic_id, topic_label=topic, message=text, emailed=True)
    return {"ok": True}


# ================================================================== runs (one at a time per user)
RUNS = runs.RUNS  # kept here for tests and tools that inspect run state


class RunRequest(BaseModel):
    use_ai: bool = True
    first: bool = False  # right after setup: also AI-score the best jobs found, so the list opens in a real order


def _counted(kind: str, ok: bool) -> str:
    """Usage kind to record: a failed AI call keeps its cost on record (admin costs) under '<kind>_failed',
    which no plan counts, so the user doesn't lose a score or an application to an error."""
    return kind if ok else f"{kind}_failed"


def _welcome(conn, ctx) -> None:
    """The welcome coins, once the account may use AI (email confirmed when that is required)."""
    if not ctx.coin_free and account.gate(conn, db.user_by_id(conn, ctx.user_id)) is None:
        coins.ensure_signup(conn, ctx.user_id)


def _charge(conn, ctx, kind: str, job_id: int | None = None) -> int | None:
    """Take the coins for one AI action before it runs (agent/coins.py); 402 when the user hasn't enough.
    Returns the spend id: pass it to coins.refund() if the AI call fails, so the user loses nothing."""
    _welcome(conn, ctx)
    try:
        return coins.spend(conn, ctx.user_id, kind, job_id=job_id, is_admin=ctx.coin_free)
    except coins.NotEnoughCoins as e:
        raise HTTPException(402, str(e)) from e


def _settle_ai(conn, ctx, kind: str, charge: int | None, ai, *, job_id: int | None = None,
               already_taken: int | None = None, extra_usd: float = 0.0) -> dict:
    """Deduct any extra sparks required by actual token cost above the upfront minimum, capped at the
    user's balance (any remainder is absorbed by the platform)."""
    if ctx.coin_free or (charge is None and already_taken is None):
        return {"charged": 0, "extra": 0, "needed": 0, "absorbed": 0}
    return coins.settle_extra(
        conn, ctx.user_id, kind,
        usd=(ai.llm.cost.usd or 0.0) + extra_usd,
        ledger_id=charge,
        already_taken=already_taken,
        job_id=job_id,
        is_admin=ctx.coin_free,
    )


@app.post("/api/run")
def start_run(body: RunRequest, request: Request, uid: int = Depends(current_user), conn=Depends(get_conn)):
    ctx = account.context(conn, uid)
    if not search_ready(ctx.cfg):
        raise HTTPException(400, "Tell the agent what to search for first: add your target role in Settings "
                                 "(or upload your resume and we'll fill it in).")
    # Searches don't run AI: a job gets its AI score when the user asks for it (coins.py). The one exception is the
    # first search after setup, whose screen says so before it starts. Once per account: going through setup again
    # must not spend sparks again.
    first = body.first and not conn.execute(
        "SELECT 1 FROM jobs WHERE user_id = ? AND score IS NOT NULL LIMIT 1", (uid,)).fetchone()
    snap = runs.begin(uid, trigger="first" if first else "manual")
    if snap is None:
        raise HTTPException(409, "A run is already in progress.")
    runs.start_background(ctx, False, client=activity.client_of(request),
                          score=(lambda c, job_id: _score_one(c, uid, job_id)) if first else None)
    return snap


@app.get("/api/run")
def run_status(uid: int = Depends(current_user)):
    return runs.status(uid)  # this process's run, or the saved one (also after a restart; agent/runs.py)


# ================================================================== jobs
def _job_dict(row, full: bool = False) -> dict:
    d = dict(row)
    d.pop("user_id", None)
    d["company"] = people.display_company(d.get("company") or "")  # board slugs ("okta") read as names
    for k in ("skill_matches", "matching", "missing", "ai_flags"):
        try:
            d[k] = json.loads(d[k]) if d.get(k) else []
        except json.JSONDecodeError:
            d[k] = []
    d.pop("apply_meta", None)  # internal: feeds the results page only
    d["has_kit"] = bool(d.get("kit"))
    for k in ("tailored_resume", "cover_letter", "hr_email", "interview_prep"):
        d[f"has_{k}"] = bool(d.get(k))
    for k in ("tailored_resume", "tailor_audit", "hr_email", "interview_prep", "mock_history"):  # stored as JSON
        if full and d.get(k):
            try:
                d[k] = json.loads(d[k])
            except json.JSONDecodeError:
                d[k] = None
    if full and isinstance(d.get("tailored_resume"), dict):
        # resumes saved before the years check: the summary's "N+ years" follows the job dates here too
        tr = d["tailored_resume"]
        if isinstance(tr.get("summary"), str) and isinstance(tr.get("experience"), list):
            tr["summary"] = _fix_years(tr["summary"], [e for e in tr["experience"] if isinstance(e, dict)])
        # The match card judged the master resume; this is the same card for the tailored one. Skills are re-counted
        # on every read (free), the score comes from the re-score after the last tailor/refine.
        ta0 = d.get("tailor_audit") if isinstance(d.get("tailor_audit"), dict) else {}
        ts = ta0.get("tailored_score")
        score = ts.get("score") if isinstance(ts, dict) else None
        d["tailored_match"] = {
            **tailored_skill_match(d["tailored_resume"], [*d["matching"], *d["missing"]]),
            "score": score,
            "reason": ts.get("reason", "") if isinstance(ts, dict) else "",
            # no score yet, or the resume changed after it (edits, a free reuse, a failed re-score): the panel
            # and the site offer "Check the new score" (POST /api/jobs/{id}/resume/rescore)
            "stale": score is None or bool(ta0.get("tailored_score_stale")),
        }
    if full and isinstance(d.get("tailor_audit"), dict):
        ta = d["tailor_audit"]
        d["tailor_audit"] = {
            "session_id": ta.get("session_id"),
            "consumed": bool(ta.get("consumed")),
            "audit": ta.get("audit"),
            "coverage": ta.get("coverage"),
            "issues": ta.get("issues") or [],
            "refinements_left": int(ta.get("refinements_left") if ta.get("refinements_left") is not None else (3 if d.get("tailored_resume") else 0)),
        }
    return d


def _jobs_out(conn, uid: int, rows, full: bool = False) -> list[dict]:
    """Job dicts with the fake-hiring check ("trust") added. The check reads the description,
    so it runs before list views drop the long fields."""
    out = trust.annotate(conn, uid, [_job_dict(r, full) for r in rows])
    # Jobs this user added by hand: in review (only they see it), shared with everyone, or kept private.
    shared = db.submission_states(conn, uid) if any(d.get("source") == "manual" for d in out) else {}
    for d in out:
        st = shared.get(d.get("id"))
        d["share_status"] = st[0] if st else None
        d["share_reason"] = st[1] if st else ""
    if not full:
        for d in out:
            for k in ("description", "kit", "tailored_resume", "tailor_audit", "cover_letter", "hr_email", "interview_prep", "mock_history"):
                d.pop(k, None)
    return out


@app.get("/api/jobs")
def list_jobs(status: Status | None = None, min_score: int | None = None, tracked: bool = False,
              tailored: bool = False, limit: int | None = Query(default=None, ge=1, le=1000),
              uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The job list (newest 300 by score). tracked=1: every Tracker job (applied and later, no cap of 300: a
    user with many searched jobs must never lose an application); tailored=1: jobs with a tailored resume."""
    cap = limit or (1000 if tracked else 300)
    rows = db.search(conn, uid, status, min_score, limit=cap, tracked=tracked, tailored=tailored)
    return _jobs_out(conn, uid, rows)


# Query parameters that name the job itself; every other one (src, sid, refId, utm_...) is tracking that changes
# each visit, so it is left out when comparing links.
_JOB_ID_PARAMS = {"jk", "vjk", "currentjobid", "jobid", "job_id", "gh_jid", "id", "jid", "lever-via", "reqid"}


def _link_key(url: str) -> str:
    """A job link without tracking: origin + path + only the query keys that pick the job."""
    try:
        p = urlparse((url or "").strip())
    except ValueError:
        return ""
    if not p.scheme or not p.netloc:
        return ""
    keep = sorted((k.lower(), v) for k, v in parse_qsl(p.query) if k.lower() in _JOB_ID_PARAMS)
    q = "&".join(f"{k}={v}" for k, v in keep)
    return f"{p.netloc.lower()}{p.path.rstrip('/')}" + (f"?{q}" if q else "")


def _find_saved_job(conn, uid: int, url: str, title: str, company: str, location: str):
    """The user's job this post already is: same link (tracking ignored), else same title + company + city.
    Searches every saved job, not only the first page the list shows."""
    url = (url or "").strip()
    if url:
        row = conn.execute("SELECT id FROM jobs WHERE user_id = ? AND url = ? AND url != ''", (uid, url)).fetchone()
        if row:
            return row
    key = _link_key(url)
    if not title and not key:
        return None
    from .dedupe import _same_company, city_key, company_core, title_key

    t_key, c_key, comp_core = title_key(title or ""), city_key(location or ""), company_core(company or "")
    for r in conn.execute("SELECT id, url, title, company, location FROM jobs WHERE user_id = ?", (uid,)):
        if key and r["url"] and _link_key(r["url"]) == key:
            return r
        if title and company and title_key(r["title"]) == t_key and city_key(r["location"]) == c_key \
                and _same_company(comp_core, company_core(r["company"])):
            return r
    return None


class FindJobBody(BaseModel):
    url: str = Field(default="", max_length=2000)
    title: str = Field(default="", max_length=200)
    company: str = Field(default="", max_length=120)
    location: str = Field(default="", max_length=120)


@app.get("/api/jobs/counts")
def job_counts(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """How many jobs per status, one small query: the extension's tab counts and the Tracker's "Show all N" need
    only these, not the 300-row list. Declared before /api/jobs/{job_id} so "counts" isn't read as an id."""
    counts = db.counts(conn, uid)
    return {"counts": counts, "total": sum(counts.values())}


@app.get("/api/jobs/start-list")
def job_start_list(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The jobs "Start" goes through one by one, best first, with the user's roles and how many jobs each has
    (dashboard.start_list). Declared before /api/jobs/{job_id}, as "counts" is."""
    from . import dashboard

    cfg = account.context(conn, uid).cfg
    threshold = int((cfg.get("ai") or {}).get("show_min_score") or 60)
    return dashboard.start_list(conn, uid, threshold, (cfg.get("search") or {}).get("keywords") or [], _jobs_out)


@app.post("/api/jobs/find")
def find_saved_job_post(body: FindJobBody, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Is the job open in the extension's tab already saved? {"id": n} or {"id": null}. A POST body, so the page
    address never lands in a query string (access logs keep those). Declared before /api/jobs/{job_id}."""
    row = _find_saved_job(conn, uid, body.url, body.title, body.company, body.location)
    return {"id": row["id"] if row else None}


@app.get("/api/jobs/find")
def find_saved_job(url: str = "", title: str = "", company: str = "", location: str = "",
                   uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The same for extensions older than 3.12.3 (address in the query string)."""
    row = _find_saved_job(conn, uid, url[:2000], title[:200], company[:120], location[:120])
    return {"id": row["id"] if row else None}


class SeedPreviewBody(BaseModel):
    role: str = Field(default="", max_length=60)
    city: str = Field(default="", max_length=60)
    # True only when the visitor clicked that chip: an auto-picked role (top of the list) or detected city still
    # seeds starter jobs, but is never saved as their search.
    chose_role: bool = False
    chose_city: bool = False


@app.post("/api/jobs/seed-from-preview")
def seed_from_preview(body: SeedPreviewBody, request: Request,
                      uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Populate a brand-new user's empty workspace from job_pool based on the Role + City picked at /signup.
    Never touches existing live users who already have jobs or reviewed their search settings."""
    existing = conn.execute("SELECT 1 FROM jobs WHERE user_id = ? LIMIT 1", (uid,)).fetchone()
    if existing:
        return {"ok": True, "seeded": 0}
    try:  # an account that empties its list could otherwise re-seed (a big pool read) on every call
        SEED_LIMITER.check(f"u{uid}")
    except HTTPException:
        return {"ok": True, "seeded": 0}
    SEED_LIMITER.fail(f"u{uid}")

    detected = geo.lookup(_client(request))
    det_city = (detected or {}).get("city") or (detected or {}).get("region")
    role_slug = body.role.strip().lower()
    city_slug = body.city.strip().lower()
    role_obj = seo_jobs.ROLE_BY_SLUG.get(role_slug)
    city_obj = seo_jobs.CITY_BY_SLUG.get(city_slug)

    ctx = account.context(conn, uid)
    cfg = ctx.cfg
    meta0 = cfg.get("meta") or {}
    if role_obj and body.chose_role and not meta0.get("search_reviewed") and not meta0.get("from_resume"):
        new_cfg = dict(cfg)
        search = dict(cfg.get("search") or {})
        search["keywords"] = [role_obj.name]
        if body.chose_city and city_slug == "remote":
            search["locations"] = []
            search["remote_ok"] = True
        elif body.chose_city and city_obj and city_slug != "india":
            search["locations"] = [city_obj.name]
            search["remote_ok"] = True
        new_cfg["search"] = search
        meta = dict(meta0)
        # Not search_reviewed: that would stop a later resume upload from filling role, skills and experience
        # (personalize.may_personalize). from_preview keeps the role on screen until then (blank_template_search).
        meta["from_preview"] = True
        new_cfg["meta"] = meta
        try:
            account.save_config(conn, uid, new_cfg)
        except ConfigError:
            pass

    seeded = seo_jobs.seed_starter_jobs(conn, uid, role_slug or None, city_slug or None,
                                        detected_city=det_city, limit=18)
    return {"ok": True, "seeded": seeded}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: int, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    out = _jobs_out(conn, uid, [row], full=True)[0]
    if out.get("tailored_resume"):
        out["master_resume"] = _best_master_resume_struct(conn, uid)
    return out


class JobReport(BaseModel):
    reason: Literal["scam", "not_hiring", "closed"] | None = None  # None withdraws the report


@app.post("/api/jobs/{job_id}/report")
def report_job(job_id: int, body: JobReport, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Flag fake hiring. Reports are shared: other users with the same job see them."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    db.report_job(conn, uid, row["job_key"], body.reason)
    if body.reason and row["status"] in ("new", "shortlisted"):
        db.set_status(conn, uid, job_id, "skipped", f"reported: {trust.REPORT_REASONS[body.reason]}")
    return _jobs_out(conn, uid, [db.get(conn, uid, job_id)], full=True)[0]


class StatusUpdate(BaseModel):
    status: Status
    note: str = Field(default="", max_length=500)


class Replied(BaseModel):
    replied: bool = True


@app.post("/api/jobs/{job_id}/replied")
def mark_replied(job_id: int, body: Replied, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """"They answered" (a recruiter replied, before any interview). Counts toward the reply rate."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not row["applied_at"]:
        raise HTTPException(400, "Mark the job as applied first.")
    db.set_replied(conn, uid, job_id, body.replied)
    return _jobs_out(conn, uid, [db.get(conn, uid, job_id)])[0]


# ---------------------------------------------------------------- add a job by hand (any site)
LOOKUPS: dict[int, list[float]] = {}
LOOKUPS_PER_HOUR = 30


class LinkIn(BaseModel):
    url: str = Field(min_length=8, max_length=2000)


@app.post("/api/jobs/lookup")
def lookup_job(body: LinkIn, uid: int = Depends(current_user)):
    """Read title/company/location/description from a job link (structured data on the page). Saves nothing."""
    now = time.time()
    recent = [t for t in LOOKUPS.get(uid, []) if now - t < 3600]
    if len(recent) >= LOOKUPS_PER_HOUR:
        raise HTTPException(429, "Too many links in the last hour. Paste the job description instead.")
    LOOKUPS[uid] = recent + [now]
    try:
        return jobpage.read(body.url)
    except jobpage.JobPageError as e:
        raise HTTPException(422, str(e)) from e


class ManualJob(BaseModel):
    url: str = Field(default="", max_length=2000)
    title: str = Field(min_length=2, max_length=200)
    company: str = Field(min_length=1, max_length=120)
    location: str = Field(default="", max_length=120)
    description: str = Field(min_length=80, max_length=20000)
    posted: str = Field(default="", max_length=40)
    score: bool = True  # False = "save for later": keep it now, score when the user opens it (no AI use yet)
    applied: bool = False  # Tracker "+ Add application": already applied somewhere else, so it goes to Applied


@app.post("/api/jobs/manual")
def add_manual_job(body: ManualJob, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Save a job the user found anywhere (Naukri, Instahyre, a company site...), then score it if AI is set up."""
    url = body.url.strip()
    if url and not re.match(r"^https?://", url, re.I):
        raise HTTPException(400, "The link must start with http:// or https://")
    # Same job already saved (by the agent or by hand)? Open that one instead of making a copy.
    existing = _find_saved_job(conn, uid, url, body.title, body.company, body.location)
    if existing:
        cur_row = db.get(conn, uid, existing["id"])
        new_desc = body.description.strip()
        old_desc = (cur_row["description"] or "").strip() if cur_row else ""
        note = "You already have this job saved."
        if len(new_desc) >= 300 and len(new_desc) > len(old_desc) + 120:
            db.update_job_details(conn, uid, existing["id"], description=new_desc)
            cur_row = db.get(conn, uid, existing["id"])
            note = "Already saved — updated with the fuller description."
        if body.applied and cur_row["status"] not in db.TRACKED_STATUSES:  # never pull an interview back to applied
            db.set_status(conn, uid, existing["id"], "applied")
            cur_row = db.get(conn, uid, existing["id"])
            note = "You already had this job. It is now under Applied."
        return {"job": _jobs_out(conn, uid, [cur_row])[0], "duplicate": True,
                "scored": False, "note": note}
    sid = hashlib.sha1((url or f"{body.title}|{body.company}|{body.description[:500]}").encode()).hexdigest()[:16]
    job = Job(source="manual", source_id=sid, title=body.title.strip(), company=body.company.strip(),
              location=body.location.strip(), url=url, description=body.description.strip(), posted=body.posted.strip())
    ctx = account.context(conn, uid)
    job_id = db.insert_job(conn, uid, job, skill_matches(job, ctx.cfg["search"].get("skills", [])))
    if not job_id:  # same key already there
        row = conn.execute("SELECT id FROM jobs WHERE user_id = ? AND job_key = ?", (uid, job.key)).fetchone()
        return {"job": _jobs_out(conn, uid, [db.get(conn, uid, row["id"])])[0], "duplicate": True,
                "scored": False, "note": "You already have this job saved."}
    db.set_status(conn, uid, job_id, "applied" if body.applied else "shortlisted")
    # Only this user sees it for now; an admin checks it, and once approved it reaches others searching for it.
    db.submit_job(conn, uid, job_id, job)
    if not body.score:
        return {"job": _jobs_out(conn, uid, [db.get(conn, uid, job_id)])[0], "duplicate": False,
                "scored": False, "note": SUBMITTED_NOTE}

    no_sparks = False
    try:
        scored, note = _score_one(conn, uid, job_id)
    except coins.NotEnoughCoins as e:
        # the job is still saved; no_sparks lets the panel ask "Add sparks?" instead of showing this text
        scored, note, no_sparks = False, str(e), True
    return {"job": _jobs_out(conn, uid, [db.get(conn, uid, job_id)])[0], "duplicate": False,
            "scored": scored, "no_sparks": no_sparks,
            "note": (f"Saved and scored. {SUBMITTED_NOTE}" if scored else f"Saved. {note}")}


SUBMITTED_NOTE = ("Only you can see it for now. We'll check it, and once approved, others looking for this role "
                  "get it too.")


def _score_one(conn, uid: int, job_id: int) -> tuple[bool, str]:
    """AI-score one job now, when the user asks. A job is scored once: asking again costs nothing.
    Costs coins (coins rate "score"); raises coins.NotEnoughCoins when the user hasn't enough.
    Returns (scored, why not)."""
    row = db.get(conn, uid, job_id)
    if row and row["score"] is not None:
        return True, ""
    ctx = account.context(conn, uid)
    if not choose(ctx):
        return False, no_key_message(ctx)
    if not ctx.resume:
        return False, pipeline.NO_RESUME_MSG
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        return False, str(e)
    _welcome(conn, ctx)
    charge = coins.spend(conn, uid, "score", job_id=job_id, is_admin=ctx.coin_free)
    ok = False
    try:
        db.save_score(conn, uid, job_id, score_job(ai.llm, ai.scoring_model, ctx.cfg,
                                                  build_system_prompt(ctx.cfg, ctx.resume), row))
        ok = True
        return True, ""
    except (LLMError, ValueError) as e:
        return False, f"Scoring failed: {e}"
    finally:
        db.record_usage(conn, uid, _counted("score", ok), ai.billing, ai.provider, ai.scoring_model, ai.llm.cost,
                        job_id=job_id)
        if not ok:
            coins.refund(conn, charge)
        else:
            _settle_ai(conn, ctx, "score", charge, ai, job_id=job_id)


@app.post("/api/jobs/{job_id}/check-open")
def check_open(job_id: int, force: bool = False, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Is the job still open? Checked at most once a day per job unless force=true (one request to the job page)."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if force or liveness.due(row["live_checked_at"]):
        state, reason = liveness.check(row["url"] or "", row["title"] or "")
        db.set_live(conn, uid, job_id, state, reason)
        row = db.get(conn, uid, job_id)
    return {"state": row["live_state"], "reason": row["live_reason"], "checked_at": row["live_checked_at"]}


class ScoreTopBody(BaseModel):
    limit: int = Field(default=10, ge=1, le=10)


@app.post("/api/jobs/score-top")
def score_top_jobs(body: ScoreTopBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """AI-score up to the top 10 unscored jobs ordered by skill match count (1 Spark per job, refunded on failure)."""
    rows = db.unscored(conn, uid, body.limit)
    if not rows:
        return {"scored": 0, "failed": 0, "no_sparks": False, "remaining": 0, "error": ""}
    scored = 0
    failed = 0
    no_sparks = False
    last_err = ""
    for row in rows:
        try:
            ok, why = _score_one(conn, uid, row["id"])
        except coins.NotEnoughCoins as e:
            no_sparks = True
            last_err = str(e)
            break
        if ok:
            scored += 1
        else:
            failed += 1
            last_err = why
    remaining = len(db.unscored(conn, uid, body.limit))
    return {
        "scored": scored,
        "failed": failed,
        "no_sparks": no_sparks,
        "remaining": remaining,
        "error": last_err if (failed or no_sparks) else "",
    }


@app.post("/api/jobs/{job_id}/score")
def score_one_job(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    if not db.get(conn, uid, job_id):
        raise HTTPException(404, "Job not found")
    try:
        scored, why = _score_one(conn, uid, job_id)
    except coins.NotEnoughCoins as e:
        raise HTTPException(402, str(e)) from e
    if not scored:
        raise HTTPException(400, why)
    return _jobs_out(conn, uid, [db.get(conn, uid, job_id)], full=True)[0]


@app.get("/api/resume/check")
def check_resume(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Free checks on the base resume + a review prompt for the user's own AI assistant (no AI runs here)."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume first.")
    return {"checks": resume_check.checks(ctx.resume),
            "prompt": resume_check.prompt(ctx.resume, ctx.cfg, [s for s, _ in _top_missing(conn, uid)])}


@app.post("/api/resume/review")
def review_resume_ai(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Run an in-app AI deep review on the user's base resume (scores, fixes, bullet rewrites)."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume first.")
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, "resume_review")
    ok = False
    try:
        review = resume_check.ai_review(ai.llm, ai.writing_model, ctx.resume, ctx.cfg,
                                        [s for s, _ in _top_missing(conn, uid)])
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted("resume_review", ok), ai.billing, ai.provider, ai.writing_model, ai.llm.cost)
        if not ok:
            coins.refund(conn, charge)
    _settle_ai(conn, ctx, "resume_review", charge, ai)
    return {"review": review, **admin_cost_fields(conn, uid, ai.llm)}


@app.get("/api/social/post")
def open_to_work_post(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Ready "open to work" posts (LinkedIn + X) from the user's own facts, and a prompt for a richer one. Free."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume first: the post is built from it.")
    name = (db.user_by_id(conn, uid)["name"] or "").strip()
    return {**social.posts(ctx.cfg, ctx.resume, name), "prompt": social.prompt(ctx.cfg, ctx.resume)}


class SocialBrief(BaseModel):
    """Where the post goes, who should notice it and why (Get found page). Without it: LinkedIn + X posts."""
    platform: Literal["linkedin_post", "linkedin_profile", "x", "whatsapp", "recruiter_dm", "other"]
    audience: Literal["recruiters", "hiring_managers", "network", "startups", "other"]
    goal: Literal["looking", "fresher", "switching", "layoff", "referral", "relocating", "other"]
    platform_other: str = Field(default="", max_length=120)
    audience_other: str = Field(default="", max_length=120)
    goal_other: str = Field(default="", max_length=160)
    note: str = Field(default="", max_length=200)


@app.post("/api/social/post")
def generate_social_post_ai(body: SocialBrief | None = None, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Write a post with AI: for one place, audience and reason (body), or LinkedIn and X 'open to work' posts."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume first: the post is built from it.")
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, "social_post")
    ok = False
    try:
        posts = (social.ai_post_for(ai.llm, ai.writing_model, ctx.cfg, ctx.resume, body.platform, body.audience,
                                    body.goal, body.note, platform_other=body.platform_other,
                                    audience_other=body.audience_other, goal_other=body.goal_other) if body else
                 social.ai_posts(ai.llm, ai.writing_model, ctx.cfg, ctx.resume))
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted("social_post", ok), ai.billing, ai.provider, ai.writing_model, ai.llm.cost)
        if not ok:
            coins.refund(conn, charge)
    _settle_ai(conn, ctx, "social_post", charge, ai)
    return {**posts, **admin_cost_fields(conn, uid, ai.llm)}


# ---------------------------------------------------------------- job-alert emails (Naukri, LinkedIn, Indeed...)
class AlertPaste(BaseModel):
    html: str = Field(default="", max_length=3_000_000)
    text: str = Field(default="", max_length=500_000)


def _alert_result(conn, uid: int, items: list[dict]) -> dict:
    if not items:
        raise HTTPException(422, "No job links found. Paste the whole alert email (open it, select all, copy), "
                                 "or upload it as an .eml file.")
    return alerts.ingest(conn, uid, items)


@app.post("/api/alerts/import")
def import_alert(body: AlertPaste, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """A pasted alert email. Copying from Gmail keeps the HTML (with the links), which the page sends here."""
    items = alerts.parse_html(body.html) if body.html.strip() else alerts.parse_text(body.text)
    return _alert_result(conn, uid, items)


@app.post("/api/alerts/upload")
def upload_alert(file: UploadFile = File(...), uid: int = Depends(current_user), conn=Depends(get_conn)):
    """An alert email saved as .eml (Gmail: ⋮ -> Download message)."""
    raw = file.file.read(3_000_001)
    if len(raw) > 3_000_000:
        raise HTTPException(413, "That email file is too large (max 3 MB).")
    try:
        _, items = alerts.parse_email(raw)
    except Exception as e:  # noqa: BLE001 - malformed email
        raise HTTPException(422, "Couldn't read that file. Upload the .eml file of the alert email.") from e
    return _alert_result(conn, uid, items)


def _inbound_domain(conn=None) -> str:
    """Admin panel (Email & site), else INBOUND_EMAIL_DOMAIN in backend/.env."""
    own = conn or db.connect()
    try:
        domain = platform_settings.settings(own).get("inbound_email_domain") or ""
    finally:
        if conn is None:
            own.close()
    return (domain or os.getenv("INBOUND_EMAIL_DOMAIN") or "").strip().lower()


@app.get("/api/alerts")
def alert_settings(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The user's private forwarding address (when the site receives email) and what arrived recently.
    Readable before verification (the Job sources page opens without a popup), but the address, which lets mail
    add jobs to the account, is only made for a verified account."""
    domain = _inbound_domain(conn)
    verified = not account.gate(conn, db.user_by_id(conn, uid))
    address = f"alerts+{alerts.user_token(conn, uid)}@{domain}" if domain and verified else None
    status = alerts.setup_status(conn, uid)
    recent = [dict(r) for r in conn.execute(
        "SELECT received_at, subject, found, added, confirmation FROM alert_inbox WHERE user_id = ? "
        "ORDER BY id DESC LIMIT 8", (uid,))]
    # `plan` = the alerts the guided setup makes on each portal; `from` = the Gmail filter (agent/alerts.py)
    return {"address": address, "recent": recent, "plan": alerts.plan(account.context(conn, uid).cfg), **status,
            "from": " OR ".join(alerts.FILTER_FROM)}


class AlertSetup(BaseModel):
    part: Literal["linkedin", "naukri", "indeed", "gmail"]
    state: Literal["on", "skip", "later", "off"]


@app.post("/api/alerts/setup")
def note_alert_setup(body: AlertSetup, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The extension's guided setup says how far it got; "off" for Gmail = mail is thrown away from now on."""
    alerts.setup_note(conn, uid, body.part, body.state)
    return alerts.setup_status(conn, uid)


INBOUND_PER_DAY = 60
INBOUND_MAX_BYTES = 3_000_000


def _basic_auth_password(header: str | None) -> str:
    if not header or not header.lower().startswith("basic "):
        return ""
    try:
        decoded = base64.b64decode(header[6:].strip(), validate=True).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return ""
    return decoded.partition(":")[2]


@app.post("/api/alerts/inbound", status_code=200)
async def inbound_alert(request: Request, conn=Depends(get_conn)):
    """Webhook for incoming email (Cloudflare Email Worker / Mailgun / Postmark ...), shared secret required.
    The user is found from the alerts+<token>@ address the email was sent to."""
    secret = await run_in_threadpool(lambda: platform_settings.keys(conn).get("inbound_email_secret") or "")
    # Header only: a secret in the URL (?secret=) ends up in proxy and server access logs.
    # x-inbound-secret (Cloudflare Worker), or HTTP Basic auth with the secret as password (Mailgun / Postmark:
    # https://inbound:SECRET@your-domain/api/alerts/inbound - the browser-style credentials travel in a header).
    given = request.headers.get("x-inbound-secret") or _basic_auth_password(request.headers.get("authorization"))
    if not secret or not hmac.compare_digest(secret, given):
        raise HTTPException(403, "Forbidden")
    # Refuse oversized mail before reading it into memory (Caddy also caps bodies at 10 MB).
    try:
        declared = int(request.headers.get("content-length") or 0)
    except ValueError:
        declared = 0
    if declared > INBOUND_MAX_BYTES:
        raise HTTPException(413, "Too large")
    ctype = (request.headers.get("content-type") or "").lower()
    # Mail that Gmail forwards keeps its old "To" (the user's own address): the Worker says where it really went.
    recipient, subject, html_body, raw = request.headers.get("x-recipient") or "", "", "", b""
    from_line = ""
    if "application/json" in ctype:  # Postmark style
        data = await request.json()
        recipient = str(data.get("OriginalRecipient") or data.get("To") or data.get("recipient") or "")
        subject = str(data.get("Subject") or data.get("subject") or "")
        html_body = str(data.get("HtmlBody") or data.get("html") or "")
        from_line = str(data.get("From") or data.get("from") or "")
        raw = (data.get("raw") or "").encode() if isinstance(data.get("raw"), str) else b""
    elif "form" in ctype:  # Mailgun style
        form = await request.form()
        recipient = str(form.get("recipient") or form.get("To") or "")
        subject = str(form.get("subject") or "")
        html_body = str(form.get("body-html") or "")
        from_line = str(form.get("from") or form.get("From") or "")
    else:  # raw MIME (Cloudflare Email Worker posts message.raw); read in chunks, stop at the cap
        chunks, size = [], 0
        async for chunk in request.stream():
            size += len(chunk)
            if size > INBOUND_MAX_BYTES:
                raise HTTPException(413, "Too large")
            chunks.append(chunk)
        raw = b"".join(chunks)
    if len(raw) > INBOUND_MAX_BYTES or len(html_body) > INBOUND_MAX_BYTES:
        raise HTTPException(413, "Too large")
    # Parsing, scoring and the database work are blocking: keep them off the event loop, or one big email stalls
    # every other request (and the health check) until it is done.
    return await run_in_threadpool(_ingest_inbound, conn, recipient, subject, html_body, raw, from_line)


def _ingest_inbound(conn, recipient: str, subject: str, html_body: str, raw: bytes, from_line: str = "") -> dict:
    if raw:
        msg = __import__("email").message_from_bytes(raw)
        recipient = recipient or " ".join(str(msg.get(h) or "") for h in ("X-Original-To", "X-Forwarded-To", "Delivered-To", "To"))
        subject, items = alerts.parse_email(raw)
        body_text = alerts.words_of(raw)
    else:
        items = alerts.parse_html(html_body)
        body_text = html_body
    m = re.search(r"alerts\+([0-9a-f]{8,32})@", recipient, re.I)
    row = conn.execute("SELECT id FROM users WHERE alert_token = ? AND disabled = 0",
                       (m.group(1).lower(),)).fetchone() if m else None
    if not row:
        return {"ok": False, "reason": "unknown recipient"}  # 200 so the sender doesn't retry forever
    uid = row["id"]
    today = datetime.now().strftime("%Y-%m-%d")
    if conn.execute("SELECT COUNT(*) FROM alert_inbox WHERE user_id = ? AND received_at >= ?", (uid, today)).fetchone()[0] >= INBOUND_PER_DAY:
        return {"ok": False, "reason": "daily limit"}
    # Only the portals themselves (and Gmail's own question) get in: anybody can write a "From" line.
    try:
        site = alerts.sender(raw, from_line)
    except alerts.CantCheckNow as e:
        raise HTTPException(503, "Could not check the sender, try again") from e
    confirmation = alerts.gmail_confirmation(subject, body_text) if site == "google" else None
    if not site or (site == "google" and not confirmation):
        return {"ok": False, "reason": "not a job alert"}
    if not confirmation and (alerts.setup_kept(conn, uid).get("gmail") or {}).get("state") == "off":
        return {"ok": False, "reason": "stopped"}  # the user pressed Stop; their Gmail filter may still be there
    result = {"found": 0, "added": 0, "left_out": 0}
    if items and not confirmation:
        result = alerts.ingest(conn, uid, items, account.context(conn, uid).cfg)
    conn.execute("INSERT INTO alert_inbox (user_id, received_at, subject, found, added, left_out, site, confirmation) "
                 "VALUES (?,?,?,?,?,?,?,?)",
                 (uid, datetime.now().isoformat(timespec="seconds"), subject[:200], result["found"], result["added"],
                  result["left_out"], site, confirmation))
    conn.execute("DELETE FROM alert_inbox WHERE user_id = ? AND id NOT IN "
                 "(SELECT id FROM alert_inbox WHERE user_id = ? ORDER BY id DESC LIMIT 200)", (uid, uid))
    conn.commit()
    if not confirmation:
        alerts.note_unreadable(conn, site, result["found"])
    return {"ok": True, **result}


# ---------------------------------------------------------------- coins (Razorpay)
def _packs(conn) -> list[dict]:
    return [{"code": k.code, "name": k.name, "price_inr": k.price_inr, "coins": k.coins}
            for k in coins.config(conn)["packs"].values()]


@app.post("/api/coins/daily")
def claim_daily_coins(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Today's free coins: Monday to Friday (India time), once a day, plus the streak bonus (coins.claim_daily).
    Needs a confirmed email like any other AI use (current_user's gate)."""
    ctx = account.context(conn, uid)
    if ctx.coin_free:
        raise HTTPException(400, "Your account doesn't use sparks.")
    if ctx.is_admin:
        raise HTTPException(400, "Daily sparks are for users. Give your own account sparks from Admin -> Users.")
    try:
        return coins.claim_daily(conn, uid)
    except coins.DailyError as e:
        raise HTTPException(400, str(e)) from e


@app.get("/api/billing")
def billing_status(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The user's coins (balance, what expires when, history), the packs on sale and the price of each action."""
    s = platform_settings.settings(conn)
    ctx = account.context(conn, uid)
    _welcome(conn, ctx)
    cfg = coins.config(conn)
    payments = [dict(r) for r in conn.execute(
        "SELECT order_id, item, coins, amount_paise, status, created_at, paid_at FROM payments "
        "WHERE user_id = ? AND status != 'created' ORDER BY id DESC LIMIT 50", (uid,))]
    return {
        "enabled": billing.enabled(s, platform_settings.keys(conn)),
        "interview_prep_enabled": bool(s.get("interview_prep_enabled")),
        "coins": coins.summary(conn, uid, ctx.coin_free, daily=not ctx.is_admin),
        "lots": coins.lots(conn, uid),
        "history": coins.history(conn, uid, 100),
        "payments": payments,
        "packs": _packs(conn),
        "custom": coins.custom_limits(cfg),
        "signup_coins": cfg["signup_coins"],
        "signup_days": cfg["signup_days"],      # 0 = free coins never expire
        "purchase_days": cfg["purchase_days"],  # 0 = bought coins never expire
        "refund_hours": coins.REFUND_HOURS,
        "refund_max_use_pct": int(coins.REFUND_MAX_USE * 100),
    }


@app.get("/api/billing/quote")
def billing_quote(sparks: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Price of a custom number of sparks (the page works it out too; this is the figure the order will use)."""
    try:
        return coins.custom_quote(coins.config(conn), sparks)
    except coins.CoinError as e:
        raise HTTPException(400, str(e)) from e


class OrderBody(BaseModel):
    item: str = Field(default="c199", max_length=20)
    sparks: int | None = Field(default=None, ge=1, le=10_000_000)  # for item "custom"


@app.post("/api/billing/order")
def billing_order(body: OrderBody | None = None, uid: int = Depends(current_user), conn=Depends(get_conn)):
    s, keys = platform_settings.settings(conn), platform_settings.keys(conn)
    if not billing.enabled(s, keys):
        raise HTTPException(400, "Payments aren't switched on for this site.")
    try:
        body = body or OrderBody()
        order = billing.create_order(conn, uid, body.item, s, keys, sparks=body.sparks)
    except billing.BillingError as e:
        bad_input = isinstance(e.__cause__, coins.CoinError) or "isn't" in str(e) or "Unknown" in str(e)
        raise HTTPException(400 if bad_input else 502, str(e)) from e
    user = db.user_by_id(conn, uid)
    return {**order, "name": user["name"], "email": user["email"]}


class PaymentDone(BaseModel):
    razorpay_order_id: str = Field(max_length=100)
    razorpay_payment_id: str = Field(max_length=100)
    razorpay_signature: str = Field(max_length=200)


@app.post("/api/billing/verify")
def billing_verify(body: PaymentDone, uid: int = Depends(current_user), conn=Depends(get_conn)):
    try:
        billing.verify_payment(conn, uid, platform_settings.keys(conn), body.razorpay_order_id,
                               body.razorpay_payment_id, body.razorpay_signature)
    except billing.BillingError as e:
        raise HTTPException(400, str(e)) from e
    return billing_status(uid, conn)


@app.post("/api/billing/webhook")
async def billing_webhook(request: Request, conn=Depends(get_conn)):
    """Razorpay → us, signed with RAZORPAY_WEBHOOK_SECRET. Activates the pass even if the browser closed after paying."""
    body = await request.body()
    signature = request.headers.get("x-razorpay-signature", "")
    try:
        done = await run_in_threadpool(lambda: billing.webhook(
            conn, body, signature, platform_settings.keys(conn).get("razorpay_webhook_secret") or ""))
    except billing.BillingError as e:
        raise HTTPException(400, str(e)) from e
    return {"ok": True, "activated": done}


# ---------------------------------------------------------------- resume market score
def _score_history(conn, uid: int, limit: int = 12) -> list[dict]:
    rows = conn.execute("SELECT at, total, role, years FROM resume_scores WHERE user_id = ? ORDER BY id DESC LIMIT ?",
                        (uid, limit)).fetchall()
    return [dict(r) for r in reversed(rows)]


@app.get("/api/resume/market-score")
def resume_market_score(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The user's resume vs what matching job posts ask for (role from their search keywords, experience from
    their profile or resume). Saved to the history whenever the resume or the score changes."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume first.")
    result = market.evaluate_saved(conn, ctx.resume, ctx.cfg)  # same inputs + same pool: answered from memory
    rhash = hashlib.sha1(ctx.resume.encode()).hexdigest()[:16]
    last = conn.execute("SELECT total, resume_hash FROM resume_scores WHERE user_id = ? ORDER BY id DESC LIMIT 1",
                        (uid,)).fetchone()
    if not last or last["resume_hash"] != rhash or last["total"] != result["total"]:
        conn.execute("""INSERT INTO resume_scores (user_id, at, total, parts, resume_hash, role, years, sample)
                        VALUES (?,?,?,?,?,?,?,?)""",
                     (uid, datetime.now().isoformat(timespec="seconds"), result["total"], json.dumps(result["parts"]),
                      rhash, result["role"], result["years"], result["market"]["n"]))
        conn.commit()
    return {**result, "history": _score_history(conn, uid)}


PUBLIC_SCORES: dict[str, list[float]] = {}
PUBLIC_SCORES_PER_HOUR = 5        # visitors without an account, per IP
USER_PUBLIC_SCORES_PER_HOUR = 30  # logged-in users on the public page


@app.post("/api/public/resume-score")
def public_resume_score(request: Request, role: str = Form(..., min_length=2, max_length=80),
                        years: float = Form(..., ge=0, le=50), city: str = Form(default="", max_length=60),
                        file: UploadFile | None = File(default=None), text: str = Form(default="", max_length=60000),
                        conn=Depends(get_conn)):
    """Free score on the public /resume-score page. Nothing is saved: the resume is read, scored and dropped.
    Without an account: the score and the market size only (a teaser, plus the resume text so the page can run
    the full check by itself after sign-up). Logged in: the full result with every fix."""
    uid, step = routes_tools.viewer(request, conn)
    who = f"u{uid}" if uid else _client(request)
    cap = USER_PUBLIC_SCORES_PER_HOUR if uid else PUBLIC_SCORES_PER_HOUR
    now = time.time()
    recent = [t for t in PUBLIC_SCORES.get(who, []) if now - t < 3600]
    if len(recent) >= cap:
        raise HTTPException(429, "You've checked a few resumes already. Try again in an hour."
                                 if uid else "You've checked a few resumes already. Try again in an hour, or sign up.")
    if file is not None:
        data = file.file.read(5_000_001)
        if len(data) > 5_000_000:
            raise HTTPException(413, "The file is too large (max 5 MB).")
        try:
            resume = extract_text(file.filename or "resume", data)
        except ResumeError as e:
            raise HTTPException(400, str(e)) from e
    else:
        resume = text
    if len(resume.strip()) < 200:
        raise HTTPException(400, "Upload your resume (PDF, TXT or MD) or paste its full text.")
    PUBLIC_SCORES[who] = recent + [now]
    from .config import default_config
    cfg = default_config()
    cfg["search"]["keywords"] = [role]
    cfg["search"]["locations"] = [city] if city.strip() else []
    cfg["search"]["remote_ok"] = True
    r = market.evaluate(conn, resume, cfg, years=years, role_text=role)
    if not uid:
        return routes_tools.locked({"total": r["total"], "band": r["band"], "years": r["years"], "role": role,
                                    "market": {"n": r["market"]["n"], "enough": r["market"]["enough"]},
                                    "fixes": len(r["actions"])}, step, resume_text=resume[:routes_tools.MAX_TEXT])
    return {"total": r["total"], "parts": r["parts"], "weights": r["weights"], "band": r["band"], "years": r["years"],
            "role": role, "market": {**r["market"], "demand": r["market"]["demand"][:10]}, "fit": r["fit"],
            "actions": r["actions"], "more_actions": 0, "locked": False}


class NotifyRead(BaseModel):
    ids: list[int] = Field(default_factory=list, max_length=100)  # empty = all of this side
    admin: bool = False


class NotifyPrefs(BaseModel):
    off: list[str] = Field(default_factory=list, max_length=20)


class TaskDone(BaseModel):
    title: str = Field(max_length=120)
    link: str = Field(default="", max_length=300)


def _admin_side(conn, uid: int, admin: bool) -> bool:
    return bool(admin) and db.user_by_id(conn, uid)["role"] == "admin"


@app.get("/api/notifications")
def notifications(admin: bool = False, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The bell: newest notices and the unread count (admin=1: the site's admin notices, admins only)."""
    return notify.listing(conn, uid, _admin_side(conn, uid, admin))


@app.post("/api/notifications/read")
def notifications_read(body: NotifyRead, uid: int = Depends(current_user), conn=Depends(get_conn)):
    notify.mark_read(conn, uid, body.ids, _admin_side(conn, uid, body.admin))
    return {"ok": True}


@app.put("/api/notifications/settings")
def notifications_settings(body: NotifyPrefs, uid: int = Depends(current_user), conn=Depends(get_conn)):
    return {"off": notify.set_off(conn, uid, body.off)}


@app.post("/api/notifications/task-done")
def notifications_task_done(body: TaskDone, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """An AI task finished while the user was on another page (the browser says so): kept in the bell too, so a
    missed toast isn't lost. Only ever about the caller, and only links inside the site."""
    link = body.link if body.link.startswith("/") and not body.link.startswith("//") else ""
    notify.push(conn, uid, "task_done", f"task:{link or body.title}", body.title, "", link)
    return {"ok": True}


@app.get("/api/followups")
def followups_due(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Applications waiting a week or more with no answer, each with a ready follow-up message."""
    name = (db.user_by_id(conn, uid)["name"] or "").strip()
    rows = followup.due(conn, uid)
    jobs = _jobs_out(conn, uid, rows)
    out = []
    for j, r in zip(jobs, rows):
        msg = followup.message(r, name)
        thread = mail_send.thread_of(conn, uid, r["id"])  # mailed from Gmail here: the follow-up replies in that thread
        if thread:
            msg["subject"] = mail_send.reply_subject(thread["subject"])
        out.append({"job": j, "message": msg,
                    "mail": {"to": thread["to"], "subject": msg["subject"]} if thread else None})
    return out


@app.post("/api/jobs/{job_id}/followup")
def followup_sent(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not row["applied_at"]:
        raise HTTPException(400, "Mark the job as applied first.")
    db.mark_followup(conn, uid, job_id)
    return _jobs_out(conn, uid, [db.get(conn, uid, job_id)])[0]


@app.patch("/api/jobs/{job_id}")
def update_status(job_id: int, body: StatusUpdate, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    if not db.get(conn, uid, job_id):
        raise HTTPException(404, "Job not found")
    db.set_status(conn, uid, job_id, body.status, body.note)
    return _jobs_out(conn, uid, [db.get(conn, uid, job_id)])[0]


@app.post("/api/jobs/{job_id}/kit")
def generate_kit(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Tailored resume points + cover letter + HR message (one AI call). Costs coins (coins rate "kit")."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, "kit", job_id)
    llm = ai.llm
    ok = False
    try:
        kit = write_application(llm, ai.writing_model, ctx.cfg, ctx.resume, row)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    finally:  # the cost is recorded even if the model call failed; a failure gives the coins back
        db.record_usage(conn, uid, _counted("kit", ok), ai.billing, ai.provider, ai.writing_model, llm.cost, job_id=job_id)
        if not ok:
            coins.refund(conn, charge)
    _settle_ai(conn, ctx, "kit", charge, ai, job_id=job_id)
    db.save_kit(conn, uid, job_id, kit)
    if row["status"] == "new":
        db.set_status(conn, uid, job_id, "shortlisted")
    return {"kit": kit, **admin_cost_fields(conn, uid, llm)}


def _bank_facts(conn, uid: int, row) -> dict | None:
    return jd_reqs.confirmations_from_bank(_read_requirements(row), db.skill_bank(conn, uid), row)


def _resume_and_facts(conn, uid: int, resume: str, row) -> str:
    """The resume plus what the user said they can do for this job, so the letter and email know it too."""
    facts = jd_reqs.facts_text(_bank_facts(conn, uid, row))
    return f"{resume}\n\nAlso true, told by the candidate:\n{facts}" if facts else resume


def _create_doc(conn, uid: int, job_id: int, kind: str, write):
    """Run one on-demand AI document for a job: checks, coins, usage record. `write(ai, ctx, row)`.
    `kind` is the coin action (resume, cover_letter, email, linkedin_note, interview_prep)."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, kind, job_id)
    ok = False
    try:
        doc = write(ai, ctx, row)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted(kind, ok), ai.billing, ai.provider, ai.writing_model, ai.llm.cost,
                        job_id=job_id)
        if not ok:
            coins.refund(conn, charge)
    _settle_ai(conn, ctx, kind, charge, ai, job_id=job_id)
    if row["status"] == "new":
        db.set_status(conn, uid, job_id, "shortlisted")
    return doc, admin_cost_fields(conn, uid, ai.llm)


def _own_job(conn, uid: int, job_id: int) -> None:
    if not db.get(conn, uid, job_id):
        raise HTTPException(404, "Job not found")


class JobDescriptionBody(BaseModel):
    description: str = Field(min_length=80, max_length=20000)
    title: str | None = Field(default=None, max_length=200)
    company: str | None = Field(default=None, max_length=120)
    location: str | None = Field(default=None, max_length=120)


@app.put("/api/jobs/{job_id}/description")
def update_job_description(job_id: int, body: JobDescriptionBody, uid: int = Depends(current_user),
                           conn=Depends(get_conn)):
    """Allow updating a job's description (for example when a board/alert only saved a short snippet)."""
    if not db.get(conn, uid, job_id):
        raise HTTPException(404, "Job not found")
    db.update_job_details(
        conn,
        uid,
        job_id,
        description=body.description.strip(),
        title=body.title,
        company=body.company,
        location=body.location,
    )
    return _jobs_out(conn, uid, [db.get(conn, uid, job_id)], full=True)[0]


def _job_resume_hashes(row, resume_text: str) -> tuple[str, str]:
    d_hash = hashlib.sha1((row["description"] or "").encode()).hexdigest()[:16]
    r_hash = hashlib.sha1((resume_text or "").encode()).hexdigest()[:16]
    return d_hash, r_hash


def _read_tailor_audit(row) -> dict | None:
    raw = row["tailor_audit"] if "tailor_audit" in row.keys() else None
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _best_master_resume_struct(conn, uid: int) -> dict | None:
    """Return structured Master Resume in the shared TailoredResume shape for Before/After comparison."""
    try:
        s = db.settings(conn, uid)
        u = db.user_by_id(conn, uid)
        raw_json = s["resume_json"] if s and "resume_json" in s.keys() else None
        if raw_json:
            return clean_resume(json.loads(raw_json))
        text = (s["resume_text"] or "").strip() if s else ""
        if text:
            parsed = resume_builder.parse_resume_text(
                text,
                fallback_name=(u["name"] or "") if u else "",
                fallback_email=(u["email"] or "") if u else "",
            )
            return clean_resume(parsed)
    except (ValueError, json.JSONDecodeError, KeyError):
        pass
    return None


def _apply_rules(conn, uid: int, row, doc: dict, coverage: dict | None, *, repair: bool) -> list[dict]:
    """Check the tailored resume against the rulebook (resume_rules, 0 AI calls) and add the proof-based match to the
    coverage. repair=True also moves lines back under the job they came from (not done to the user's own edits)."""
    master = _best_master_resume_struct(conn, uid)
    if repair:
        resume_rules.fix_moved_bullets(doc, master)
    try:
        job_text = row["description"] or ""
    except (KeyError, IndexError):
        job_text = ""
    issues = resume_rules.check(doc, master, job_text)
    if isinstance(coverage, dict):
        kws = [*(coverage.get("matched") or []), *(coverage.get("missing") or [])]
        coverage["proven_pct"] = resume_rules.proven_pct(doc, kws)
    return issues


def _best_master_resume_text(conn, uid: int, fallback: str) -> str:
    """Prefer structured Builder JSON serialized cleanly over raw PDF-extracted text when available."""
    try:
        s = db.settings(conn, uid)
        raw_json = s["resume_json"] if s and "resume_json" in s.keys() else None
        if raw_json:
            cleaned = resume_builder.clean_builder_resume(json.loads(raw_json))
            txt = resume_builder.resume_to_text(cleaned).strip()
            if len(txt) >= 50:
                return txt
    except (ValueError, json.JSONDecodeError, KeyError):
        pass
    return fallback


def _sync_confirmations_to_master(conn, uid: int, ctx, confirmations: dict) -> tuple[bool, list[str]]:
    s = db.settings(conn, uid)
    u = db.user_by_id(conn, uid)
    tpl = resume_builder.normalize_template(s["resume_template"] if "resume_template" in s.keys() else "classic")
    raw_json = s["resume_json"] if "resume_json" in s.keys() else None
    base = None
    if raw_json:
        try:
            base = resume_builder.clean_builder_resume(json.loads(raw_json))
        except ValueError:
            base = None
    if base is None and (ctx.resume or "").strip():
        base = resume_builder.parse_resume_text(
            ctx.resume,
            fallback_name=(u["name"] or "") if u else "",
            fallback_email=(u["email"] or "") if u else "",
        )
    if base is None:
        return False, []
    updated, changes = resume_builder.merge_confirmations(base, confirmations)
    if not changes:
        return False, []
    text = resume_builder.resume_to_text(updated)
    if len(text.strip()) < 50:
        return False, []
    name = (s["resume_name"] or "").strip() or f"{updated.get('name') or 'Resume'} (Builder)"
    account.save_resume_builder(conn, uid, json.dumps(updated), tpl, text, name[:120])
    return True, changes


class AnalyzeTailorBody(BaseModel):
    force: bool = False


class TailorResumeBody(BaseModel):
    session_id: str | None = Field(default=None, max_length=64)
    confirmations: dict | None = None
    save_to_master: bool = False


# ================================================================== JD requirements + skill bank (agent/requirements.py)
class RequirementsBody(BaseModel):
    refresh: bool = False


class RequirementAnswer(BaseModel):
    id: str = Field(max_length=10)
    has: bool
    source: str = Field(default="", max_length=20)
    place: str = Field(default="", max_length=120)
    level: str = Field(default="", max_length=20)
    detail: str = Field(default="", max_length=400)


class RequirementAnswersBody(BaseModel):
    answers: list[RequirementAnswer] = Field(max_length=40)


class SkillBankBody(BaseModel):
    label: str = Field(min_length=1, max_length=120)
    kind: str = Field(default="skill", max_length=20)
    has: bool = True
    source: str = Field(default="", max_length=20)
    place: str = Field(default="", max_length=120)
    level: str = Field(default="", max_length=20)
    detail: str = Field(default="", max_length=400)


def _read_requirements(row) -> dict | None:
    raw = row["jd_requirements"] if "jd_requirements" in row.keys() else None
    try:
        doc = json.loads(raw) if raw else None
    except json.JSONDecodeError:
        return None
    return doc if isinstance(doc, dict) and isinstance(doc.get("requirements"), list) else None


def _requirements_view(conn, uid: int, doc: dict, *, stale: bool = False) -> dict:
    out = jd_reqs.view(doc, db.skill_bank(conn, uid))
    # where the user may have used a skill: their resume's employers and projects ("Which job?")
    master = _best_master_resume_struct(conn, uid) or {}
    places = [str(e.get("company") or "").strip() for e in master.get("experience") or []]
    out["places"] = {
        "jobs": list(dict.fromkeys(p for p in places if p))[:6],
        "projects": list(dict.fromkeys(str(p.get("name") or "").strip() for p in master.get("projects") or [] if p.get("name")))[:6],
    }
    out["stale"] = stale  # the job description or resume changed since: offer a fresh check
    return out


@app.get("/api/jobs/{job_id}/requirements")
def get_job_requirements(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The saved requirement check for this job with the current skill bank applied (free, no AI)."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    doc = _read_requirements(row)
    if not doc:
        return {"ready": False}
    d_hash, r_hash = _job_resume_hashes(row, _best_master_resume_text(conn, uid, ctx.resume))
    stale = doc.get("desc_hash") != d_hash or doc.get("res_hash") != r_hash
    return {"ready": True, **_requirements_view(conn, uid, doc, stale=stale)}


@app.post("/api/jobs/{job_id}/requirements")
def check_job_requirements(job_id: int, body: RequirementsBody | None = Body(default=None),
                           uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Split the job description into requirements and find the resume's evidence for each (coins: "score").
    A saved check for the same description and resume is returned free."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    if len((row["description"] or "").strip()) < 80:
        raise HTTPException(400, "This job has no description to check against. Paste the job description first.")
    master_text = _best_master_resume_text(conn, uid, ctx.resume)
    d_hash, r_hash = _job_resume_hashes(row, master_text)
    doc = _read_requirements(row)
    if doc and not (body and body.refresh) and doc.get("desc_hash") == d_hash and doc.get("res_hash") == r_hash:
        return {"ready": True, "cached": True, **_requirements_view(conn, uid, doc)}

    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, "score", job_id)
    ok = False
    try:
        doc = jd_reqs.extract(ai.llm, ai.writing_model, ctx.cfg, master_text, row)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted("score", ok), ai.billing, ai.provider, ai.writing_model, ai.llm.cost,
                        job_id=job_id)
        if not ok:
            coins.refund(conn, charge)
    _settle_ai(conn, ctx, "score", charge, ai, job_id=job_id)
    doc.update({"desc_hash": d_hash, "res_hash": r_hash})
    db.save_job_doc(conn, uid, job_id, "jd_requirements", doc)
    return {"ready": True, "cached": False, **_requirements_view(conn, uid, doc), **admin_cost_fields(conn, uid, ai.llm)}


@app.post("/api/jobs/{job_id}/requirements/answers")
def answer_job_requirements(job_id: int, body: RequirementAnswersBody,
                            uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The user's answers to this job's questions ("yes, at work, regularly" / "never"). Saved to the skill bank,
    so other jobs asking for the same skill use them too. Free."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    doc = _read_requirements(row)
    if not doc:
        raise HTTPException(400, "Check this job's requirements first.")
    by_id = {r["id"]: r for r in doc["requirements"]}
    for a in body.answers:
        req = by_id.get(a.id)
        if not req:
            continue
        answer = jd_reqs.clean_answer(a.model_dump())
        label = (req.get("terms") or [req["text"]])[0] if req.get("kind") == "skill" else req["text"]
        for key in jd_reqs.req_keys(req)[:1]:
            db.save_skill(conn, uid, key, label, req.get("kind") or "skill", answer)
    conn.commit()
    return {"ready": True, **_requirements_view(conn, uid, doc)}


@app.get("/api/skill-bank")
def get_skill_bank(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Everything the user told us they can (or can't) do beyond their resume."""
    return {"items": [dict(r) for r in db.skill_bank(conn, uid)]}


@app.put("/api/skill-bank")
def put_skill_bank(body: SkillBankBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    kind = body.kind if body.kind in jd_reqs.KINDS else "skill"
    key = jd_reqs.skill_key(body.label) if kind == "skill" else jd_reqs.req_keys({"kind": kind, "text": body.label})[0]
    if not key.strip(": "):
        raise HTTPException(400, "Write the skill's name.")
    db.save_skill(conn, uid, key, body.label.strip(), kind, jd_reqs.clean_answer(body.model_dump()))
    conn.commit()
    return {"items": [dict(r) for r in db.skill_bank(conn, uid)]}


@app.delete("/api/skill-bank/{skill_id}")
def delete_skill_bank(skill_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    if not db.delete_skill(conn, uid, skill_id):
        raise HTTPException(404, "Not found")
    return {"items": [dict(r) for r in db.skill_bank(conn, uid)]}


@app.post("/api/jobs/{job_id}/resume/analyze")
def analyze_job_resume(job_id: int, body: AnalyzeTailorBody | None = Body(default=None),
                       uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Step 1 of interactive tailoring: audit fit & gaps against the job description before rewriting."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    d_hash, r_hash = _job_resume_hashes(row, ctx.resume)
    existing = _read_tailor_audit(row)
    force = bool(body and body.force)
    if (
        not force
        and existing
        and existing.get("paid")
        and not existing.get("consumed")
        and existing.get("desc_hash") == d_hash
        and existing.get("res_hash") == r_hash
        and isinstance(existing.get("audit"), dict)
    ):
        return {
            "session_id": existing.get("session_id"),
            "consumed": False,
            "audit": existing["audit"],
            "cached": True,
            "cost_usd": 0.0,
            "cost_summary": "Saved fit check (0 extra sparks)",
        }

    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, "resume", job_id)
    master_text = _best_master_resume_text(conn, uid, ctx.resume)
    ok = False
    try:
        audit = analyze_tailor_fit(ai.llm, ai.scoring_model, ctx.cfg, master_text, row)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted("resume", ok), ai.billing, ai.provider, ai.scoring_model, ai.llm.cost,
                        job_id=job_id)
        if not ok:
            coins.refund(conn, charge)

    settled = _settle_ai(conn, ctx, "resume", charge, ai, job_id=job_id)
    session_id = uuid.uuid4().hex[:16]
    payload = {
        "session_id": session_id,
        "paid": True,
        "consumed": False,
        "step1_sparks": settled["charged"] or coins.rate(conn, "resume"),
        "step1_usd": float(ai.llm.cost.usd or 0.0),
        "desc_hash": d_hash,
        "res_hash": r_hash,
        "audit": audit,
        "coverage": existing.get("coverage") if existing else None,
    }
    db.save_job_doc(conn, uid, job_id, "tailor_audit", payload)
    return {
        "session_id": session_id,
        "consumed": False,
        "audit": audit,
        "cached": False,
        **admin_cost_fields(conn, uid, ai.llm),
    }


@app.post("/api/jobs/{job_id}/resume")
def create_job_resume(job_id: int, body: TailorResumeBody | None = Body(default=None),
                      uid: int = Depends(current_user), conn=Depends(get_conn)):
    """A complete resume tailored to this job (supports optional confirmed gaps & single-charge Step 1+2)."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)

    d_hash, r_hash = _job_resume_hashes(row, ctx.resume)
    existing = _read_tailor_audit(row)
    using_paid_session = bool(
        body
        and body.session_id
        and existing
        and existing.get("session_id") == body.session_id
        and existing.get("paid")
        and not existing.get("consumed")
        and existing.get("desc_hash") == d_hash
        and existing.get("res_hash") == r_hash
    )
    confirmations = body.confirmations if (body and isinstance(body.confirmations, dict) and body.confirmations) else None
    # What the user told us beyond their resume (skill bank) for this job, under what was sent with this request
    confirmations = {**(_bank_facts(conn, uid, row) or {}), **(confirmations or {})} or None
    master_text = _best_master_resume_text(conn, uid, ctx.resume)
    audit_obj = existing.get("audit") if isinstance(existing, dict) and isinstance(existing.get("audit"), dict) else None
    quality_holder: dict = {}

    def _run_tailor(ai, _ctx, r):
        cleaned, q_report = tailor_resume_verified(
            ai.llm,
            ai.writing_model,
            _ctx.cfg,
            master_text,
            r,
            audit=audit_obj,
            confirmations=confirmations,
            master_struct=_best_master_resume_struct(conn, uid),
        )
        quality_holder["report"] = q_report
        llm_emit({"t": "stage", "s": "score"})
        quality_holder["rescore"] = rescore_tailored(ai.llm, getattr(ai, "scoring_model", ai.writing_model), _ctx.cfg, cleaned, r)
        return cleaned

    if using_paid_session:
        try:
            ai = make_ai(ctx)
        except LLMError as e:
            raise HTTPException(400, str(e)) from e
        ok = False
        try:
            doc = _run_tailor(ai, ctx, row)
            ok = True
        except LLMError as e:
            raise HTTPException(400, str(e)) from e
        except ValueError as e:
            raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
        finally:
            db.record_usage(conn, uid, _counted("resume", ok), ai.billing, ai.provider, ai.writing_model,
                            ai.llm.cost, job_id=job_id)
        step1_sparks = int(existing.get("step1_sparks") or coins.rate(conn, "resume"))
        step1_usd = float(existing.get("step1_usd") or 0.0)
        _settle_ai(conn, ctx, "resume", None, ai, job_id=job_id, already_taken=step1_sparks, extra_usd=step1_usd)
        if row["status"] == "new":
            db.set_status(conn, uid, job_id, "shortlisted")
        cost = admin_cost_fields(conn, uid, ai.llm)
    else:
        doc, cost = _create_doc(conn, uid, job_id, "resume", _run_tailor)

    must_have = audit_obj.get("must_have_skills") if audit_obj else None
    quality = quality_holder.get("report") or evaluate_tailor_quality(
        master_text, doc, audit=audit_obj, confirmations=confirmations, row=row
    )
    coverage = quality.get("coverage") or compute_jd_coverage(master_text, doc, must_have, row)
    updated_audit = dict(existing) if isinstance(existing, dict) else {"desc_hash": d_hash, "res_hash": r_hash}
    if using_paid_session:
        updated_audit["consumed"] = True
    updated_audit["coverage"] = coverage
    updated_audit["quality"] = {k: v for k, v in quality.items() if k != "coverage"}
    updated_audit["refinements_left"] = 3
    updated_audit["tailored_score"] = quality_holder.get("rescore")
    # the re-score failed: say so ("Check the new score") instead of quietly showing the main resume's score
    updated_audit["tailored_score_stale"] = quality_holder.get("rescore") is None
    updated_audit["issues"] = _apply_rules(conn, uid, row, doc, coverage, repair=True)
    updated_audit["coverage"] = coverage
    db.save_job_doc(conn, uid, job_id, "tailor_audit", updated_audit)
    db.save_job_doc(conn, uid, job_id, "tailored_resume", doc)

    master_updated, master_changes = False, []
    if body and body.save_to_master and confirmations:
        master_updated, master_changes = _sync_confirmations_to_master(conn, uid, ctx, confirmations)

    return {
        "tailored_resume": doc,
        "master_resume": _best_master_resume_struct(conn, uid),
        "coverage": coverage,
        "quality": updated_audit["quality"],
        "refinements_left": updated_audit["refinements_left"],
        "master_updated": master_updated,
        "master_changes": master_changes,
        **cost,
    }


@app.post("/api/jobs/{job_id}/resume/stream")
def create_job_resume_stream(job_id: int, body: TailorResumeBody | None = Body(default=None),
                             uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The same as POST /api/jobs/{job_id}/resume, sent as it happens (one JSON object per line), so the page
    can show each line of the new resume while the AI writes it:
      {"t":"pass","n":1}  {"t":"line","path":["experience",0,"bullets",2],"text":"..."}
      {"t":"stage","s":"polish"|"score"}  {"t":"ping"}
      last: {"t":"done","data":{...same as the normal route...}} or {"t":"error","status":400,"detail":"..."}"""
    import queue as _queue

    from fastapi.encoders import jsonable_encoder
    from fastapi.responses import StreamingResponse

    from . import llm as _llm

    events: _queue.Queue = _queue.Queue()
    t0 = time.monotonic()
    marks: dict = {}

    def put(ev: dict) -> None:
        ms = int((time.monotonic() - t0) * 1000)
        key = ev.get("t") + (str(ev.get("n") or ev.get("s") or "") if ev.get("t") != "line" else "")
        marks.setdefault(key, ms)  # first time each kind of event happened, for the timing log below
        events.put({**ev, "ms": ms})

    def work():
        conn = db.connect()
        status = 500
        try:
            with _llm.listen(put):
                res = create_job_resume(job_id, body, uid, conn)
            events.put({"t": "done", "data": jsonable_encoder(res)})
            status = 200
        except HTTPException as e:
            events.put({"t": "error", "status": e.status_code, "detail": e.detail})
            status = e.status_code
        except Exception as e:  # noqa: BLE001 - the browser still gets a clear ending
            log.exception("tailor stream failed")
            events.put({"t": "error", "status": 500, "detail": _llm.FAILED_MSG})
        finally:
            # the HTTP answer was 200 before the work began: Activity gets the real ending instead
            activity.note(uid, "action", page="/api/jobs/{id}/resume/stream", detail=f"POST {status}")
            conn.close()
            log.info("tailor stream job=%s timings(ms)=%s total=%s", job_id, marks, int((time.monotonic() - t0) * 1000))
            events.put(None)

    import contextvars

    # The work runs in its own thread with a copy of this request's contextvars. Live progress (llm._live) is
    # thread-local, so listen() must stay inside work().
    threading.Thread(target=contextvars.copy_context().run, args=(work,), name=f"tailor-stream-{job_id}", daemon=True).start()

    def lines():
        while True:
            try:
                ev = events.get(timeout=4)
            except _queue.Empty:
                yield b'{"t":"ping"}\n'  # keeps proxies from closing a quiet connection
                continue
            if ev is None:
                return
            yield (json.dumps(ev, ensure_ascii=False) + "\n").encode()

    # The login check's connection (the same one, FastAPI shares it within a request) would otherwise stay checked
    # out until the stream ends, 1-3 minutes: ~40 streams at once would empty the pool for the whole site.
    # work() opens its own.
    conn.close()
    return StreamingResponse(lines(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"})


class RefineResumeBody(BaseModel):
    updates: dict
    save_to_master: bool = True


class ReuseResumeBody(BaseModel):
    from_job_id: int
    adapt: bool = False  # False: copy as is (free). True: one small AI pass for this job (resume_update coins).


@app.get("/api/jobs/{job_id}/resume/similar")
def similar_resumes(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The user's earlier tailored resumes that fit this job too (agent/versions.py). Free, no AI."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    return {"items": versions.similar(conn, uid, row)}


@app.post("/api/jobs/{job_id}/resume/reuse")
def reuse_resume(job_id: int, body: ReuseResumeBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Start this job's resume from an earlier tailored one: as is (free) or adapted in one small AI pass."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    src = db.get(conn, uid, body.from_job_id) if body.from_job_id != job_id else None
    if not src or not src["tailored_resume"]:
        raise HTTPException(404, "That resume version is no longer there.")
    if versions.closeness(versions.profile(row), versions.profile(src)) < versions.CLOSE:
        raise HTTPException(400, "That resume was made for a different kind of job. Tailor a fresh one instead.")
    try:
        doc = clean_resume(json.loads(src["tailored_resume"]))
    except (ValueError, json.JSONDecodeError) as e:
        raise HTTPException(400, "Could not read that resume version.") from e
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    master_text = _best_master_resume_text(conn, uid, ctx.resume)

    cost = {"cost_usd": 0.0, "cost_summary": "Reused your earlier resume (0 sparks)"}
    if body.adapt:
        try:
            ai = make_ai(ctx)
        except LLMError as e:
            raise HTTPException(400, str(e)) from e
        charge = _charge(conn, ctx, "resume_update", job_id)
        bank = _bank_facts(conn, uid, row) or {}
        updates = {**bank, "custom_notes": (
            f"This resume was tailored for '{src['title']}' at {src['company']}. Adapt it to the job above: the "
            "headline, summary, skills order and the most relevant bullets, in this job's words. Keep every fact "
            "true and change only what this job needs.")}
        ok = False
        rescore = None
        try:
            doc = clean_resume(refine_resume(ai.llm, ai.writing_model, ctx.cfg, master_text, doc, row, updates))
            ok = True
            rescore = rescore_tailored(ai.llm, getattr(ai, "scoring_model", ai.writing_model), ctx.cfg, doc, row)
        except LLMError as e:
            raise HTTPException(400, str(e)) from e
        except ValueError as e:
            raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
        finally:
            db.record_usage(conn, uid, _counted("resume_update", ok), ai.billing, ai.provider, ai.writing_model,
                            ai.llm.cost, job_id=job_id)
            if not ok and charge is not None:
                coins.refund(conn, charge)
        _settle_ai(conn, ctx, "resume_update", charge, ai, job_id=job_id)
        cost = admin_cost_fields(conn, uid, ai.llm)
    else:
        rescore = None  # as-is is free: no AI, so no new score (the panel offers "Check the new score")

    coverage = compute_jd_coverage(master_text, doc, None, row)
    # no free refinements on a reused copy: otherwise "reuse + 3 free refines" would be a free tailor.
    # The score and the rule check are kept with it: before, a reused resume showed the main resume's score
    # under "Tailored resume" and no open fixes.
    audit = {"reused_from": src["id"], "adapted": body.adapt, "refinements_left": 0, "coverage": coverage,
             "tailored_score": rescore, "tailored_score_stale": rescore is None}
    audit["issues"] = _apply_rules(conn, uid, row, doc, coverage, repair=False)
    db.save_job_doc(conn, uid, job_id, "tailor_audit", audit)
    db.save_job_doc(conn, uid, job_id, "tailored_resume", doc)
    if row["status"] == "new":
        db.set_status(conn, uid, job_id, "shortlisted")
    return {"tailored_resume": doc, "coverage": coverage, "refinements_left": 0, **cost}


@app.post("/api/jobs/{job_id}/resume/refine")
def refine_job_resume(job_id: int, body: RefineResumeBody,
                      uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Apply post-tailor confirmations (missing keywords, warnings, project/metric additions, layout) directly."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    if not row["tailored_resume"]:
        raise HTTPException(400, "Create a tailored resume first before updating it.")
    try:
        current_doc = clean_resume(json.loads(row["tailored_resume"]))
    except (ValueError, json.JSONDecodeError) as e:
        raise HTTPException(400, "Could not read the current tailored resume.") from e

    existing = _read_tailor_audit(row)
    left = int(existing["refinements_left"]) if (isinstance(existing, dict) and existing.get("refinements_left") is not None) else 3
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e

    charge = _charge(conn, ctx, "resume_bullet", job_id) if left <= 0 else None
    master_text = _best_master_resume_text(conn, uid, ctx.resume)
    ok = False
    try:
        raw = refine_resume(ai.llm, ai.writing_model, ctx.cfg, master_text, current_doc, row, body.updates)
        doc = clean_resume(raw)
        if body.updates.get("strategy") == "hybrid_projects_first":
            doc["layout"] = "projects_first"
        elif body.updates.get("strategy") == "auto":
            doc["layout"] = "experience_first"
        ok = True
        rescore = rescore_tailored(ai.llm, getattr(ai, "scoring_model", ai.writing_model), ctx.cfg, doc, row)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted("resume", ok), ai.billing, ai.provider, ai.writing_model,
                        ai.llm.cost, job_id=job_id)
        if not ok and charge is not None:
            coins.refund(conn, charge)
    _settle_ai(conn, ctx, "resume_bullet", charge, ai, job_id=job_id)

    must_have = (existing.get("audit") or {}).get("must_have_skills") if isinstance(existing, dict) else None
    coverage = compute_jd_coverage(master_text, doc, must_have, row)
    updated_audit = dict(existing) if isinstance(existing, dict) else {}
    new_left = max(0, left - 1) if left > 0 else 0
    updated_audit["refinements_left"] = new_left
    updated_audit["coverage"] = coverage
    if rescore:
        updated_audit["tailored_score"] = rescore
    # a failed re-score leaves the old number: it now describes an older version, so mark it
    updated_audit["tailored_score_stale"] = not rescore
    updated_audit["issues"] = _apply_rules(conn, uid, row, doc, coverage, repair=True)
    db.save_job_doc(conn, uid, job_id, "tailor_audit", updated_audit)
    db.save_job_doc(conn, uid, job_id, "tailored_resume", doc)

    master_updated, master_changes = False, []
    if body.save_to_master and body.updates:
        master_updated, master_changes = _sync_confirmations_to_master(conn, uid, ctx, body.updates)

    return {
        "tailored_resume": doc,
        "master_resume": _best_master_resume_struct(conn, uid),
        "coverage": coverage,
        "refinements_left": new_left,
        "master_updated": master_updated,
        "master_changes": master_changes,
        **admin_cost_fields(conn, uid, ai.llm),
    }


@app.post("/api/jobs/{job_id}/resume/questions")
def job_resume_questions(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """'Make it stronger': tap-to-answer questions built from this tailored resume. Free; one cheap call,
    kept until the resume changes."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not row["tailored_resume"]:
        raise HTTPException(400, "Create a tailored resume first.")
    key = hashlib.sha256(str(row["tailored_resume"]).encode()).hexdigest()[:16]
    existing = _read_tailor_audit(row)
    audit = dict(existing) if isinstance(existing, dict) else {}
    cached = audit.get("stronger")
    if isinstance(cached, dict) and cached.get("key") == key:
        return {"questions": cached.get("questions") or []}
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    model = getattr(ai, "scoring_model", ai.writing_model)
    ok = False
    try:
        questions = stronger_questions(ai.llm, model, ctx.cfg, _best_master_resume_text(conn, uid, ctx.resume),
                                       clean_resume(json.loads(row["tailored_resume"])), row)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted("resume_questions", ok), ai.billing, ai.provider, model, ai.llm.cost,
                        job_id=job_id)
    audit["stronger"] = {"key": key, "questions": questions}
    db.save_job_doc(conn, uid, job_id, "tailor_audit", audit)
    return {"questions": questions}


class ProjectAssistBody(BaseModel):
    action: Literal["review", "import"] = "review"
    github_url: str = Field(default="", max_length=300)


@app.post("/api/jobs/{job_id}/resume/projects-assist")
def job_resume_projects_assist(job_id: int, body: ProjectAssistBody,
                               uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Review existing projects or draft a tailored project entry directly from a GitHub repo/profile URL."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not row["tailored_resume"]:
        raise HTTPException(400, "Tailor a resume first before reviewing or adding projects.")

    try:
        tailored = clean_resume(json.loads(row["tailored_resume"]))
    except (ValueError, json.JSONDecodeError) as e:
        raise HTTPException(400, "Could not read the current tailored resume.") from e

    if body.action == "import" or body.github_url.strip():
        parsed = parse_github_input(body.github_url)
        if not parsed:
            raise HTTPException(400, "Enter a valid GitHub repository or profile URL (e.g. https://github.com/user/repo).")
        if parsed["kind"] == "profile":
            try:
                repos, _ = talent.github_repos(conn, parsed["username"])
            except talent.TalentError as e:
                raise HTTPException(400, str(e)) from e
            except Exception as e:
                raise HTTPException(502, "Could not fetch repositories from GitHub.") from e
            return {"kind": "profile", "username": parsed["username"], "repos": repos[:10]}

        try:
            repo_ctx = fetch_github_repo(parsed["owner"], parsed["repo"])
        except ValueError as e:
            raise HTTPException(400, str(e)) from e
        except Exception as e:
            raise HTTPException(502, "Could not fetch repository details from GitHub.") from e

        try:
            ai = make_ai(ctx)
        except LLMError as e:
            raise HTTPException(400, str(e)) from e
        ok = False
        try:
            project = draft_github_project(ai.llm, ai.writing_model, ctx.cfg, repo_ctx, row)
            ok = True
        except LLMError as e:
            raise HTTPException(400, str(e)) from e
        except ValueError as e:
            raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
        finally:
            db.record_usage(conn, uid, _counted("resume", ok), ai.billing, ai.provider, ai.writing_model,
                            ai.llm.cost, job_id=job_id)
        return {"kind": "repo", "project": project, **admin_cost_fields(conn, uid, ai.llm)}

    projects = [p for p in (tailored.get("projects") or []) if isinstance(p, dict) and (p.get("name") or p.get("bullets"))]
    if not projects:
        return {
            "kind": "review",
            "should_add": True,
            "summary": "Your resume has no Projects yet — adding a relevant GitHub project will strengthen technical proof.",
            "items": [],
        }

    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    model = getattr(ai, "scoring_model", ai.writing_model)
    ok = False
    try:
        review = review_resume_projects(ai.llm, model, ctx.cfg, _best_master_resume_text(conn, uid, ctx.resume or ""),
                                        tailored, row)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted("resume_questions", ok), ai.billing, ai.provider, model, ai.llm.cost,
                        job_id=job_id)
    return {"kind": "review", **review}


@app.post("/api/jobs/{job_id}/resume/rescore")
def rescore_job_resume(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The match % of the tailored resume as it is now (after edits or a free reuse). Costs one fit check."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not row["tailored_resume"]:
        raise HTTPException(400, "Create a tailored resume first.")
    try:
        doc = clean_resume(json.loads(row["tailored_resume"]))
    except (ValueError, json.JSONDecodeError) as e:
        raise HTTPException(400, "Could not read the current tailored resume.") from e
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, "score", job_id)
    rescore = None
    try:
        rescore = rescore_tailored(ai.llm, ai.scoring_model, ctx.cfg, doc, row)
    finally:
        db.record_usage(conn, uid, _counted("score", rescore is not None), ai.billing, ai.provider, ai.scoring_model,
                        ai.llm.cost, job_id=job_id)
        if rescore is None and charge is not None:
            coins.refund(conn, charge)
    if rescore is None:
        raise HTTPException(502, "Couldn't score the resume right now. Try again in a minute.")
    _settle_ai(conn, ctx, "score", charge, ai, job_id=job_id)
    existing = _read_tailor_audit(row)
    audit = dict(existing) if isinstance(existing, dict) else {}
    audit["tailored_score"] = rescore
    audit["tailored_score_stale"] = False
    db.save_job_doc(conn, uid, job_id, "tailor_audit", audit)
    out = _jobs_out(conn, uid, [db.get(conn, uid, job_id)], full=True)[0]
    out["master_resume"] = _best_master_resume_struct(conn, uid)
    return out


@app.put("/api/jobs/{job_id}/resume")
def save_job_resume(job_id: int, body: dict, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Save the user's edits to a tailored resume, and re-count its job-keyword match (deterministic, no AI) so the
    score on screen always describes the resume as it is now."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if len(json.dumps(body)) > 100_000:
        raise HTTPException(413, "Resume is too large.")
    try:
        resume = clean_resume(body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    db.save_job_doc(conn, uid, job_id, "tailored_resume", resume)

    existing = _read_tailor_audit(row)
    audit = dict(existing) if isinstance(existing, dict) else {}
    coverage = audit.get("coverage")
    try:
        before = clean_resume(json.loads(row["tailored_resume"])) if row["tailored_resume"] else None
    except (ValueError, json.JSONDecodeError):
        before = None
    if before != resume:
        # Edits run no AI, so the match % is from before them: marked, and "Check the new score" re-scores.
        audit["tailored_score_stale"] = True
    try:
        master_text = _best_master_resume_text(conn, uid, account.context(conn, uid).resume or "")
        must_have = (audit.get("audit") or {}).get("must_have_skills")
        coverage = compute_jd_coverage(master_text, resume, must_have, row)
        audit["issues"] = _apply_rules(conn, uid, row, resume, coverage, repair=False)
        audit["coverage"] = coverage
        db.save_job_doc(conn, uid, job_id, "tailor_audit", audit)
    except Exception:  # the edit is saved either way; a stale score is better than a failed save
        log.exception("coverage recount failed for job %s", job_id)
    return {"tailored_resume": resume, "coverage": coverage, "issues": audit.get("issues") or []}


class CoverLetterBody(BaseModel):
    text: str = Field(max_length=20000)


@app.post("/api/jobs/{job_id}/cover-letter")
def create_cover_letter(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    text, cost = _create_doc(conn, uid, job_id, "cover_letter", lambda ai, ctx, row: write_cover_letter(
        ai.llm, ai.writing_model, ctx.cfg, _resume_and_facts(conn, uid, ctx.resume, row), row))
    db.save_job_doc(conn, uid, job_id, "cover_letter", text)
    return {"cover_letter": text, **cost}


@app.put("/api/jobs/{job_id}/cover-letter")
def save_cover_letter(job_id: int, body: CoverLetterBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    _own_job(conn, uid, job_id)
    db.save_job_doc(conn, uid, job_id, "cover_letter", body.text.strip())
    return {"cover_letter": body.text.strip()}


class EmailBody(BaseModel):
    subject: str = Field(max_length=300)
    body: str = Field(max_length=10000)


@app.post("/api/jobs/{job_id}/email")
def create_hr_email(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    email, cost = _create_doc(conn, uid, job_id, "email", lambda ai, ctx, row: write_hr_email(
        ai.llm, ai.writing_model, ctx.cfg, _resume_and_facts(conn, uid, ctx.resume, row), row))
    db.save_job_doc(conn, uid, job_id, "hr_email", email)
    return {"hr_email": email, **cost}


@app.put("/api/jobs/{job_id}/email")
def save_hr_email(job_id: int, body: EmailBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    _own_job(conn, uid, job_id)
    email = clean_email(body.model_dump())
    db.save_job_doc(conn, uid, job_id, "hr_email", email)
    return {"hr_email": email}


# ================================================================== reach the recruiter
def _serper_key(conn) -> str | None:
    return platform_settings.keys(conn).get("serper_key")


def _hunter_key(conn) -> str | None:
    return platform_settings.keys(conn).get("hunter_key")


def _people_out(conn, row, result: dict | None, configured: bool) -> dict:
    """People results with each person's saved verified email (free; never guessed)."""
    if result:
        result = {**result, "recruiters": contact_email.annotate(conn, result["recruiters"]),
                  "managers": contact_email.annotate(conn, result["managers"])}
    return {"configured": configured, "email_finder": bool(_hunter_key(conn)),
            "company": people.display_company(row["company"]), "result": result}


@app.get("/api/jobs/{job_id}/people")
def get_people(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Saved recruiter / hiring-manager results for this job's company. Never runs a (paid) search."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    return _people_out(conn, row, people.cached(conn, row["company"], row["title"]), bool(_serper_key(conn)))


@app.post("/api/jobs/{job_id}/people")
def find_people(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Search Google (via Serper.dev) for this company's recruiters and hiring managers on LinkedIn."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    key = _serper_key(conn)
    if not key:
        raise HTTPException(400, "Recruiter search is not set up on this platform yet (the admin needs to add a "
                                 "Serper.dev key). Use the LinkedIn search buttons meanwhile.")
    ctx = account.context(conn, uid)
    charge = None
    if people.cached(conn, row["company"], row["title"]) is None:  # saved results stay free
        charge = _charge(conn, ctx, "people", job_id)
    try:
        result = people.find(conn, key, row["company"], row["title"])
    except people.PeopleError as e:
        coins.refund(conn, charge)
        raise HTTPException(502, str(e)) from e
    except Exception:
        coins.refund(conn, charge)
        raise
    if result["searches"]:
        cost = SimpleNamespace(calls=result["searches"], input_tokens=0, output_tokens=0,
                               usd=result["searches"] * people.COST_PER_SEARCH_USD)
        db.record_usage(conn, uid, "people", "platform", "serper", None, cost, job_id=job_id)
    return _people_out(conn, row, result, True)


class EmailFindBody(BaseModel):
    url: str = Field(max_length=300)


@app.post("/api/jobs/{job_id}/people/email")
def find_person_email(job_id: int, body: EmailFindBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Verified work email for one person from this job's recruiter list. Saved answers are free; a new lookup
    costs coins only when a verified email is found (refunded otherwise)."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    result = people.cached(conn, row["company"], row["title"])
    url = contact_email.canon_url(body.url)
    person = next((p for p in (result or {}).get("recruiters", []) + (result or {}).get("managers", [])
                   if contact_email.canon_url(p["url"]) == url), None) if url else None
    if not person:  # only people we listed for this job: not a free-for-all email lookup
        raise HTTPException(400, "Find recruiters for this job first, then look up their email.")
    hit = contact_email.known(conn, url)
    if hit:
        return {**hit, "charged": False}
    key = _hunter_key(conn)
    if not key:
        raise HTTPException(400, "Email lookup is not set up on this platform yet. Reach them on LinkedIn instead.")
    limit = int(platform_settings.settings(conn).get("email_finder_monthly_limit") or 0)
    if limit and contact_email.found_this_month(conn) >= limit:
        raise HTTPException(429, "Email lookups are used up for this month. Reach them on LinkedIn with a note instead.")
    ctx = account.context(conn, uid)
    charge = _charge(conn, ctx, "email_find", job_id)
    try:
        out = contact_email.lookup(conn, key, url, person["name"], people.display_company(row["company"]))
    except contact_email.EmailFindError as e:
        coins.refund(conn, charge)
        raise HTTPException(502, str(e)) from e
    except Exception:
        coins.refund(conn, charge)
        raise
    if out["status"] != "valid":
        coins.refund(conn, charge)  # nothing verified: nothing charged
    return {**out, "charged": out["status"] == "valid" and bool(charge)}


class BounceBody(BaseModel):
    emails: list[str] = Field(max_length=5)


@app.post("/api/people/email/bounced")
def report_email_bounced(body: BounceBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The user's mail to a verified address bounced: hide that address for everyone."""
    return {"hidden": sum(contact_email.report_bounce(conn, e[:200]) for e in body.emails)}


@app.get("/api/profile/suggest-colleges")
def suggest_colleges(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return {"colleges": people.suggest_colleges(account.context(conn, uid).resume or "")}


@app.get("/api/jobs/{job_id}/warm")
def get_warm(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """People you may know at this company (your college / past companies): saved results only, no search."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    ctx = account.context(conn, uid)
    terms = people.warm_terms(ctx.cfg)
    return {"configured": bool(_serper_key(conn)), "company": people.display_company(row["company"]),
            "groups": people.warm_cached(conn, row["company"], terms)}


@app.post("/api/jobs/{job_id}/warm")
def find_warm(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    key = _serper_key(conn)
    if not key:
        raise HTTPException(400, "People search is not set up on this platform yet. Use the LinkedIn buttons.")
    ctx = account.context(conn, uid)
    terms = people.warm_terms(ctx.cfg)
    if not terms:
        raise HTTPException(400, "Add your college or past companies in Settings first.")
    uncached = [g for g in people.warm_cached(conn, row["company"], terms) if g["people"] is None]
    charge = _charge(conn, ctx, "warm", job_id) if uncached else None  # saved results stay free
    try:
        groups, searches = people.find_warm(conn, key, row["company"], terms)
    except people.PeopleError as e:
        coins.refund(conn, charge)
        raise HTTPException(502, str(e)) from e
    except Exception:
        coins.refund(conn, charge)
        raise
    if searches:
        cost = SimpleNamespace(calls=searches, input_tokens=0, output_tokens=0,
                               usd=searches * people.COST_PER_SEARCH_USD)
        db.record_usage(conn, uid, "people", "platform", "serper", None, cost, job_id=job_id)
    return {"configured": True, "company": people.display_company(row["company"]), "groups": groups}


class NoteBody(BaseModel):
    name: str = Field(default="", max_length=100)
    headline: str = Field(default="", max_length=200)


class LinkedInAnswerBody(NoteBody):
    said: str = Field(default="", max_length=1500)
    draft: str = Field(default="", max_length=1500)


@app.post("/api/jobs/{job_id}/linkedin-answer")
def create_linkedin_answer(job_id: int, body: LinkedInAnswerBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The answer to a recruiter in a LinkedIn chat, written again by AI. What they wrote is used here and not kept."""
    text, cost = _create_doc(conn, uid, job_id, "linkedin_note", lambda ai, ctx, row: write_linkedin_answer(
        ai.llm, ai.writing_model, ctx.cfg, ctx.resume, row, body.name.strip(), body.said.strip(), body.draft.strip()))
    return {"message": text, **cost}


@app.post("/api/jobs/{job_id}/linkedin-note")
def create_linkedin_note(job_id: int, body: NoteBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """A LinkedIn connection-request note (max 200 characters) for this job, optionally to a named person."""
    note, cost = _create_doc(conn, uid, job_id, "linkedin_note", lambda ai, ctx, row: write_connection_note(
        ai.llm, ai.writing_model, ctx.cfg, ctx.resume, row, body.name.strip(), body.headline.strip()))
    return {"note": note, **cost}


# ================================================================== interview prep (prompts + native AI coach)
def _require_interview_prep_enabled(conn) -> None:
    if not platform_settings.settings(conn).get("interview_prep_enabled"):
        raise HTTPException(403, "Interview preparation is coming soon.")


@app.get("/api/jobs/{job_id}/interview-prompts")
def interview_prompts(job_id: int, round: Literal["mixed", "technical", "hr"] = "mixed",
                      questions: int = 8, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Ready-made prompts (job + resume inside) for the user to paste into Gemini / ChatGPT / Claude."""
    _require_interview_prep_enabled(conn)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    ctx = account.context(conn, uid)
    return interview.prompts(row, ctx.resume, round, max(3, min(15, questions)))


@app.post("/api/jobs/{job_id}/interview-prep")
def create_interview_prep(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Generate a structured, job-tailored interview prep pack inside ApplyAlter and save it with the job."""
    _require_interview_prep_enabled(conn)
    prep, cost = _create_doc(
        conn,
        uid,
        job_id,
        "interview_prep",
        lambda ai, ctx, row: interview.generate_prep_pack(ai.llm, ai.writing_model, row, ctx.resume),
    )
    db.save_job_doc(conn, uid, job_id, "interview_prep", prep)
    return {"prep": prep, **cost}


class MockTurn(BaseModel):
    question: str = Field(max_length=1000)
    answer: str = Field(default="", max_length=5000)


class MockInterviewBody(BaseModel):
    round: Literal["mixed", "technical", "hr"] = "mixed"
    total_questions: int = Field(default=5, ge=3, le=10)
    history: list[MockTurn] = Field(default_factory=list, max_length=15)
    action: Literal["start", "answer", "skip", "finish"] = "start"
    user_answer: str = Field(default="", max_length=5000)
    session_id: str | None = Field(default=None, max_length=40)


@app.post("/api/jobs/{job_id}/mock-interview")
def mock_interview_step(job_id: int, body: MockInterviewBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Run one turn of an interactive in-app mock interview and persist session progress."""
    import uuid

    _require_interview_prep_enabled(conn)
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    if body.action != "start":  # every answer is an AI call, covered by the mock's start price (up to a limit)
        try:
            coins.mock_turn_allowed(conn, uid, job_id)
        except coins.CoinError as e:
            raise HTTPException(402, str(e)) from e
        if over_budget(ctx):
            raise HTTPException(429, BUDGET_MSG)
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, "mock_interview", job_id) if body.action == "start" else None
    kind = "mock_interview" if body.action == "start" else "mock_turn"
    ok = False
    try:
        res = interview.run_mock_step(
            ai.llm,
            ai.writing_model,
            row,
            ctx.resume,
            round_type=body.round,
            total_questions=body.total_questions,
            history=[t.model_dump() for t in body.history],
            action=body.action,
            user_answer=body.user_answer,
        )
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted(kind, ok), ai.billing, ai.provider, ai.writing_model, ai.llm.cost,
                        job_id=job_id)
        if not ok:
            coins.refund(conn, charge)
    if charge is not None:
        _settle_ai(conn, ctx, kind, charge, ai, job_id=job_id)

    try:
        sessions = json.loads(row["mock_history"]) if row["mock_history"] else []
        if not isinstance(sessions, list):
            sessions = []
    except (json.JSONDecodeError, KeyError, TypeError):
        sessions = []

    sid = body.session_id or uuid.uuid4().hex[:10]
    existing = next((s for s in sessions if isinstance(s, dict) and s.get("id") == sid), None)
    if body.action == "start" or existing is None:
        existing = {
            "id": sid,
            "round": body.round,
            "total_questions": body.total_questions,
            "started_at": datetime.now().isoformat(timespec="seconds"),
            "turns": [],
            "current_question": res.get("next_question"),
            "finished": res.get("finished", False),
            "final_report": res.get("final_report"),
        }
        sessions.insert(0, existing)
        sessions = sessions[:10]
    else:
        if body.action in ("answer", "skip") and body.history:
            latest = body.history[-1]
            existing.setdefault("turns", []).append({
                "question": latest.question,
                "answer": "(Skipped)" if body.action == "skip" else body.user_answer.strip(),
                "skipped": body.action == "skip",
                "feedback": res.get("feedback"),
            })
        existing["current_question"] = res.get("next_question")
        existing["finished"] = bool(res.get("finished"))
        if res.get("final_report"):
            existing["final_report"] = res.get("final_report")
    db.save_job_doc(conn, uid, job_id, "mock_history", sessions)
    return {**res, "session_id": sid, "mock_history": sessions, **admin_cost_fields(conn, uid, ai.llm)}


# ================================================================== account data (privacy)
class DeleteAccountBody(BaseModel):
    password: str = Field(max_length=200)


class ProfileBody(BaseModel):
    name: str = Field(max_length=100)


@app.patch("/api/account/profile")
def update_profile(body: ProfileBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Change my name (shown in the app and used in letters and emails the AI writes)."""
    try:
        account.rename(conn, uid, body.name)
    except AccountError as e:
        raise HTTPException(400, str(e)) from e
    return _me(conn, uid)


class PasswordBody(BaseModel):
    # one of the two: the current password, or the 6-digit code from /api/account/password/code
    current_password: str | None = Field(default=None, max_length=200)
    code: str | None = Field(default=None, max_length=12)
    new_password: str = Field(max_length=200)


@app.post("/api/account/password/code")
def send_password_code(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Email me a code to change my password without the current one (3 an hour, like other auth emails)."""
    if not mailer.auth_configured():
        raise HTTPException(503, "Email isn't set up on this server, so no code can be sent. "
                                 "Change it with your current password, or contact us.")
    key = f"pwcode-send:{uid}"
    EMAIL_LIMITER.check(key)
    EMAIL_LIMITER.fail(key)
    try:
        email = account.send_password_code(conn, uid)
    except AccountError as e:
        raise HTTPException(400, str(e)) from e
    return {"ok": True, "email": email, "minutes": account.PASSWORD_CODE_MINUTES}


@app.post("/api/account/password")
def change_password(body: PasswordBody, request: Request, response: Response, uid: int = Depends(current_user),
                    conn=Depends(get_conn)):
    """Change my password with the current one or an emailed code (wrong tries rate limited like login).
    Other devices are logged out."""
    # per account, not per address: a code is only 6 digits, so guesses from many addresses must count together
    key = f"pw:{uid}" if body.code else f"pw:{uid}:{_client(request)}"
    LIMITER.check(key)
    try:
        if body.code:
            account.change_password_with_code(conn, uid, body.code, body.new_password)
        else:
            account.change_password(conn, uid, body.current_password or "", body.new_password)
    except AccountError as e:
        if "current password" in str(e) or "code" in str(e):
            LIMITER.fail(key)
        raise HTTPException(400, str(e)) from e
    LIMITER.reset(key)
    _set_session(response, conn, uid)  # this device stays logged in with the new epoch
    return _me(conn, uid)


@app.post("/api/account/choose-free")
def choose_free(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Kept for older app versions: there is no plan to choose any more (coins, see agent/coins.py)."""
    account.choose_free_plan(conn, uid)
    return _me(conn, uid)


@app.post("/api/account/delete")
def delete_account(body: DeleteAccountBody, request: Request, response: Response,
                   uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Permanently delete my account and my data. Needs the password (rate limited like login)."""
    key = f"delete|{uid}|{_client(request)}"
    LIMITER.check(key)
    try:
        account.delete_account(conn, uid, body.password)
    except AccountError as e:
        if "password" in str(e).lower():
            LIMITER.fail(key)
        raise HTTPException(400, str(e)) from e
    runs.forget(uid)
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


class MfaCodeBody(BaseModel):
    code: str = Field(max_length=16)


class MfaDisableBody(BaseModel):
    password: str = Field(default="", max_length=200)
    code: str = Field(max_length=32)  # authenticator code or a recovery code (lost phone)


def _mfa_admin_only(conn, uid: int) -> None:
    """2-step login is for admin accounts only (2026-12-24). Turning it off stays open to anyone."""
    if db.user_by_id(conn, uid)["role"] != "admin":
        raise HTTPException(403, "2-step login is only for admin accounts.")


@app.post("/api/account/mfa/setup")
def mfa_setup(uid: int = Depends(current_user), conn=Depends(get_conn)):
    _mfa_admin_only(conn, uid)
    try:
        secret, otpauth_url = account.setup_mfa(conn, uid)
    except AccountError as e:
        raise HTTPException(400, str(e)) from e
    return {"secret": secret, "otpauth_url": otpauth_url}


@app.post("/api/account/mfa/enable")
def mfa_enable(body: MfaCodeBody, request: Request, uid: int = Depends(current_user), conn=Depends(get_conn)):
    _mfa_admin_only(conn, uid)
    key = f"mfa-enable|{uid}|{_client(request)}"
    LIMITER.check(key)
    try:
        codes = account.enable_mfa(conn, uid, body.code)
    except AccountError as e:
        LIMITER.fail(key)
        raise HTTPException(400, str(e)) from e
    LIMITER.reset(key)
    return {**_me(conn, uid), "recovery_codes": codes}


@app.post("/api/account/mfa/recovery-codes")
def mfa_recovery_codes(body: MfaCodeBody, request: Request, uid: int = Depends(current_user),
                       conn=Depends(get_conn)):
    """New set of 10 recovery codes; the old ones stop working. Needs a current authenticator code."""
    _mfa_admin_only(conn, uid)
    key = f"mfa-codes|{uid}|{_client(request)}"
    LIMITER.check(key)
    try:
        codes = account.regenerate_recovery_codes(conn, uid, body.code)
    except AccountError as e:
        LIMITER.fail(key)
        raise HTTPException(400, str(e)) from e
    LIMITER.reset(key)
    return {**_me(conn, uid), "recovery_codes": codes}


@app.post("/api/account/mfa/disable")
def mfa_disable(body: MfaDisableBody, request: Request, uid: int = Depends(current_user), conn=Depends(get_conn)):
    key = f"mfa-disable|{uid}|{_client(request)}"
    LIMITER.check(key)
    try:
        account.disable_mfa(conn, uid, body.password, body.code)
    except AccountError as e:
        LIMITER.fail(key)
        raise HTTPException(400, str(e)) from e
    LIMITER.reset(key)
    return _me(conn, uid)


# ================================================================== stats / settings / resume
def _top_missing(conn, uid: int, n: int = 8) -> list[tuple[str, int]]:
    """Skills that well-matched jobs asked for and the resume lacks, most frequent first."""
    missing: dict[str, int] = {}
    shown: dict[str, str] = {}  # keep the spelling the jobs use ("GraphQL", not "Graphql")
    for (m,) in conn.execute("SELECT missing FROM jobs WHERE user_id = ? AND score >= 50", (uid,)):
        for skill in json.loads(m or "[]"):
            key = skill.strip().lower()
            if not key:
                continue
            missing[key] = missing.get(key, 0) + 1
            shown.setdefault(key, skill.strip())
    return [(shown[k], c) for k, c in sorted(missing.items(), key=lambda x: -x[1])[:n]]


@app.get("/api/skill-gaps")
def skill_gaps(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Skills the user's good matches (score 50+) ask for that the resume lacks, with how many jobs ask, a few of
    those jobs, and what the user told us about the skill (skill bank: has it / doesn't). Plain SQL, no AI."""
    rows = conn.execute("SELECT id, title, company, score, missing FROM jobs WHERE user_id = ? AND score >= 50 "
                        "ORDER BY score DESC", (uid,)).fetchall()
    bank = {r["skill_key"]: bool(r["has"]) for r in db.skill_bank(conn, uid) if r["kind"] == "skill"}
    gaps: dict[str, dict] = {}
    for r in rows:
        seen: set[str] = set()
        for skill in json.loads(r["missing"] or "[]"):
            label = str(skill).strip()
            key = jd_reqs.skill_key(label) if label else ""
            if not key.strip(": ") or key in seen:
                continue
            seen.add(key)
            g = gaps.setdefault(key, {"skill": label, "key": key, "count": 0, "jobs": []})
            g["count"] += 1
            if len(g["jobs"]) < 3:
                g["jobs"].append({"id": r["id"], "title": r["title"], "company": r["company"]})
    items = sorted(gaps.values(), key=lambda g: -g["count"])[:12]
    for g in items:
        g["has"] = bank.get(g["key"])  # True / False / None (not answered)
    return {"total_jobs": len(rows), "items": items}


_TITLE_NOISE = re.compile(r"\b(senior|sr|junior|jr|lead|principal|staff|intern|trainee|fresher|associate|"
                          r"i{1,3}|iv|[0-9]+\+?\s*(?:yrs?|years?))\b\.?", re.I)


_GENERIC_TITLE_WORDS = {"engineer", "developer", "manager", "analyst", "executive", "consultant", "specialist",
                        "associate", "officer", "member", "staff", "programmer", "team"}


def _clean_title(title: str) -> str:
    """'Senior React Developer - Payments (Remote)' -> 'React Developer'."""
    t = re.split(r"\s*[|–—/:,]\s*|\s+-\s+|\(|\[", title or "")[0]
    t = _TITLE_NOISE.sub(" ", t)
    return re.sub(r"\s+", " ", t).strip(" -–—,.")


@app.get("/api/portal-titles")
def portal_titles(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Job titles that keep coming up among the user's best matches (score 70+, or saved / applied), most frequent
    first, for the portal searches: the words real posts use for this person's job. Plain SQL, no AI."""
    rows = conn.execute("SELECT title FROM jobs WHERE user_id = ? AND (score >= 70 OR status IN "
                        "('shortlisted', 'applied', 'interview', 'offer'))", (uid,)).fetchall()
    count: dict[str, int] = {}
    shown: dict[str, str] = {}
    for (title,) in rows:
        c = _clean_title(title)
        if not (2 < len(c) <= 40) or len(c.split()) > 4 or not (set(c.lower().split()) - _GENERIC_TITLE_WORDS):
            continue  # too long, or nothing but "Engineer" / "Developer" left: too broad to search for
        k = c.lower()
        count[k] = count.get(k, 0) + 1
        shown.setdefault(k, c)
    top = [shown[k] for k, n in sorted(count.items(), key=lambda x: -x[1]) if n >= 2][:4]
    return {"titles": top, "from_jobs": len(rows)}


class SearchTitleChoices(BaseModel):
    removed: list[str] = Field(default_factory=list, max_length=60)
    added: list[str] = Field(default_factory=list, max_length=30)


@app.get("/api/search-titles")
def get_search_titles(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The titles for the user's portal searches: AI titles for this profile (`stale` when the profile changed
    since), and the titles the user switched off or added."""
    from . import search_titles
    cfg = account.context(conn, uid).cfg
    switched = search_titles.auto_off(conn, uid, _skipped_titles(conn, uid, cfg))
    data = search_titles.get(conn, uid)
    return {**data, "auto_off": switched, "stale": data["ai"] is None or data["ai_for"] != search_titles.signature(cfg)}


def _skipped_titles(conn, uid: int, cfg: dict) -> list[str]:
    """Titles whose jobs the user skipped SKIP_AT+ times and never saved or applied to; never their own main roles."""
    from . import search_titles
    own = {str(k).strip().lower() for k in ((cfg.get("search") or {}).get("keywords") or [])}
    skipped: dict[str, int] = {}
    good: set[str] = set()
    shown: dict[str, str] = {}
    for r in conn.execute("SELECT title, status FROM jobs WHERE user_id = ? AND status IN "
                          "('skipped', 'shortlisted', 'applied', 'interview', 'offer')", (uid,)):
        c = _clean_title(r["title"])
        if not (2 < len(c) <= 40) or not (set(c.lower().split()) - _GENERIC_TITLE_WORDS):
            continue
        k = c.lower()
        shown.setdefault(k, c)
        if r["status"] == "skipped":
            skipped[k] = skipped.get(k, 0) + 1
        else:
            good.add(k)
    return [shown[k] for k, n in sorted(skipped.items(), key=lambda x: -x[1])
            if n >= search_titles.SKIP_AT and k not in good and k not in own][:10]


@app.post("/api/search-titles/ai")
def make_search_titles(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Ask the AI, once per profile, what employers call this person's job. Free (one small call); a few a day."""
    from . import search_titles
    from .providers import make_ai
    ctx = account.context(conn, uid)
    data = search_titles.get(conn, uid)
    sig = search_titles.signature(ctx.cfg)
    if data["ai"] is not None and data["ai_for"] == sig:
        return {**data, "stale": False}
    if not ((ctx.cfg.get("search") or {}).get("keywords") or (ctx.cfg.get("search") or {}).get("skills")):
        raise HTTPException(400, "Add the job titles you want in Settings first.")
    if search_titles.calls_today(conn, uid) >= search_titles.DAILY_LIMIT:
        raise HTTPException(429, "Job titles were already worked out a few times today. Try again tomorrow.")
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    ok = False
    try:
        titles = search_titles.ask_ai(ai.llm, ai.scoring_model, ctx.cfg)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, "search_titles" if ok else "search_titles_failed", ai.billing, ai.provider,
                        ai.scoring_model, ai.llm.cost)
    return {**search_titles.store_ai(conn, uid, ctx.cfg, titles), "stale": False}


@app.put("/api/search-titles")
def put_search_titles(body: SearchTitleChoices, uid: int = Depends(current_user), conn=Depends(get_conn)):
    from . import search_titles
    data = search_titles.save_choices(conn, uid, body.removed, body.added)
    cfg = account.context(conn, uid).cfg
    return {**data, "stale": data["ai"] is None or data["ai_for"] != search_titles.signature(cfg)}


class PortalResult(BaseModel):
    url: str = Field(min_length=8, max_length=2000)
    cards: int = Field(ge=1, le=500)
    avg_match: int = Field(ge=0, le=100)
    good: int = Field(ge=0, le=500)


@app.post("/api/portal-results")
def portal_result(body: PortalResult, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The extension's match % summary of one job-board search page. The same page again within 12 hours updates
    its row (scrolling loads more cards), so one search counts once."""
    from urllib.parse import urlparse
    host = (urlparse(body.url).hostname or "").lower().removeprefix("www.")
    if not host:
        raise HTTPException(400, "Not a web address")
    good = min(body.good, body.cards)
    since = (datetime.now() - timedelta(hours=12)).isoformat(timespec="seconds")
    row = conn.execute("SELECT id FROM portal_results WHERE user_id = ? AND url = ? AND created_at >= ? ORDER BY id DESC",
                       (uid, body.url[:2000], since)).fetchone()
    if row:
        conn.execute("UPDATE portal_results SET cards = ?, avg_match = ?, good = ? WHERE id = ?",
                     (body.cards, body.avg_match, good, row["id"]))
    else:
        conn.execute("INSERT INTO portal_results (user_id, host, url, cards, avg_match, good, created_at) "
                     "VALUES (?, ?, ?, ?, ?, ?, ?)", (uid, host, body.url[:2000], body.cards, body.avg_match, good,
                                                      datetime.now().isoformat(timespec="seconds")))
    conn.commit()
    return {"ok": True}


@app.get("/api/portal-stats")
def portal_stats(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Per job site the user saved jobs from (by hand or with the extension): how many, how many they applied to,
    and the average match score, so the Portals page can put the sites that work for them first. No AI."""
    from urllib.parse import urlparse

    out: dict[str, dict] = {}
    for r in conn.execute("SELECT url, score, status, title FROM jobs WHERE user_id = ? AND source = 'manual' "
                          "AND url IS NOT NULL AND url <> ''", (uid,)):
        host = (urlparse(r["url"]).hostname or "").lower().removeprefix("www.")
        if not host:
            continue
        s = out.setdefault(host, {"host": host, "saved": 0, "applied": 0, "scores": [], "titles": {}})
        s["saved"] += 1
        if r["status"] in ("applied", "interview", "offer"):
            s["applied"] += 1
        if r["score"] is not None:
            s["scores"].append(int(r["score"]))
        # the titles that worked on this site (saved and kept, applied, or a strong match): searched first there
        if r["status"] in ("shortlisted", "applied", "interview", "offer") or (r["score"] or 0) >= 70:
            c = _clean_title(r["title"] or "")
            if 2 < len(c) <= 40 and len(c.split()) <= 4 and set(c.lower().split()) - _GENERIC_TITLE_WORDS:
                s["titles"][c] = s["titles"].get(c, 0) + 1
    items = [{"host": s["host"], "saved": s["saved"], "applied": s["applied"],
              "avg_score": round(sum(s["scores"]) / len(s["scores"])) if s["scores"] else None,
              "titles": [t for t, _ in sorted(s["titles"].items(), key=lambda x: -x[1])][:3]}
             for s in out.values()]
    # what the user's searches on each site showed over 30 days (the extension's match %), weighted by cards
    since = (datetime.now() - timedelta(days=30)).isoformat(timespec="seconds")
    by_host = {i["host"]: i for i in items}
    for r in conn.execute("SELECT host, COUNT(*) AS n, SUM(cards) AS cards, SUM(avg_match * cards) AS pts, SUM(good) AS good "
                          "FROM portal_results WHERE user_id = ? AND created_at >= ? GROUP BY host", (uid, since)):
        i = by_host.get(r["host"])
        if not i:
            i = {"host": r["host"], "saved": 0, "applied": 0, "avg_score": None, "titles": []}
            items.append(i)
            by_host[r["host"]] = i
        cards = int(r["cards"] or 0)
        i["searches"] = int(r["n"])
        i["results_match"] = round(int(r["pts"] or 0) / cards) if cards else None
        i["results_good"] = int(r["good"] or 0)
        i["results_cards"] = cards
    return {"items": sorted(items, key=lambda x: -x["saved"])}


@app.get("/api/announcement")
def announcement(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The admin's current in-app message for this user (or null)."""
    return {"announcement": admin_api.current_announcement(conn, "paid" if coins.has_purchased(conn, uid) else "free")}


@app.get("/api/dashboard")
def dashboard_cards(since: str | None = Query(default=None, max_length=40),
                    uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The dashboard's job cards (agent/dashboard.py) plus daily jobs and expiring-spark hints in one call."""
    from . import dashboard

    ctx = account.context(conn, uid)
    threshold = int(((ctx.cfg.get("ai") or {}).get("show_min_score")) or 60)
    data = dashboard.summary(conn, uid, threshold, since, _jobs_out)
    # Include the latest daily run list so the dashboard renders one unified Action Queue without extra fan-out.
    data["daily_jobs"] = dashboard.daily_for_triage(conn, uid, scheduler.latest_jobs(conn, uid), _jobs_out)
    data["daily_status"] = scheduler.user_status(conn, ctx)
    # Surface any sparks expiring within the next 7 days (honest reminder in the right rail).
    soon = []
    cutoff = (datetime.now() + timedelta(days=7)).isoformat()
    for lot in coins.lots(conn, uid):
        exp = lot.get("expires_at")
        rem = int(lot.get("remaining") or 0)
        # daily sparks always expire within a week: warning about them would show every day (no reminders for
        # them, as in coins.NO_REMINDER_SOURCES)
        if exp and exp <= cutoff and rem > 0 and lot.get("source") not in coins.NO_REMINDER_SOURCES:
            soon.append({"coins": rem, "expires_at": exp, "kind": lot.get("source") or ""})
    data["expiring_sparks"] = soon[:3]
    return data


@app.get("/api/stats")
def stats(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    ctx = account.context(conn, uid)
    choice = choose(ctx)
    top_missing = _top_missing(conn, uid)
    # one pass over the user's jobs for every number below (it was four: counts, scored, average, total)
    counts, scored, score_sum = {}, 0, 0
    for st, n, n_scored, s_sum in conn.execute(
            "SELECT status, COUNT(*), COUNT(score), COALESCE(SUM(score), 0) FROM jobs WHERE user_id = ? GROUP BY status",
            (uid,)).fetchall():
        counts[st] = n
        scored += n_scored
        score_sum += s_sum
    _welcome(conn, ctx)
    return {
        "counts": counts,
        "scored": scored,
        "avg_score": round(score_sum / scored, 1) if scored else 0,
        "total_jobs": sum(counts.values()),
        "top_missing_skills": [{"skill": s, "count": c} for s, c in top_missing],
        "resume_found": bool(ctx.resume),
        "ai_provider": choice.provider if choice else (ctx.platform or {}).get("ai_provider", "claude"),
        "ai_key_set": choice is not None,
        "ai_billing": choice.billing if choice else "none",
        "adzuna_key_set": bool(pipeline.source_keys(ctx).adzuna_app_id),
        "coins": coins.summary(conn, uid, ctx.coin_free, daily=not ctx.is_admin),
        "is_admin": ctx.is_admin,
        "act_as_user": ctx.act_as_user and ctx.is_admin,
        # New users start from example search settings; ask them to review until they save their own.
        "search_reviewed": bool(ctx.cfg.get("meta", {}).get("search_reviewed")),
        "search_from_resume": bool(ctx.cfg.get("meta", {}).get("from_resume")),
        "referrals_set": bool(ctx.cfg.get("profile", {}).get("colleges") or ctx.cfg.get("profile", {}).get("past_companies")),
        "email_verified": ctx.email_verified,
        "verification_required": ctx.verification_required,
        "interview_prep_enabled": bool((ctx.platform or {}).get("interview_prep_enabled")),
        # When the automatic daily search runs (admin setting, India time), for "Next search ..." on the dashboard
        "daily_search": _daily_brief(conn, ctx),
        "ai_blocked_reason": None if choice else no_key_message(ctx),
    }


def _daily_brief(conn, ctx) -> dict:
    st = scheduler.user_status(conn, ctx)
    return {"on": st["on"], "needs_email": not st["steps"]["email"], "hour_ist": st["hour"]}


class DailySettings(BaseModel):
    model_config = {"extra": "forbid"}
    on: bool | None = None
    hour: int | None = None
    default_hour: bool = False   # true: follow the site's default time again
    email_digest: bool | None = None


@app.get("/api/daily")
def daily_status(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The daily job search for this user: on or not, what's missing, next list time, how the last one went."""
    return scheduler.user_status(conn, account.context(conn, uid))


@app.put("/api/daily")
def daily_save(body: DailySettings, uid: int = Depends(current_user), conn=Depends(get_conn)):
    ctx = account.context(conn, uid)
    cfg = ctx.cfg
    sched = dict(cfg.get("schedule") or {})
    if body.on is not None:
        sched["daily_run"] = body.on
    if body.email_digest is not None:
        sched["email_digest"] = body.email_digest
    if body.default_hour:
        sched["hour"] = None
    elif body.hour is not None:
        sched["hour"] = body.hour
    cfg["schedule"] = sched
    try:
        account.save_config(conn, uid, cfg)
    except ConfigError as e:
        raise HTTPException(400, str(e)) from e
    return scheduler.user_status(conn, account.context(conn, uid))


@app.get("/api/daily/jobs")
def daily_jobs(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The jobs the latest daily search found, for the in-app daily list (the email shows the top few)."""
    return scheduler.latest_jobs(conn, uid)


@app.get("/api/config")
def get_config(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    return account.context(conn, uid).cfg


@app.put("/api/config")
def put_config(cfg: dict, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    try:
        if isinstance(cfg, dict):
            meta = cfg.get("meta") if isinstance(cfg.get("meta"), dict) else {}
            # Only a saved search counts as "reviewed": saving just a name keeps the resume autofill available.
            search = cfg.get("search") if isinstance(cfg.get("search"), dict) else {}
            if any(str(k).strip() for k in (search.get("keywords") or [])):
                meta = {**meta, "search_reviewed": True}
                _title_words_follow(account.context(conn, uid).cfg.get("search") or {}, search)
            cfg["meta"] = meta
        saved = account.save_config(conn, uid, cfg)
        return platform_settings.apply_ai_settings(saved, platform_settings.settings(conn))
    except ConfigError as e:
        raise HTTPException(400, str(e)) from e


def _title_words_follow(before: dict, search: dict) -> None:
    """New roles bring their own title words. Changing "Frontend Developer" to "Accountant" used to keep the old words, and
    every accountant job was filtered out. Words the user typed themselves stay."""
    was, now = before.get("keywords") or [], search.get("keywords") or []
    words = search.get("title_must_include")
    if not isinstance(words, list) or not isinstance(now, list) or sorted(map(str, was)) == sorted(map(str, now)):
        return
    if words != (before.get("title_must_include") or []):
        return  # changed by hand in this same save
    made = set(job_roles.title_words([str(k) for k in was]))
    search["title_must_include"] = [*job_roles.title_words([str(k) for k in now]), *(w for w in words if w not in made and w not in _OLD_TITLE_WORDS)]


# What resumes filled in before 2027-01-02 (personalize.ROLE_TITLES): ours, not the user's.
_OLD_TITLE_WORDS = {w for ws in personalize.ROLE_TITLES.values() for w in ws} | set(job_roles.GENERIC_SOFTWARE)


class RolesBody(BaseModel):
    skills: list[str] = Field(default_factory=list, max_length=60)
    current_title: str = Field(default="", max_length=120)


@app.post("/api/roles/suggest")
def suggest_roles(body: RolesBody, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """The roles these skills fit, under every name employers use (free, no AI): `roles` are filled in, `more` offered."""
    text = db.settings(conn, uid)["resume_text"] or ""
    return job_roles.suggest(text[:60_000], [s.strip()[:60] for s in body.skills if s.strip()], body.current_title.strip())


def _personalize_after_resume(conn, uid: int, text: str) -> dict | None:
    cfg = account.context(conn, uid).cfg
    if not personalize.may_personalize(cfg):
        return None
    new_cfg, personalized = personalize.from_resume(cfg, text)
    if personalized:
        try:
            account.save_config(conn, uid, new_cfg)
        except ConfigError:
            return None
    return personalized


def _save_and_personalize_resume(
    conn,
    uid: int,
    filename: str,
    text: str,
    file_bytes: bytes | None = None,
    file_mime: str | None = None,
) -> dict:
    account.save_resume(conn, uid, filename, text, file_bytes=file_bytes, file_mime=file_mime)
    # Starter settings (React in Bangalore...) don't fit most people: fill role, skills and experience from the
    # resume, unless the user already saved their own search settings.
    personalized = _personalize_after_resume(conn, uid, text)
    return {"saved_as": filename, "characters": len(text), "preview": text[:600], "text": text,
            "personalized": personalized}


@app.get("/api/resume")
def get_resume(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    s = db.settings(conn, uid)
    text = s["resume_text"] or ""
    template = resume_builder.normalize_template(s["resume_template"] if "resume_template" in s.keys() else "classic")
    has_builder = bool(s["resume_json"] if "resume_json" in s.keys() else None)
    fm = conn.execute("SELECT resume_file_mime FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
    # file_kind: "docx" | "pdf" | None. "Mera design" (template "original") needs an uploaded Word or PDF file.
    return {"name": s["resume_name"], "characters": len(text), "preview": text[:600], "text": text,
            "template": template, "has_builder": has_builder,
            "file_kind": apply.original_kind(fm["resume_file_mime"]) if fm else None}


@app.get("/api/resume/builder")
def get_resume_builder(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Load the structured resume for the Resume Builder (saved JSON, parsed uploaded text, or starter profile)."""
    s = db.settings(conn, uid)
    u = db.user_by_id(conn, uid)
    ctx = account.context(conn, uid)
    template = resume_builder.normalize_template(s["resume_template"] if "resume_template" in s.keys() else "classic")
    raw_json = s["resume_json"] if "resume_json" in s.keys() else None
    text = (s["resume_text"] or "").strip()
    if raw_json:
        try:
            data = resume_builder.clean_builder_resume(json.loads(raw_json))
            return {"resume": data, "template": template, "from_import": False, "has_uploaded_resume": bool(text)}
        except ValueError:
            pass
    if text:
        data = resume_builder.parse_resume_text(
            text,
            fallback_name=(u["name"] or "") if u else "",
            fallback_email=(u["email"] or "") if u else "",
        )
        return {"resume": data, "template": template, "from_import": True, "has_uploaded_resume": True}
    ap = apply.get(conn, uid)
    data = resume_builder.starter_resume(
        name=(u["name"] or "") if u else "",
        email=(u["email"] or "") if u else "",
        cfg=ctx.cfg,
        apply_profile=ap,
    )
    return {"resume": data, "template": template, "from_import": False, "has_uploaded_resume": False}


class ResumeBuilderBody(BaseModel):
    resume: dict
    template: str = Field(default="classic", max_length=24)
    font: str = Field(default="", max_length=24)  # one of pdf.FONT_SETS; blank = the template's own
    # a resume longer than a page: tighten it onto 1 page (True) or keep every page at normal size (False)
    one_page: bool = True


@app.put("/api/resume/builder")
def save_resume_builder(body: ResumeBuilderBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Save the structured Resume Builder data + template and sync plain text for scoring, jobs, and extension."""
    if len(json.dumps(body.resume)) > 100_000:
        raise HTTPException(413, "Resume is too large.")
    try:
        cleaned = resume_builder.clean_builder_resume(body.resume)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    text = resume_builder.resume_to_text(cleaned)
    if len(text.strip()) < 50:
        raise HTTPException(400, "Add at least your name/contact and a bit of experience, skills, or education before saving.")
    tpl = resume_builder.normalize_template(body.template)
    existing = db.settings(conn, uid)
    name = (existing["resume_name"] or "").strip() or f"{cleaned.get('name') or 'Resume'} (Builder)"
    if name.lower().endswith((".pdf", ".txt", ".md")):
        name = f"{cleaned.get('name') or 'Resume'} (Builder)"
    account.save_resume_builder(conn, uid, json.dumps(cleaned), tpl, text, name[:120])
    personalized = _personalize_after_resume(conn, uid, text)
    return {
        "resume": cleaned,
        "template": tpl,
        "saved_as": name,
        "characters": len(text),
        "preview": text[:600],
        "text": text,
        "personalized": personalized,
    }


@app.post("/api/resume/builder/import")
def import_resume_to_builder(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Parse the user's current plain-text / uploaded resume into structured Resume Builder fields."""
    s = db.settings(conn, uid)
    u = db.user_by_id(conn, uid)
    text = (s["resume_text"] or "").strip()
    if not text:
        raise HTTPException(400, "Upload a resume first before importing.")
    data = resume_builder.parse_resume_text(
        text,
        fallback_name=(u["name"] or "") if u else "",
        fallback_email=(u["email"] or "") if u else "",
    )
    return {"resume": data}


def _render_resume_pdf_bytes(s, u, template: str | None = None) -> tuple[bytes, str]:
    tpl = resume_builder.normalize_template(template or (s["resume_template"] if "resume_template" in s.keys() else "classic"))
    raw_json = s["resume_json"] if "resume_json" in s.keys() else None
    text = (s["resume_text"] or "").strip()
    data = None
    if raw_json:
        try:
            data = resume_builder.clean_builder_resume(json.loads(raw_json))
        except ValueError:
            data = None
    if data is None and text:
        data = resume_builder.parse_resume_text(
            text,
            fallback_name=(u["name"] or "") if u else "",
            fallback_email=(u["email"] or "") if u else "",
        )
    if data is not None and (data.get("name") or data.get("experience") or data.get("skills") or data.get("education")):
        pdf_bytes = pdf.resume_pdf(data, tpl)
        filename = apply.file_name({}, data.get("name") or (u["name"] if u else "") or "Resume", None)
    elif text:
        full_name = (u["name"] or "") if u else ""
        pdf_bytes = pdf.text_pdf(full_name, text)
        filename = apply.file_name({}, full_name or "Resume", None)
    else:
        raise HTTPException(400, "Build or upload your resume first.")
    return pdf_bytes, filename


@app.get("/api/resume/pdf")
def download_resume_pdf(template: str | None = None, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Download the user's built (or uploaded) resume as a clean, ATS-readable PDF."""
    s = db.settings(conn, uid)
    u = db.user_by_id(conn, uid)
    pdf_bytes, filename = _render_resume_pdf_bytes(s, u, template)
    return Response(
        pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/resume/view")
def view_resume(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Open the user's uploaded resume file (or generated PDF fallback) inline in a new browser tab."""
    s = db.settings(conn, uid, include_file=True)
    u = db.user_by_id(conn, uid)
    keys = s.keys()
    raw_b64 = s["resume_file_b64"] if "resume_file_b64" in keys else None
    file_mime = (s["resume_file_mime"] if "resume_file_mime" in keys else None) or "application/pdf"
    if raw_b64:
        try:
            raw_bytes = base64.b64decode(raw_b64.encode("ascii"))
        except Exception:
            raw_bytes = None
        if raw_bytes and apply.original_kind(file_mime) == "docx":
            # a browser can't show a Word file: show it as LibreOffice prints it (else the drawn PDF below)
            from .docx_fill import to_pdf

            try:
                raw_bytes, file_mime = to_pdf(raw_bytes), "application/pdf"
                s_name = re.sub(r"\.docx$", ".pdf", s["resume_name"] or "resume.pdf", flags=re.I)
                safe_name = re.sub(r'[^A-Za-z0-9._ -]+', '_', s_name).strip() or "resume.pdf"
                return Response(raw_bytes, media_type=file_mime, headers={
                    "Content-Disposition": f'inline; filename="{safe_name}"', "Cache-Control": "private, no-store"})
            except Exception:  # noqa: BLE001 - no LibreOffice here, or a file it can't print
                raw_bytes = None
        if raw_bytes:
            safe_name = re.sub(r'[^A-Za-z0-9._ -]+', '_', (s["resume_name"] or "resume")).strip() or "resume"
            return Response(
                raw_bytes,
                media_type=file_mime,
                headers={"Content-Disposition": f'inline; filename="{safe_name}"', "Cache-Control": "private, no-store"},
            )
    pdf_bytes, filename = _render_resume_pdf_bytes(s, u)
    return Response(
        pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"', "Cache-Control": "private, no-store"},
    )


def _run_builder_ai(conn, uid: int, kind: str, fn):
    """Shared coin-charged AI helper for Resume Builder (bullet rewrite, summary writer, AI import)."""
    ctx = account.context(conn, uid)
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    charge = _charge(conn, ctx, kind)
    ok = False
    try:
        result = fn(ai, ctx)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, _counted(kind, ok), ai.billing, ai.provider, ai.writing_model, ai.llm.cost)
        if not ok:
            coins.refund(conn, charge)
    _settle_ai(conn, ctx, kind, charge, ai)
    return result, admin_cost_fields(conn, uid, ai.llm).get("cost_summary")


class BulletAiBody(BaseModel):
    bullet: str = Field(min_length=4, max_length=600)
    role: str = Field(default="", max_length=200)
    context: str = Field(default="", max_length=200)


@app.post("/api/resume/builder/ai-bullet")
def builder_ai_bullet(body: BulletAiBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Rewrite one Resume Builder bullet point truthfully with AI (coins rate 'resume_bullet')."""
    res, cost_summary = _run_builder_ai(
        conn, uid, "resume_bullet",
        lambda ai, _ctx: resume_builder.ai_rewrite_bullet(
            ai.llm, ai.writing_model, body.bullet, role=body.role, context=body.context
        ),
    )
    return {**res, "cost_summary": cost_summary}


class ResumeDraftBody(BaseModel):
    resume: dict


@app.post("/api/resume/builder/ai-summary")
def builder_ai_summary(body: ResumeDraftBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Generate a crisp professional summary from the user's current builder draft (coins rate 'resume_summary')."""
    if len(json.dumps(body.resume)) > 100_000:
        raise HTTPException(413, "Resume is too large.")
    try:
        cleaned = resume_builder.clean_builder_resume(body.resume)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    if len(resume_builder.resume_to_text(cleaned).strip()) < 40:
        raise HTTPException(400, "Add some experience, skills, or projects first so AI has facts to summarize.")
    summary, cost_summary = _run_builder_ai(
        conn, uid, "resume_summary",
        lambda ai, ctx: resume_builder.ai_write_summary(ai.llm, ai.writing_model, cleaned, ctx.cfg),
    )
    return {"summary": summary, "cost_summary": cost_summary}


@app.post("/api/resume/builder/ai-import")
def builder_ai_import(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Use AI to cleanly parse a messy uploaded resume into Resume Builder fields (coins rate 'resume_import')."""
    s = db.settings(conn, uid)
    text = (s["resume_text"] or "").strip()
    if not text:
        raise HTTPException(400, "Upload a resume first before importing.")
    parsed, cost_summary = _run_builder_ai(
        conn, uid, "resume_import",
        lambda ai, _ctx: resume_builder.ai_parse_resume(ai.llm, ai.writing_model, text),
    )
    return {"resume": parsed, "cost_summary": cost_summary}


class ApplyFixBody(BaseModel):
    kind: Literal["summary", "bullet"]
    before: str = Field(default="", max_length=1500)
    after: str = Field(min_length=2, max_length=1500)


@app.post("/api/resume/builder/apply-fix")
def builder_apply_fix(body: ApplyFixBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Apply an AI review suggestion directly into structured Builder JSON (and sync plain text), or plain text."""
    s = db.settings(conn, uid)
    raw_json = s["resume_json"] if "resume_json" in s.keys() else None
    if raw_json:
        try:
            current_json = json.loads(raw_json)
            updated, matched = resume_builder.apply_fix_to_resume(
                current_json, kind=body.kind, before=body.before, after=body.after
            )
            if matched:
                text = resume_builder.resume_to_text(updated)
                tpl = resume_builder.normalize_template(s["resume_template"] if "resume_template" in s.keys() else "classic")
                name = (s["resume_name"] or "").strip() or f"{updated.get('name') or 'Resume'} (Builder)"
                account.save_resume_builder(conn, uid, json.dumps(updated), tpl, text, name[:120])
                return {"applied": True, "used_builder": True}
        except ValueError:
            pass
    current_text = (s["resume_text"] or "").strip()
    if not current_text:
        return {"applied": False, "used_builder": False}
    if body.before and body.before in current_text:
        next_text = current_text.replace(body.before, body.after, 1)
    elif body.kind == "summary":
        next_text = f"Summary\n{body.after}\n\n{current_text}"
    else:
        return {"applied": False, "used_builder": False}
    name = (s["resume_name"] or "").strip() or "master-resume.txt"
    account.save_resume(conn, uid, name, next_text)
    return {"applied": True, "used_builder": False}


@app.post("/api/resume/builder/fill-from-profile")
def builder_fill_from_profile(body: ResumeDraftBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Fill empty contact, headline, current role, and education fields from Settings -> Apply profile."""
    if len(json.dumps(body.resume)) > 100_000:
        raise HTTPException(413, "Resume is too large.")
    u = db.user_by_id(conn, uid)
    ap = apply.get(conn, uid)
    try:
        merged = resume_builder.merge_apply_profile(
            body.resume,
            ap,
            fallback_name=(u["name"] or "") if u else "",
            fallback_email=(u["email"] or "") if u else "",
        )
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return {"resume": merged}


@app.post("/api/resume/pdf")
def render_resume_pdf(body: ResumeBuilderBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Render an ATS-readable PDF directly from the current builder draft without forcing a save first."""
    u = db.user_by_id(conn, uid)
    try:
        cleaned = resume_builder.clean_builder_resume(body.resume)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    if isinstance(cleaned.get("summary"), str) and isinstance(cleaned.get("experience"), list):
        cleaned["summary"] = _fix_years(cleaned["summary"], [e for e in cleaned["experience"] if isinstance(e, dict)])
    kept = ""
    if body.template.strip().lower() == "original":  # "Mera design": the user's own uploaded file's look
        pdf_bytes, pages, fitted, report = _own_design_pdf(conn, uid, cleaned, body.one_page)
        kept = "; ".join(report.get("kept") or [])
    else:
        tpl = resume_builder.normalize_template(body.template)
        pdf_bytes, pages, fitted = pdf.resume_pdf_info(cleaned, tpl, body.font, body.one_page)
    filename = apply.file_name({}, cleaned.get("name") or (u["name"] if u else "") or "Resume", None)
    # X-Resume-Pages / X-Resume-Fit: the extension says "still 2 pages, cut a few lines" when 1 page was asked for
    # and it didn't fit at a readable size.
    return Response(
        pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"', "X-Resume-Pages": str(pages),
                 "X-Resume-Fit": "1" if fitted else "0",
                 # own design: parts of the file we left as the user wrote them (plain ASCII words)
                 "X-Resume-Kept": kept.encode("ascii", "ignore").decode()[:300],
                 "Access-Control-Expose-Headers": "Content-Disposition, X-Resume-Pages, X-Resume-Fit, X-Resume-Kept"},
    )


def _own_design_pdf(conn, uid: int, r: dict, one_page: bool):
    from .docx_fill import DocxError, OfficeMissing

    src = apply.original_file(conn, uid)
    if not src:
        raise HTTPException(400, "Upload your resume as a Word (.docx) or PDF file on the Resume page to use your own design.")
    try:
        return apply.original_resume_pdf(r, src, one_page)
    except OfficeMissing as e:  # 503 = not set up here, passed to the user as is (see CLAUDE.md)
        raise HTTPException(503, "Your Word design can't be turned into a PDF here yet. Download it as Word, "
                                 "or pick Classic, Modern or Compact.") from e
    except DocxError as e:
        raise HTTPException(400, str(e)) from e


@app.post("/api/resume/docx")
def render_resume_docx(body: ResumeBuilderBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The user's own uploaded Word resume with this resume's words written in (same fonts, spacing, layout)."""
    from .docx_fill import DOCX_MIME, DocxError, fill

    u = db.user_by_id(conn, uid)
    try:
        cleaned = resume_builder.clean_builder_resume(body.resume)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    src = apply.original_file(conn, uid)
    if not src or src[1] != "docx":
        raise HTTPException(400, "Word download needs your resume uploaded as a Word (.docx) file.")
    try:
        data, report = fill(src[0], cleaned)
    except DocxError as e:
        raise HTTPException(400, str(e)) from e
    filename = apply.file_name({}, cleaned.get("name") or (u["name"] if u else "") or "Resume", None)
    filename = re.sub(r"\.pdf$", "", filename, flags=re.I) + ".docx"
    kept = "; ".join(report.get("kept") or [])
    return Response(data, media_type=DOCX_MIME, headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
        "X-Resume-Kept": kept.encode("ascii", "ignore").decode()[:300],
        "Access-Control-Expose-Headers": "Content-Disposition, X-Resume-Kept"})


@app.post("/api/resume")
def upload_resume(file: UploadFile = File(...), uid: int = Depends(soft_user), conn=Depends(get_conn)):
    # Sync on purpose: PDF reading and resume personalization block, so they run in the threadpool, not on the
    # event loop. Read at most one byte past the limit instead of the whole upload.
    RESUME_UPLOAD_LIMITER.check(f"u{uid}")  # before reading the file
    RESUME_UPLOAD_LIMITER.fail(f"u{uid}")
    data = file.file.read(5 * 1024 * 1024 + 1)
    try:
        text = extract_text(file.filename or "", data)
    except ResumeError as e:
        raise HTTPException(400, str(e)) from e
    name = file.filename or "resume"
    from .docx_fill import DOCX_MIME

    low = name.lower()
    mime = "application/pdf" if low.endswith(".pdf") else DOCX_MIME if low.endswith(".docx") else "text/plain; charset=utf-8"
    return _save_and_personalize_resume(conn, uid, name, text, file_bytes=data, file_mime=mime)


class ResumeTextBody(BaseModel):
    text: str = Field(min_length=50, max_length=60000)
    name: str = Field(default="", max_length=120)


@app.put("/api/resume")
def save_resume_text(body: ResumeTextBody, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Save pasted or edited master resume text directly."""
    RESUME_SAVE_LIMITER.check(f"u{uid}")
    RESUME_SAVE_LIMITER.fail(f"u{uid}")
    clean = body.text.strip()
    if len(clean) < 50:
        raise HTTPException(400, "Resume text must be at least 50 characters.")
    existing = db.settings(conn, uid)
    name = body.name.strip() or existing["resume_name"] or "master-resume.txt"
    return _save_and_personalize_resume(conn, uid, name, clean)
