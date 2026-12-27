"""Auto apply's setup, job order and sessions. Everything here is free (no AI, no sparks), so it is open before the
phone check, like the other setup and browse routes (deps.soft_user)."""
from __future__ import annotations

import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from .. import account, coins, db, platform_settings
from ..deps import get_conn, soft_user

from . import levels, rank, roles, store, words

NO_SETUP = "Choose your roles and skills first."
SHORT_TEXT = 600  # a job text under this is only the start of the post: the extension reads the page too
router = APIRouter(prefix="/api/ar")


def allowed(conn, role: str) -> bool:
    """Admins can try it before it is switched on for everyone."""
    return role == "admin" or bool(platform_settings.settings(conn).get("apply_ready_enabled"))


def conn_ready(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    # 404, not 403: the website and the extension read a 403 as "verify your number first"
    if not allowed(conn, db.user_by_id(conn, uid)["role"]):
        raise HTTPException(404, "Auto apply isn't open yet.")
    return conn


# ------------------------------------------------------------------ setup
class RoleIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    aliases: list[str] = Field(default_factory=list, max_length=12)


class SkillIn(BaseModel):
    skill: str = Field(min_length=1, max_length=40)
    level: Literal["strong", "ok", "weak"]


class SetupIn(BaseModel):
    mode: Literal["auto", "manual"] = "auto"
    cover_letter: bool = True
    daily_target: int = Field(default=15, ge=1, le=50)
    max_age_days: Literal[1, 3, 7, 14] = 7
    years: float | None = Field(default=None, ge=0, le=45)
    cities: list[str] = Field(default_factory=list, max_length=10)
    remote_ok: bool = True
    roles: list[RoleIn] = Field(min_length=1, max_length=12)
    skills: list[SkillIn] = Field(min_length=1, max_length=80)

    @field_validator("cities")
    @classmethod
    def _cities(cls, v: list[str]) -> list[str]:
        return list(dict.fromkeys(c.strip()[:60] for c in v if c.strip()))


def _clean(body: SetupIn) -> dict:
    """One row per role and skill, whatever the spelling ("nodejs" and "Node.js" are one skill)."""
    s = body.model_dump()
    seen: dict[str, dict] = {}
    for r in s["roles"]:
        name = " ".join(r["name"].split())
        names = [" ".join(a.split())[:60] for a in r["aliases"] if a.strip()]
        seen.setdefault(name.lower(), {"name": name, "aliases": list(dict.fromkeys(names)) or roles.aliases_for(name)})
    s["roles"] = list(seen.values())
    known: dict[str, dict] = {}
    for k in s["skills"]:
        name = words.canonical(k["skill"]) or " ".join(k["skill"].split())
        known.setdefault(name.lower(), {"skill": name, "level": k["level"]})
    s["skills"] = list(known.values())
    return s


def _suggest(conn, uid: int) -> dict:
    row = db.settings(conn, uid)
    cfg = json.loads(row["config_json"])
    text = row["resume_text"] or ""
    found = levels.suggest(text, row["resume_json"]) if text or row["resume_json"] else {}
    search = cfg.get("search") or {}
    # the job titles they already search for come first, then what the resume shows they can do
    names: dict[str, str] = {}
    for n in [*(search.get("keywords") or [])[:6], *roles.suggest(levels.with_implied(found))]:
        n = " ".join(str(n).split())[:60]
        if len(n) >= 2:
            names.setdefault(n.lower(), n)
    return {
        "skills": [{"skill": k, "level": v} for k, v in found.items()][:80],
        "roles": [{"name": n, "aliases": roles.aliases_for(n)} for n in list(names.values())[:8]],
        "years": levels.years_of(cfg, text), "cities": [str(c) for c in search.get("locations") or []][:10],
        "remote_ok": bool(search.get("remote_ok", True)), "has_resume": bool(text.strip()),
    }


@router.get("/setup")
def get_setup(uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    return {"setup": store.setup(conn, uid), "suggested": _suggest(conn, uid), "catalog": roles.catalog()}


@router.put("/setup")
def put_setup(body: SetupIn, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    store.save_setup(conn, uid, _clean(body))
    return {"setup": store.setup(conn, uid)}


# ------------------------------------------------------------------ order
class JobIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    company: str = Field(default="", max_length=200)
    location: str = Field(default="", max_length=200)
    url: str = Field(default="", max_length=2000)
    apply_url: str = Field(default="", max_length=2000)
    description: str = Field(default="", max_length=20000)
    posted: str = Field(default="", max_length=60)
    closed: bool = False
    found_for: list[str] = Field(default_factory=list, max_length=12)


class RankIn(BaseModel):
    jobs: list[JobIn] = Field(max_length=100)


def _me(conn, uid: int) -> dict:
    s = store.setup(conn, uid)
    if not s:
        raise HTTPException(409, NO_SETUP)
    row = db.settings(conn, uid)
    return {"levels": {k["skill"]: k["level"] for k in s["skills"]}, "roles": s["roles"], "years": s["years"], "cities": s["cities"],
            "remote_ok": s["remote_ok"], "shown": words.in_text(f"{row['resume_text'] or ''}\n{row['resume_json'] or ''}"),
            "max_age_days": s["max_age_days"]}


def _out(result: dict) -> dict:
    """Without the job texts: the caller has them, and they are the bulk of the answer."""
    drop = {"description", "scam"}
    return {**result, "jobs": [{k: v for k, v in j.items() if k not in drop} for j in result["jobs"]],
            "removed": [{k: v for k, v in j.items() if k not in drop} for j in result["removed"]]}


@router.post("/check")
def check(body: RankIn, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    """Order these jobs for this user. Saves nothing."""
    me = _me(conn, uid)
    return _out(rank.rank([j.model_dump() for j in body.jobs], me, store.applied_jobs(conn, uid), max_age=me["max_age_days"]))


@router.get("/jobs")
def my_jobs(uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    """The user's new and saved jobs, best first."""
    me = _me(conn, uid)
    # no date limit: these can be older than a day's search, and a closed one is taken out anyway
    out = rank.rank(store.saved_jobs(conn, uid), me, store.applied_jobs(conn, uid))
    # The same order as the user's list on the website, where they press Start: good AI scores, jobs without one in
    # the order above, then the ones AI found weak.
    good = int(((account.context(conn, uid).cfg.get("ai") or {}).get("show_min_score")) or 60)
    out["jobs"].sort(key=lambda j: (1, 0) if j["ai_score"] is None else (0 if j["ai_score"] >= good else 2, -j["ai_score"]))
    for j in out["jobs"]:
        j["short"] = len(j["description"]) < SHORT_TEXT
        j["low"] = j["ai_score"] is not None and j["ai_score"] < good  # Auto apply never takes these by itself
    return {**_out(out), "good": good}


# ------------------------------------------------------------------ sessions
class StartIn(BaseModel):
    max_sparks: int | None = Field(default=None, ge=0, le=1000)  # None = enough for the user's jobs per day


class SessionPatch(BaseModel):
    status: Literal["running", "paused", "done"] | None = None
    role: str | None = Field(default=None, max_length=60)
    max_sparks: int | None = Field(default=None, ge=0, le=1000)


def job_cost(conn, cover_letter: bool) -> int:
    kinds = ["score", "resume", *(["cover_letter"] if cover_letter else [])]
    return sum(coins.rate(conn, k) for k in kinds)


@router.get("/session")
def current(uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = store.setup(conn, uid)
    ctx = account.context(conn, uid)
    per_job = job_cost(conn, s["cover_letter"] if s else True)
    per_day = s["daily_target"] if s else SetupIn.model_fields["daily_target"].default
    return {"session": store.open_session(conn, uid), "setup": s, "per_job": per_job,
            "max_sparks": min(1000, per_job * per_day),
            "balance": coins.balance(conn, uid), "free": ctx.is_admin and not ctx.act_as_user,
            "rates": {k: coins.rate(conn, k) for k in ("form_answer", "people", "email_find", "email", "linkedin_note")}}


@router.post("/sessions")
def start(body: StartIn, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = store.setup(conn, uid)
    if not s:  # first time: start with what the resume and the search settings say; it can be changed any time
        g = _suggest(conn, uid)
        if not g["roles"] or not g["skills"]:
            raise HTTPException(409, NO_SETUP)
        first = SetupIn(**{k: g[k] for k in ("roles", "skills", "years", "cities", "remote_ok")})
        store.save_setup(conn, uid, _clean(first))
        s = store.setup(conn, uid)
    limit = body.max_sparks if body.max_sparks is not None else min(1000, job_cost(conn, s["cover_letter"]) * s["daily_target"])
    return {"session": store.start_session(conn, uid, s["roles"][0]["name"], limit), "setup": s}


@router.get("/sessions/{sid}")
def one(sid: int, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = store.session(conn, uid, sid)
    if not s:
        raise HTTPException(404, "That session isn't there any more.")
    return {"session": s, "setup": store.setup(conn, uid)}


@router.patch("/sessions/{sid}")
def patch(sid: int, body: SessionPatch, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    if body.role is not None and body.role not in {r["name"] for r in (store.setup(conn, uid) or {"roles": []})["roles"]}:
        raise HTTPException(400, "That role isn't in your setup.")
    s = store.set_session(conn, uid, sid, body.status, body.role, body.max_sparks)
    if not s:
        raise HTTPException(404, "That session isn't there any more.")
    return {"session": s}
