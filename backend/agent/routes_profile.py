"""Portal profile optimizer (Get found / extension): a free audit and an AI rewrite of headline + summary."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import account, alerts, apply, coins, db, freshness, profile_audit, profile_setup, social
from .deps import admin_cost_fields, current_user, get_conn, soft_user
from .llm import LLMError
from .providers import make_ai
from .routes_apply import _suggested

router = APIRouter()


class ProfileIn(BaseModel):
    """Fields the extension read from the user's own profile tab (the user can correct them first).
    None = the field wasn't found on the page; its check is left out instead of failed."""
    portal: Literal["linkedin", "naukri", "instahyre", "foundit"]
    headline: str = Field(default="", max_length=600)
    summary: str = Field(default="", max_length=6000)
    skills: list[str] | None = Field(default=None, max_length=150)
    experience_text: str = Field(default="", max_length=12000)
    notice_period: str | None = Field(default=None, max_length=80)
    location: str | None = Field(default=None, max_length=120)

    def fields(self) -> dict:
        d = self.model_dump()
        if d["skills"] is not None:
            d["skills"] = [s.strip()[:60] for s in d["skills"] if s and s.strip()]
        return d


class PlanIn(ProfileIn):
    portal: Literal["linkedin", "naukri"]
    headline: str | None = Field(default=None, max_length=600)   # None = not seen yet, "" = empty
    summary: str | None = Field(default=None, max_length=6000)


class RefreshedIn(BaseModel):
    portal: Literal["naukri", "linkedin", "instahyre", "foundit"]
    via: Literal["web", "extension"] = "web"


@router.get("/api/profile/freshness")
def portal_freshness(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """When each portal profile was last updated (as the user told us), and which are stale."""
    return {"portals": freshness.status(conn, uid)}


@router.post("/api/profile/refreshed")
def portal_refreshed(body: RefreshedIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    freshness.mark(conn, uid, body.portal, body.via)
    return {"portals": freshness.status(conn, uid)}


@router.delete("/api/profile/refreshed/{portal}")
def portal_untrack(portal: Literal["naukri", "linkedin", "instahyre", "foundit"], uid: int = Depends(current_user),
                   conn=Depends(get_conn)):
    """The user doesn't use this portal: stop tracking (and reminding)."""
    freshness.forget(conn, uid, portal)
    return {"portals": freshness.status(conn, uid)}


class ProofIn(BaseModel):
    achievement: str = Field(min_length=10, max_length=400)
    note: str = Field(default="", max_length=200)
    platform: Literal["linkedin_post", "whatsapp"] = "linkedin_post"


@router.get("/api/social/proof")
def proof_options(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Resume bullets with a measurable result, to pick one for a proof post."""
    ctx = account.context(conn, uid)
    return {"achievements": social.proof_options(ctx.resume or "")}


@router.post("/api/social/proof")
def proof_post_ai(body: ProofIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Technical proof post + hiring-manager DM about one real achievement (coins: same as a post)."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume first: the post is built from it.")
    bad = profile_audit.unsupported(body.achievement, ctx.resume, set())
    if bad:
        raise HTTPException(400, f"Pick an achievement from your resume: {', '.join(bad[:4])} isn't in it.")
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    if not ctx.coin_free and account.gate(conn, db.user_by_id(conn, uid)) is None:
        coins.ensure_signup(conn, uid)
    try:
        charge = coins.spend(conn, uid, "social_post", is_admin=ctx.coin_free)
    except coins.NotEnoughCoins as e:
        raise HTTPException(402, str(e)) from e
    ok = False
    try:
        out = social.ai_proof_post(ai.llm, ai.writing_model, ctx.cfg, ctx.resume, body.achievement, body.note, body.platform)
        ok = bool(out["post"])
        if not ok:
            raise HTTPException(502, "The AI wrote things your resume doesn't support, so nothing was kept. Try again.")
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, "social_post" if ok else "social_post_failed", ai.billing, ai.provider,
                        ai.writing_model, ai.llm.cost)
        if not ok:
            coins.refund(conn, charge)
    return {**out, **admin_cost_fields(conn, uid, ai.llm)}


@router.post("/api/profile/audit")
def profile_audit_free(body: ProfileIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Recruiter-search visibility score for one portal profile. No AI, no coins."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume in ApplyAlter first: suggestions are built only from it.")
    return profile_audit.audit(conn, _cfg(conn, uid, ctx), ctx.resume, body.fields())


def _cfg(conn, uid: int, ctx) -> dict:
    return profile_audit.with_resume_skills(ctx.cfg, _suggested(conn, uid)[1])


def _first_rewrite(conn, uid: int) -> bool:
    """The first headline and About written by AI are free (user, 2026-12-30: asked for right after sign-up)."""
    return conn.execute("SELECT 1 FROM usage WHERE user_id = ? AND kind = 'profile_rewrite' LIMIT 1", (uid,)).fetchone() is None


@router.post("/api/profile/plan")
def profile_plan(body: PlanIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """What "Update your profile" in the extension changes on LinkedIn / Naukri, with the words. No AI, no coins."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume in ApplyAlter first: suggestions are built only from it.")
    out = profile_audit.plan(conn, _cfg(conn, uid, ctx), ctx.resume, body.fields(), apply.get(conn, uid)["notice_period_days"])
    out["about"]["free"] = ctx.coin_free or _first_rewrite(conn, uid)
    return out


class SetupAnswers(BaseModel):
    """What only the person can say (profile_setup.py). "Open to work" is never switched on without this answer."""
    accounts: list[Literal["linkedin", "naukri", "indeed"]] = Field(max_length=3)
    open_to_work: Literal["no", "recruiters", "everyone"] = "no"
    hide_from: Literal["yes", "no", "left"] = "no"
    salary: bool = False
    indeed_visible: bool = False
    notice_days: int | None = Field(default=None, ge=0, le=365)


class SetupSeen(BaseModel):
    """What the extension read on the person's own profile. None = that part wasn't seen."""
    site: Literal["linkedin", "naukri", "indeed"]
    headline: str | None = Field(default=None, max_length=600)
    about: str | None = Field(default=None, max_length=6000)
    location: str | None = Field(default=None, max_length=200)
    open_to_work: Literal["recruiters", "everyone"] | None = None
    experience: str | None = Field(default=None, max_length=20000)
    education: str | None = Field(default=None, max_length=8000)
    skills: list[str] | None = Field(default=None, max_length=200)
    notice_period: str | None = Field(default=None, max_length=80)
    career: str | None = Field(default=None, max_length=4000)


class SetupStep(BaseModel):
    id: str = Field(max_length=40)
    title: str = Field(max_length=120)
    status: Literal["saved", "right", "skip", "unseen"]


class SetupSite(BaseModel):
    site: Literal["linkedin", "naukri", "indeed"]
    steps: list[SetupStep] = Field(max_length=40)


def _alerts_left(conn, uid: int) -> dict:
    """What nobody said yes or no to yet: each site's job alerts, and Gmail. Nothing while alert emails aren't taken in here."""
    if not alerts.inbound_domain(conn):
        return {"gmail_left": False, "alerts_left": []}
    now = alerts.setup_status(conn, uid)
    return {"gmail_left": now["gmail"]["state"] in ("", "later"), "alerts_left": [s for s, x in now["sites"].items() if x["state"] in ("", "later")]}


def _setup(conn, uid: int) -> dict:
    """The questions with what is known already, and how far each site is."""
    profile = apply.get(conn, uid)
    jobs = apply.work_history(_suggested(conn, uid)[1])["experience"]
    return {"answers": profile_setup.answers(conn, uid), "sites": profile_setup.status(conn, uid),
            **_alerts_left(conn, uid),
            "company": next((e["company"] for e in jobs if e["current"]), "") or profile["current_company"] or "",
            "notice_days": profile["notice_period_days"], "expected_ctc_lpa": profile["expected_ctc_lpa"]}


@router.get("/api/setup")
def setup_state(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    return _setup(conn, uid)


@router.put("/api/setup")
def setup_answers(body: SetupAnswers, uid: int = Depends(current_user), conn=Depends(get_conn)):
    profile_setup.save_answers(conn, uid, body.model_dump(exclude={"notice_days"}))
    if body.notice_days is not None:
        apply.save(conn, uid, {**apply.get(conn, uid), "notice_period_days": body.notice_days})
    return _setup(conn, uid)


@router.post("/api/setup/plan")
def setup_plan(body: SetupSeen, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """What one site's profile still lacks, with the words for it. No AI, no Sparks."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume in ApplyAlter first: suggestions are built only from it.")
    profile, structured = apply.get(conn, uid), _suggested(conn, uid)[1]
    seen = body.model_dump()
    plan = None
    if body.site != "indeed":
        plan = profile_audit.plan(conn, profile_audit.with_resume_skills(ctx.cfg, structured), ctx.resume,
                                  {"portal": body.site, "headline": body.headline, "summary": body.about,
                                   "skills": [s.strip()[:60] for s in body.skills or []], "notice_period": body.notice_period}, profile["notice_period_days"])
        plan["about"]["free"] = ctx.coin_free or _first_rewrite(conn, uid)
    user = db.user_by_id(conn, uid)
    return {**profile_setup.parts(body.site, seen, plan, apply.work_history(structured), profile, profile_setup.answers(conn, uid) or {}, ctx.cfg),
            "name": " ".join(x for x in (profile["first_name"], profile["last_name"]) if x) or user["name"] or "",
            "want": plan and {"role": plan["headline"]["text"].split(" | ")[0], "skills": plan["skills"]["want"]}}


@router.post("/api/setup/site")
def setup_site(body: SetupSite, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """How a site ended (titles only, no texts): the final account on the website and the line on the dashboard."""
    profile_setup.note_site(conn, uid, body.site, [s.model_dump() for s in body.steps])
    return {"sites": profile_setup.status(conn, uid)}


@router.post("/api/profile/rewrite")
def profile_rewrite_ai(body: ProfileIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """AI headline + summary for the portal, from resume facts only (unsupported lines are dropped). Coins."""
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume in ApplyAlter first: suggestions are built only from it.")
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    if not ctx.coin_free and account.gate(conn, db.user_by_id(conn, uid)) is None:
        coins.ensure_signup(conn, uid)
    try:
        charge = None if _first_rewrite(conn, uid) else coins.spend(conn, uid, "profile_rewrite", is_admin=ctx.coin_free)
    except coins.NotEnoughCoins as e:
        raise HTTPException(402, str(e)) from e
    ok = False
    try:
        out = profile_audit.rewrite(ai.llm, ai.writing_model, conn, _cfg(conn, uid, ctx), ctx.resume, body.fields())
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        db.record_usage(conn, uid, "profile_rewrite" if ok else "profile_rewrite_failed", ai.billing, ai.provider,
                        ai.writing_model, ai.llm.cost)
        if not ok:
            coins.refund(conn, charge)
    return {**out, **admin_cost_fields(conn, uid, ai.llm)}
