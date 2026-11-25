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
from datetime import datetime
from typing import Literal

from dotenv import load_dotenv
from fastapi import Cookie, Depends, FastAPI, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field

from . import account, db, pipeline, security
from .account import AccountError
from .config import ConfigError
from .llm import LLMError, verify_api_key
from .providers import gemini_models, key_for, make_ai, provider_of
from .paths import BASE_DIR
from .resume import ResumeError, extract_text
from .writer import write_application

load_dotenv(BASE_DIR / ".env")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("api")

app = FastAPI(title="JobPilot - Job Hunting AI Agent", version="0.2.0")

COOKIE = "session"
# Set COOKIE_SECURE=true when serving over HTTPS (any real deployment).
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() == "true"

Status = Literal["new", "shortlisted", "skipped", "applied", "interview", "rejected", "offer"]


# ================================================================== auth plumbing
def get_conn():
    conn = db.connect()
    try:
        yield conn
    finally:
        conn.close()


def current_user(session: str | None = Cookie(default=None), conn=Depends(get_conn)) -> int:
    uid = security.read_token(session) if session else None
    if uid is None or not db.user_by_id(conn, uid):
        raise HTTPException(401, "Please log in.")
    return uid


def _set_session(resp: Response, user_id: int) -> None:
    resp.set_cookie(
        COOKIE, security.create_token(user_id), max_age=security.SESSION_DAYS * 86400,
        httponly=True, samesite="lax", secure=COOKIE_SECURE, path="/",
    )


class LoginLimiter:
    """Blocks brute-force guessing: max 5 failed logins per email+IP per 15 minutes."""
    WINDOW, MAX_FAILS = 15 * 60, 5

    def __init__(self) -> None:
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
                raise HTTPException(429, "Too many failed attempts. Try again in 15 minutes.")

    def fail(self, key: str) -> None:
        with self.lock:
            self._recent(key).append(time.time())

    def reset(self, key: str) -> None:
        with self.lock:
            self.fails.pop(key, None)


LIMITER = LoginLimiter()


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
    return {"id": u["id"], "email": u["email"], "name": u["name"]}


@app.post("/api/auth/signup")
def signup(body: SignupBody, response: Response, conn=Depends(get_conn)):
    try:
        uid = account.signup(conn, body.email, body.name, body.password)
    except AccountError as e:
        raise HTTPException(400, str(e)) from e
    _set_session(response, uid)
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
    _set_session(response, uid)
    return _me(conn, uid)


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@app.get("/api/auth/me")
def me(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return _me(conn, uid)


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
class RunState:
    def __init__(self) -> None:
        self.running = False
        self.log: list[str] = []
        self.result: dict | None = None
        self.error: str | None = None
        self.started_at: str | None = None
        self.finished_at: str | None = None

    def snapshot(self) -> dict:
        return {"running": self.running, "log": self.log[-50:], "result": self.result,
                "error": self.error, "started_at": self.started_at, "finished_at": self.finished_at}


RUNS: dict[int, RunState] = defaultdict(RunState)
RUNS_LOCK = threading.Lock()


def _run_worker(ctx: account.UserContext, use_ai: bool) -> None:
    state = RUNS[ctx.user_id]

    def progress(msg: str) -> None:
        log.info("[user %s] %s", ctx.user_id, msg)
        with RUNS_LOCK:
            state.log.append(f"{datetime.now():%H:%M:%S}  {msg}")

    try:
        result = pipeline.run(ctx, use_ai=use_ai, progress=progress)
        with RUNS_LOCK:
            state.result = result.to_dict()
    except Exception as e:  # surface any failure in the UI instead of dying silently
        log.exception("Run failed for user %s", ctx.user_id)
        with RUNS_LOCK:
            state.error = str(e)
    finally:
        with RUNS_LOCK:
            state.running = False
            state.finished_at = datetime.now().isoformat(timespec="seconds")


class RunRequest(BaseModel):
    use_ai: bool = True


@app.post("/api/run")
def start_run(body: RunRequest, uid: int = Depends(current_user), conn=Depends(get_conn)):
    ctx = account.context(conn, uid)
    with RUNS_LOCK:
        state = RUNS[uid]
        if state.running:
            raise HTTPException(409, "A run is already in progress.")
        state.__init__()
        state.running = True
        state.started_at = datetime.now().isoformat(timespec="seconds")
        snap = state.snapshot()
    threading.Thread(target=_run_worker, args=(ctx, body.use_ai), daemon=True).start()
    return snap


@app.get("/api/run")
def run_status(uid: int = Depends(current_user)):
    with RUNS_LOCK:
        return RUNS[uid].snapshot()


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
    if not full:
        d.pop("description", None)
        d.pop("kit", None)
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
    try:
        ai = make_ai(ctx)
        llm = ai.llm
        kit = write_application(llm, ai.writing_model, ctx.cfg, ctx.resume, row)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    db.save_kit(conn, uid, job_id, kit)
    if row["status"] == "new":
        db.set_status(conn, uid, job_id, "shortlisted")
    return {"kit": kit, "cost_usd": round(llm.cost.usd, 4), "cost_summary": llm.cost.summary()}


# ================================================================== stats / settings / resume
@app.get("/api/stats")
def stats(uid: int = Depends(current_user), conn=Depends(get_conn)):
    ctx = account.context(conn, uid)
    one = lambda q: conn.execute(q, (uid,)).fetchone()[0]  # noqa: E731
    missing: dict[str, int] = {}
    for (m,) in conn.execute("SELECT missing FROM jobs WHERE user_id = ? AND score >= 50", (uid,)):
        for skill in json.loads(m or "[]"):
            key = skill.strip().lower()
            missing[key] = missing.get(key, 0) + 1
    top_missing = sorted(missing.items(), key=lambda x: -x[1])[:8]
    return {
        "counts": db.counts(conn, uid),
        "scored": one("SELECT COUNT(*) FROM jobs WHERE user_id = ? AND score IS NOT NULL"),
        "avg_score": round(one("SELECT AVG(score) FROM jobs WHERE user_id = ? AND score IS NOT NULL") or 0, 1),
        "total_jobs": one("SELECT COUNT(*) FROM jobs WHERE user_id = ?"),
        "top_missing_skills": [{"skill": s, "count": c} for s, c in top_missing],
        "resume_found": bool(ctx.resume),
        "anthropic_key_set": bool(ctx.anthropic_key),
        "gemini_key_set": bool(ctx.gemini_key),
        "ai_provider": provider_of(ctx.cfg),
        "ai_key_set": bool(key_for(ctx)),
        "adzuna_key_set": bool(ctx.adzuna_app_id and ctx.adzuna_app_key),
    }


@app.get("/api/config")
def get_config(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return account.context(conn, uid).cfg


@app.put("/api/config")
def put_config(cfg: dict, uid: int = Depends(current_user), conn=Depends(get_conn)):
    try:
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


@app.get("/api/health")
def health():
    return {"ok": True}
