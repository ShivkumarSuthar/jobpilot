"""REST API for the Next.js web app (multi-user).

Run:  uvicorn agent.api:app --port 8000   (from the backend/ folder)
Docs: http://localhost:8000/docs
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from typing import Literal

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field

from . import account, admin_api, backup, db, mailer, pipeline, runs, scheduler, security
from .account import AccountError
from .config import ConfigError
from .deps import COOKIE, current_user, get_conn
from .llm import LLMError, verify_api_key
from .providers import choose, gemini_models, limits, make_ai, no_key_message, provider_of
from .paths import BASE_DIR
from .resume import ResumeError, extract_text
from .writer import (
    clean_email,
    clean_resume,
    tailor_resume,
    write_application,
    write_cover_letter,
    write_hr_email,
)

load_dotenv(BASE_DIR / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("api")

@asynccontextmanager
async def lifespan(_app: FastAPI):
    backup.auto_backup("startup")  # data folder was lost once; never again without a copy
    scheduler.start()  # daily automatic run (no-op when JOBPILOT_SCHEDULER=off)
    yield


app = FastAPI(title="JobPilot - Job Hunting AI Agent", version="0.4.0", lifespan=lifespan)
app.include_router(admin_api.router)
# Set COOKIE_SECURE=true when serving over HTTPS (any real deployment).
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"

Status = Literal["new", "shortlisted", "skipped", "applied", "interview", "rejected", "offer"]


# ================================================================== auth plumbing
def _set_session(resp: Response, conn, user_id: int) -> None:
    epoch = db.user_by_id(conn, user_id)["session_epoch"]
    resp.set_cookie(
        COOKIE, security.create_token(user_id, epoch), max_age=security.SESSION_DAYS * 86400,
        httponly=True, samesite="lax", secure=COOKIE_SECURE, path="/",
    )


class LoginLimiter:
    """Counts attempts per key in a sliding window. Default: 5 failed logins per email+IP per 15 min."""

    def __init__(self, window: int = 15 * 60, max_fails: int = 5,
                 message: str = "Too many failed attempts. Try again in 15 minutes.") -> None:
        self.WINDOW, self.MAX_FAILS, self.message = window, max_fails, message
        self.fails: dict[str, deque] = defaultdict(deque)
        self.lock = threading.Lock()

    def _recent(self, key: str) -> deque:
        q, now = self.fails[key], time.time()
        while q and now - q[0] > self.WINDOW:
            q.popleft()
        return q

    def check(self, key: str) -> None:
        with self.lock:
            if len(self._recent(key)) >= self.MAX_FAILS:
                raise HTTPException(429, self.message)

    def fail(self, key: str) -> None:
        with self.lock:
            self._recent(key).append(time.time())

    def reset(self, key: str) -> None:
        with self.lock:
            self.fails.pop(key, None)


LIMITER = LoginLimiter()
# Each email costs us a send and could be used to spam someone: 3 per address+IP per hour.
EMAIL_LIMITER = LoginLimiter(window=3600, max_fails=3, message="Too many emails requested. Try again in an hour.")
# Stops scripted mass sign-ups: 5 attempts per IP per hour.
SIGNUP_LIMITER = LoginLimiter(window=3600, max_fails=5, message="Too many sign-up attempts. Try again in an hour.")


# ================================================================== auth routes
class SignupBody(BaseModel):
    name: str = Field(max_length=100)
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


class LoginBody(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)


def _me(conn, uid: int) -> dict:
    u = db.user_by_id(conn, uid)
    return {"id": u["id"], "email": u["email"], "name": u["name"], "role": u["role"],
            "email_verified": bool(u["email_verified"])}


@app.post("/api/auth/signup")
def signup(body: SignupBody, request: Request, response: Response, conn=Depends(get_conn)):
    ip = request.client.host if request.client else ""
    SIGNUP_LIMITER.check(ip)
    SIGNUP_LIMITER.fail(ip)
    try:
        uid = account.signup(conn, body.email, body.name, body.password)
    except AccountError as e:
        raise HTTPException(400, str(e)) from e
    _set_session(response, conn, uid)
    return _me(conn, uid)


@app.post("/api/auth/login")
def login(body: LoginBody, request: Request, response: Response, conn=Depends(get_conn)):
    key = f"{body.email.strip().lower()}|{request.client.host if request.client else ''}"
    LIMITER.check(key)
    try:
        uid = account.login(conn, body.email, body.password)
    except AccountError as e:
        LIMITER.fail(key)
        raise HTTPException(401, str(e)) from e
    LIMITER.reset(key)
    db.touch_user(conn, uid)
    _set_session(response, conn, uid)
    return _me(conn, uid)


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@app.get("/api/auth/me")
def me(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return _me(conn, uid)


class ForgotBody(BaseModel):
    email: str = Field(max_length=254)


class ResetBody(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(max_length=200)


class TokenBody(BaseModel):
    token: str = Field(max_length=200)


def _client(request: Request) -> str:
    return request.client.host if request.client else ""


@app.post("/api/auth/forgot")
def forgot_password(body: ForgotBody, request: Request, conn=Depends(get_conn)):
    """Always the same answer, so nobody can find out which emails have accounts."""
    if not mailer.is_configured():  # the same for every address, so it reveals nothing about accounts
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
    _set_session(response, conn, uid)  # new epoch: other devices are now logged out
    return _me(conn, uid)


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
    if not mailer.is_configured():
        raise HTTPException(503, "Email isn't set up on this server, so no confirmation link can be sent. "
                                 "Confirmation is not required until it is.")
    key = f"verify|{uid}|{_client(request)}"
    EMAIL_LIMITER.check(key)
    EMAIL_LIMITER.fail(key)
    account.send_verification(conn, uid)
    return {"ok": True, "message": "Confirmation link sent. Check your inbox (and spam folder)."}


# ================================================================== API keys
class KeysBody(BaseModel):
    anthropic_key: str | None = Field(default=None, max_length=300)
    gemini_key: str | None = Field(default=None, max_length=300)
    adzuna_app_id: str | None = Field(default=None, max_length=100)
    adzuna_app_key: str | None = Field(default=None, max_length=100)


@app.get("/api/keys")
def get_keys(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return account.key_status(account.context(conn, uid))


@app.put("/api/keys")
def put_keys(body: KeysBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Only fields that are sent are changed. Empty string removes a key."""
    if body.anthropic_key is not None:
        k = body.anthropic_key.strip()
        if k:
            try:
                verify_api_key(k)
            except LLMError as e:
                raise HTTPException(400, str(e)) from e
        account.set_key(conn, uid, "anthropic_key", k or None)
    if body.gemini_key is not None:
        k = body.gemini_key.strip()
        if k:
            try:
                gemini_models(k, refresh=True)  # free call that also validates the key
            except LLMError as e:
                raise HTTPException(400, str(e)) from e
        account.set_key(conn, uid, "gemini_key", k or None)
    if body.adzuna_app_id is not None or body.adzuna_app_key is not None:
        app_id = (body.adzuna_app_id or "").strip()
        app_key = (body.adzuna_app_key or "").strip()
        if bool(app_id) != bool(app_key):
            raise HTTPException(400, "Enter both the Adzuna App ID and App Key.")
        account.set_key(conn, uid, "adzuna_app_id", app_id or None)
        account.set_key(conn, uid, "adzuna_app_key", app_key or None)
    return account.key_status(account.context(conn, uid))


# ================================================================== runs (one at a time per user)
RUNS = runs.RUNS  # kept here for tests and tools that inspect run state


class RunRequest(BaseModel):
    use_ai: bool = True


def _check_limit(conn, ctx, kind: str) -> None:
    hit, cap = runs.limit_reached(conn, ctx, kind)
    if hit:
        what = "AI runs" if kind == "run" else "AI application kits"
        raise HTTPException(
            429, f"Daily limit reached: {cap} {what} per day. It resets at midnight, "
                 "or add your own AI key in Settings for unlimited use.")


@app.post("/api/run")
def start_run(body: RunRequest, uid: int = Depends(current_user), conn=Depends(get_conn)):
    ctx = account.context(conn, uid)
    if body.use_ai:
        _check_limit(conn, ctx, "run")
    snap = runs.begin(uid)
    if snap is None:
        raise HTTPException(409, "A run is already in progress.")
    runs.start_background(ctx, body.use_ai)
    return snap


@app.get("/api/run")
def run_status(uid: int = Depends(current_user)):
    with runs.RUNS_LOCK:
        return runs.RUNS[uid].snapshot()


# ================================================================== jobs
def _job_dict(row, full: bool = False) -> dict:
    d = dict(row)
    d.pop("user_id", None)
    for k in ("skill_matches", "matching", "missing"):
        try:
            d[k] = json.loads(d[k]) if d.get(k) else []
        except json.JSONDecodeError:
            d[k] = []
    d["has_kit"] = bool(d.get("kit"))
    for k in ("tailored_resume", "cover_letter", "hr_email"):
        d[f"has_{k}"] = bool(d.get(k))
    for k in ("tailored_resume", "hr_email"):  # stored as JSON
        if full and d.get(k):
            try:
                d[k] = json.loads(d[k])
            except json.JSONDecodeError:
                d[k] = None
    if not full:
        for k in ("description", "kit", "tailored_resume", "cover_letter", "hr_email"):
            d.pop(k, None)
    return d


@app.get("/api/jobs")
def list_jobs(status: Status | None = None, min_score: int | None = None,
              uid: int = Depends(current_user), conn=Depends(get_conn)):
    return [_job_dict(r) for r in db.search(conn, uid, status, min_score)]


@app.get("/api/jobs/{job_id}")
def get_job(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    return _job_dict(row, full=True)


class StatusUpdate(BaseModel):
    status: Status
    note: str = Field(default="", max_length=500)


@app.patch("/api/jobs/{job_id}")
def update_status(job_id: int, body: StatusUpdate, uid: int = Depends(current_user), conn=Depends(get_conn)):
    if not db.get(conn, uid, job_id):
        raise HTTPException(404, "Job not found")
    db.set_status(conn, uid, job_id, body.status, body.note)
    return _job_dict(db.get(conn, uid, job_id))


@app.post("/api/jobs/{job_id}/kit")
def generate_kit(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Tailored resume points + cover letter + HR message (one AI call, user's own key)."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    _check_limit(conn, ctx, "kit")
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    llm = ai.llm
    try:
        kit = write_application(llm, ai.writing_model, ctx.cfg, ctx.resume, row)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    finally:  # count the attempt (and its cost) even if the model call failed
        db.record_usage(conn, uid, "kit", ai.billing, ai.provider, ai.writing_model, llm.cost)
    db.save_kit(conn, uid, job_id, kit)
    if row["status"] == "new":
        db.set_status(conn, uid, job_id, "shortlisted")
    return {"kit": kit, "cost_usd": round(llm.cost.usd, 4), "cost_summary": llm.cost.summary()}


def _create_doc(conn, uid: int, job_id: int, kind: str, write):
    """Run one on-demand AI document for a job: checks, limit, usage record. `write(ai, ctx, row)`."""
    ctx = account.context(conn, uid)
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not ctx.resume:
        raise HTTPException(400, pipeline.NO_RESUME_MSG)
    _check_limit(conn, ctx, "kit")
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    try:
        doc = write(ai, ctx, row)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, kind, ai.billing, ai.provider, ai.writing_model, ai.llm.cost)
    if row["status"] == "new":
        db.set_status(conn, uid, job_id, "shortlisted")
    return doc, {"cost_usd": round(ai.llm.cost.usd, 4), "cost_summary": ai.llm.cost.summary()}


def _own_job(conn, uid: int, job_id: int) -> None:
    if not db.get(conn, uid, job_id):
        raise HTTPException(404, "Job not found")


@app.post("/api/jobs/{job_id}/resume")
def create_job_resume(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """A complete resume tailored to this job (one AI call)."""
    doc, cost = _create_doc(conn, uid, job_id, "resume", lambda ai, ctx, row: clean_resume(
        tailor_resume(ai.llm, ai.writing_model, ctx.cfg, ctx.resume, row)))
    db.save_job_doc(conn, uid, job_id, "tailored_resume", doc)
    return {"tailored_resume": doc, **cost}


@app.put("/api/jobs/{job_id}/resume")
def save_job_resume(job_id: int, body: dict, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Save the user's edits to a tailored resume."""
    _own_job(conn, uid, job_id)
    if len(json.dumps(body)) > 100_000:
        raise HTTPException(413, "Resume is too large.")
    try:
        resume = clean_resume(body)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    db.save_job_doc(conn, uid, job_id, "tailored_resume", resume)
    return {"tailored_resume": resume}


class CoverLetterBody(BaseModel):
    text: str = Field(max_length=20000)


@app.post("/api/jobs/{job_id}/cover-letter")
def create_cover_letter(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    text, cost = _create_doc(conn, uid, job_id, "cover_letter", lambda ai, ctx, row: write_cover_letter(
        ai.llm, ai.writing_model, ctx.cfg, ctx.resume, row))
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
        ai.llm, ai.writing_model, ctx.cfg, ctx.resume, row))
    db.save_job_doc(conn, uid, job_id, "hr_email", email)
    return {"hr_email": email, **cost}


@app.put("/api/jobs/{job_id}/email")
def save_hr_email(job_id: int, body: EmailBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    _own_job(conn, uid, job_id)
    email = clean_email(body.model_dump())
    db.save_job_doc(conn, uid, job_id, "hr_email", email)
    return {"hr_email": email}


# ================================================================== stats / settings / resume
@app.get("/api/stats")
def stats(uid: int = Depends(current_user), conn=Depends(get_conn)):
    ctx = account.context(conn, uid)
    choice = choose(ctx)
    one = lambda q: conn.execute(q, (uid,)).fetchone()[0]  # noqa: E731
    missing: dict[str, int] = {}
    shown: dict[str, str] = {}  # keep the spelling the jobs use ("GraphQL", not "Graphql")
    for (m,) in conn.execute("SELECT missing FROM jobs WHERE user_id = ? AND score >= 50", (uid,)):
        for skill in json.loads(m or "[]"):
            key = skill.strip().lower()
            if not key:
                continue
            missing[key] = missing.get(key, 0) + 1
            shown.setdefault(key, skill.strip())
    top_missing = [(shown[k], c) for k, c in sorted(missing.items(), key=lambda x: -x[1])[:8]]
    return {
        "counts": db.counts(conn, uid),
        "scored": one("SELECT COUNT(*) FROM jobs WHERE user_id = ? AND score IS NOT NULL"),
        "avg_score": round(one("SELECT AVG(score) FROM jobs WHERE user_id = ? AND score IS NOT NULL") or 0, 1),
        "total_jobs": one("SELECT COUNT(*) FROM jobs WHERE user_id = ?"),
        "top_missing_skills": [{"skill": s, "count": c} for s, c in top_missing],
        "resume_found": bool(ctx.resume),
        "anthropic_key_set": bool(ctx.anthropic_key),
        "gemini_key_set": bool(ctx.gemini_key),
        "ai_provider": choice.provider if choice else provider_of(ctx.cfg),
        "ai_key_set": choice is not None,
        "ai_billing": choice.billing if choice else "none",
        "adzuna_key_set": bool(pipeline.source_keys(ctx).adzuna_app_id),
        "limits": limits(conn, ctx),
        "is_admin": ctx.is_admin,
        # New users start from example search settings; ask them to review until they save their own.
        "search_reviewed": bool(ctx.cfg.get("meta", {}).get("search_reviewed")),
        "email_verified": ctx.email_verified,
        "verification_required": ctx.verification_required,
        "ai_blocked_reason": None if choice else no_key_message(ctx),
    }


@app.get("/api/config")
def get_config(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return account.context(conn, uid).cfg


@app.put("/api/config")
def put_config(cfg: dict, uid: int = Depends(current_user), conn=Depends(get_conn)):
    try:
        if isinstance(cfg, dict):
            cfg["meta"] = {**(cfg.get("meta") if isinstance(cfg.get("meta"), dict) else {}), "search_reviewed": True}
        return account.save_config(conn, uid, cfg)
    except ConfigError as e:
        raise HTTPException(400, str(e)) from e


@app.get("/api/resume")
def get_resume(uid: int = Depends(current_user), conn=Depends(get_conn)):
    s = db.settings(conn, uid)
    text = s["resume_text"] or ""
    return {"name": s["resume_name"], "characters": len(text), "preview": text[:600]}


@app.post("/api/resume")
async def upload_resume(file: UploadFile = File(...), uid: int = Depends(current_user), conn=Depends(get_conn)):
    data = await file.read()
    try:
        text = extract_text(file.filename or "", data)
    except ResumeError as e:
        raise HTTPException(400, str(e)) from e
    account.save_resume(conn, uid, file.filename or "resume", text)
    return {"saved_as": file.filename, "characters": len(text), "preview": text[:600]}


@app.get("/api/models/gemini")
def list_gemini_models(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Models this user's Gemini key can use, plus the ones the app would pick automatically."""
    from .gemini import pick_model

    ctx = account.context(conn, uid)
    if not ctx.gemini_key:
        return {"models": [], "auto_scoring": None, "auto_writing": None}
    try:
        models = gemini_models(ctx.gemini_key)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    return {"models": models, "auto_scoring": pick_model(models, "scoring"),
            "auto_writing": pick_model(models, "writing")}


@app.get("/api/sources/companies")
def builtin_companies(_: int = Depends(current_user)):
    """The built-in company career boards (the real list, so the UI never guesses a number)."""
    from .sources import BUILTIN_COMPANIES

    names = sorted({c for board in BUILTIN_COMPANIES.values() for c in board})
    return {"count": len(names), "companies": names}


@app.get("/api/health")
def health():
    return {"ok": True}
