"""Talent page routes: the owner's settings (Get found) and the public page + contact relay (/talent/<slug>)."""
from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from . import account, mailer, talent
from .deps import current_user, get_conn

log = logging.getLogger(__name__)
router = APIRouter()

CONTACT_PER_PAGE_DAY = 10  # messages relayed to one candidate a day: enough for real interest, useless for spam


class ProjectIn(BaseModel):
    title: str = Field(default="", max_length=120)
    text: str = Field(default="", max_length=800)
    link: str = Field(default="", max_length=300)


class TalentIn(BaseModel):
    slug: str = Field(min_length=3, max_length=40)
    published: bool = False
    listed: bool = False
    about: str = Field(default="", max_length=1200)
    skills: list[str] = Field(default_factory=list, max_length=40)
    projects: list[ProjectIn] = Field(default_factory=list, max_length=6)
    github: str = Field(default="", max_length=60)


def _ctx(conn, uid: int):
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume first: the talent page shows only what your resume backs up.")
    return ctx


@router.get("/api/talent")
def talent_settings(uid: int = Depends(current_user), conn=Depends(get_conn)):
    ctx = _ctx(conn, uid)
    return talent.owner_view(conn, uid, ctx.cfg, ctx.resume)


@router.put("/api/talent")
def talent_save(body: TalentIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    ctx = _ctx(conn, uid)
    try:
        talent.save(conn, uid, ctx.cfg, ctx.resume, body.model_dump())
    except talent.TalentError as e:
        raise HTTPException(400, str(e)) from e
    return talent.owner_view(conn, uid, ctx.cfg, ctx.resume)


class GithubIn(BaseModel):
    username: str = Field(min_length=1, max_length=60)


@router.post("/api/talent/github/sync")
def talent_github_sync(body: GithubIn, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Read the public repos of the GitHub account the resume links to (cached 24 h, shared)."""
    ctx = _ctx(conn, uid)
    name = body.username.strip().lstrip("@")
    if not talent.GH_USER_RX.match(name):
        raise HTTPException(400, "That isn't a valid GitHub username.")
    if not talent.owns_github(ctx.resume, name):
        raise HTTPException(400, f"Add your GitHub link (github.com/{name}) to your resume first: only a GitHub "
                                 "account your resume links to can be shown as your proof of work.")
    try:
        repos, at = talent.github_repos(conn, name, refresh=True)
    except talent.TalentError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # network trouble: say so plainly
        log.warning("talent.github_sync user=%s err=%s", uid, e)
        raise HTTPException(502, "Couldn't reach GitHub. Try again in a few minutes.") from e
    return {"repos": repos, "synced_at": at}


# ------------------------------------------------------------------ public
@router.get("/api/public/talent/{slug}")
def talent_public(slug: str, count: bool = Query(False), conn=Depends(get_conn)):
    """A published page, or 404 (never published, unpublished, or unknown: all look the same)."""
    out = talent.public(conn, slug, count=count)
    if out is None:
        raise HTTPException(404, "Not found")
    return out


class TalentContact(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=3, max_length=200)
    company: str = Field(default="", max_length=120)
    message: str = Field(min_length=10, max_length=3000)
    website: str = Field(default="", max_length=200)  # honeypot


@router.post("/api/public/talent/{slug}/contact")
def talent_contact(slug: str, body: TalentContact, request: Request, conn=Depends(get_conn)):
    """A recruiter's message, emailed to the candidate with Reply-To set to the recruiter. The candidate's address
    is never shown; they reveal it only by replying."""
    from .api import CONTACT_LIMITER, _client  # same per-visitor limit as the Contact page

    owner = talent.owner_of(conn, slug)
    if not owner:
        raise HTTPException(404, "Not found")
    name = " ".join(body.name.split())
    addr = body.email.strip().lower()
    if not re.fullmatch(r"[^@\s<>\",;]+@[^@\s<>\",;]+\.[a-z]{2,}", addr):
        raise HTTPException(400, "Enter a valid email address, so they can reply.")
    text = body.message.strip()
    if len(text) < 10:
        raise HTTPException(400, "Write a little more (at least 10 characters).")
    if body.website.strip():
        return {"ok": True}
    if not mailer.general_configured():
        raise HTTPException(503, "Messages can't be sent right now. Please try again later.")
    key = f"talent|{_client(request)}"
    CONTACT_LIMITER.check(key)
    uid, to, cand = owner
    since = (datetime.now() - timedelta(days=1)).isoformat(timespec="seconds")
    sent = conn.execute("SELECT COUNT(*) FROM email_queue WHERE kind = ? AND created_at >= ?",
                        (f"talent:{uid}", since)).fetchone()[0]
    if sent >= CONTACT_PER_PAGE_DAY:
        raise HTTPException(429, "This candidate has received a lot of messages today. Please try again tomorrow.")
    CONTACT_LIMITER.fail(key)
    company = " ".join(body.company.split())
    who = f"{name}{f' ({company})' if company else ''} <{addr}>"
    template = {
        "headline": "A recruiter wrote to you from your talent page",
        "blocks": [
            {"type": "kv", "rows": [("From", who), ("Page", f"/talent/{slug}")]},
            {"type": "quote", "text": text},
            {"type": "muted", "text": "Your email address wasn't shown to them. Reply to this email to answer: "
                                      "that shares your address with them. ApplyAlter doesn't check who they are."},
        ],
    }
    mailer.send_general_email(
        to, f"Message from {name}{f' at {company}' if company else ''} via your talent page"[:150],
        f"From: {who}\n\n{text}\n\nYour email address wasn't shown to them. Reply to this email to answer (that "
        "shares your address). ApplyAlter doesn't check who they are.",
        kind=f"talent:{uid}", reply_to=addr, template=template)
    return {"ok": True, "to": cand.split()[0] if cand else ""}
