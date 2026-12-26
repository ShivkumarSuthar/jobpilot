"""Working on jobs: opening, preparing, proof of what was sent, follow-ups, report. The AI itself runs in the app's
normal job APIs, called by the extension; nothing here takes sparks. Sending a mail needs a verified account."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import mail_send
from ..deps import current_user, soft_user

from . import followups, items, proofs, rank, report, store
from .routes import NO_SETUP, JobIn, _me, conn_ready

router = APIRouter(prefix="/api/ar")


def _setup(conn, uid: int) -> dict:
    s = store.setup(conn, uid)
    if not s:
        raise HTTPException(409, NO_SETUP)
    return s


def _item(conn, uid: int, item_id: int) -> dict:
    it = items.get(conn, uid, item_id)
    if not it:
        raise HTTPException(404, "That job isn't there any more.")
    return it


def _refused(e: items.Refused) -> HTTPException:
    return HTTPException(409, str(e), headers={"X-Ar-Code": e.code} if e.code else None)


def _view(conn, uid: int, it: dict, s: dict) -> dict:
    out = items.view(conn, uid, it, s["cover_letter"], with_price=True)
    if out["state"] == "applied":
        out["proof"] = proofs.of(conn, uid, it["id"])
        out["followup"] = followups.one(conn, uid, job_id=it["job_id"]) if it["job_id"] else None
    if it["job_id"]:
        sent = mail_send.last_sent(conn, uid, it["job_id"])
        out["mailed"] = {"to": sent["to"], "at": sent["sent_at"]} if sent else False
    return out


# ------------------------------------------------------------------ jobs
class OpenIn(JobIn):
    role: str = Field(default="", max_length=60)


@router.post("/items")
def open_item(body: OpenIn, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    """The user opened this job: judge it with its full text. Fake, closed and already applied ones aren't kept."""
    s, me = _setup(conn, uid), _me(conn, uid)
    job = body.model_dump()
    known = items._twin(conn, uid, job)
    if len(job["description"]) < items.MIN_TEXT:  # a page we couldn't read, but the job is in the user's list already
        job["description"] = items.saved_text(conn, uid, job) or job["description"]
    out = rank.rank([job], me, None if known else store.applied_jobs(conn, uid), max_age=None)
    if out["removed"]:
        r = out["removed"][0]
        return {"item": None, "removed": {"reason": r["reason"], "kind": r["kind"], "title": r["title"], "company": r["company"]}}
    v = out["jobs"][0]
    session = store.open_session(conn, uid)
    names = [r["name"] for r in s["roles"]]
    role = body.role if body.role in names else (v["roles"] or [session["role"] if session else names[0]])[0]
    it = items.open_job(conn, uid, session["id"] if session else None, job, v, role)
    return {"item": _view(conn, uid, it, s), "removed": None}


@router.get("/items/{item_id}")
def one(item_id: int, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    return {"item": _view(conn, uid, _item(conn, uid, item_id), _setup(conn, uid))}


class WorkIn(BaseModel):
    description: str = Field(default="", max_length=20000)
    auto: bool = True
    ok_gap: bool = False


@router.post("/items/{item_id}/work")
def work(item_id: int, body: WorkIn, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = _setup(conn, uid)
    try:
        it = items.to_work(conn, uid, _item(conn, uid, item_id), body.description, body.auto, body.ok_gap)
    except items.Refused as e:
        raise _refused(e) from e
    return {"item": _view(conn, uid, it, s)}


class ItemPatch(BaseModel):
    status: Literal["open", "skipped"] | None = None
    auto: bool | None = None
    apply_url: str | None = Field(default=None, max_length=2000, pattern=r"^https?://")


@router.patch("/items/{item_id}")
def change(item_id: int, body: ItemPatch, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    it, s = _item(conn, uid, item_id), _setup(conn, uid)
    status = "work" if body.status == "open" and it["job_id"] else body.status
    try:
        return {"item": _view(conn, uid, items.change(conn, uid, it, status=status, auto=body.auto, apply_url=body.apply_url), s)}
    except items.Refused as e:
        raise _refused(e) from e


@router.get("/items/{item_id}/company-page")
def company_page(item_id: int, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    return {"url": items.company_page(conn, _item(conn, uid, item_id))}


# ------------------------------------------------------------------ preparing
@router.get("/queue")
def queue(uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s, session = _setup(conn, uid), store.open_session(conn, uid)
    return {"session": session, "items": items.queue(conn, uid, session, s["cover_letter"]), "spent": items.spent(conn, uid, session)}


@router.post("/items/{item_id}/claim")
def claim(item_id: int, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = _setup(conn, uid)
    _item(conn, uid, item_id)
    try:
        return items.claim(conn, uid, item_id, store.open_session(conn, uid), s["cover_letter"])
    except items.Refused as e:
        raise _refused(e) from e


class ReleaseIn(BaseModel):
    error: str = Field(default="", max_length=1000)


@router.post("/items/{item_id}/release")
def release(item_id: int, body: ReleaseIn, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = _setup(conn, uid)
    _item(conn, uid, item_id)
    items.release(conn, uid, item_id, body.error)
    return {"item": _view(conn, uid, items.get(conn, uid, item_id), s)}


class RoleCount(BaseModel):
    role: str = Field(max_length=60)
    seen: int = Field(ge=0, le=5000)
    good: int = Field(ge=0, le=5000)
    waiting: int = Field(ge=0, le=5000)


@router.put("/role-count")
def role_count(body: RoleCount, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    if body.role not in {r["name"] for r in _setup(conn, uid)["roles"]}:
        raise HTTPException(400, "That role isn't in your setup.")
    items.count_role(conn, uid, body.role, body.seen, body.good, body.waiting)
    return {"ok": True}


# ------------------------------------------------------------------ sent
class Answer(BaseModel):
    question: str = Field(min_length=1, max_length=300)
    answer: str = Field(default="", max_length=5000)
    source: Literal["profile", "saved", "ai", "you"]


class ProofIn(BaseModel):
    application_id: int | None = None
    answers: list[Answer] = Field(default_factory=list, max_length=150)
    confirmed_by: Literal["page", "user"]
    page_url: str = Field(default="", max_length=2000)


@router.put("/items/{item_id}/proof")
def proof(item_id: int, body: ProofIn, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = _setup(conn, uid)
    try:
        proofs.save(conn, uid, _item(conn, uid, item_id), body.application_id, [a.model_dump() for a in body.answers], body.confirmed_by, body.page_url)
    except items.Refused as e:
        raise _refused(e) from e
    return {"item": _view(conn, uid, items.get(conn, uid, item_id), s)}


@router.delete("/items/{item_id}/proof")
def undo(item_id: int, uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = _setup(conn, uid)
    proofs.undo(conn, uid, _item(conn, uid, item_id))
    return {"item": _view(conn, uid, items.get(conn, uid, item_id), s)}


# ------------------------------------------------------------------ follow-ups
class FollowupIn(BaseModel):
    mode: Literal["auto", "ask", "no"]
    to_name: str = Field(default="", max_length=100)


@router.put("/items/{item_id}/followup")
def choose_followup(item_id: int, body: FollowupIn, uid: int = Depends(current_user), conn=Depends(conn_ready)) -> dict:
    it = _item(conn, uid, item_id)
    if body.mode != "no" and not (it["job_id"] and mail_send.thread_of(conn, uid, it["job_id"])):
        raise HTTPException(409, "A follow-up answers your first mail. Send that from here first.")
    return {"followup": followups.choose(conn, uid, it["job_id"], body.mode, body.to_name) if it["job_id"] else None}


@router.get("/followups")
def list_followups(uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    return {"followups": followups.listing(conn, uid)}


class FollowupPatch(BaseModel):
    action: Literal["auto", "ask", "stop", "answered", "send"]
    body: str = Field(default="", max_length=10000)


@router.post("/followups/{fid}")
def act(fid: int, body: FollowupPatch, uid: int = Depends(current_user), conn=Depends(conn_ready)) -> dict:
    f = followups.one(conn, uid, fid=fid)
    if not f:
        raise HTTPException(404, "That follow-up isn't there any more.")
    if body.action == "send":
        if f["due_at"] is None:
            raise HTTPException(409, "No follow-up is due for this job any more.")
        problem = followups.send(conn, uid, fid, ("waiting", "warned", "asked", "failed"), body.body.strip() or None)
        if problem:
            raise HTTPException(409, problem)
    elif body.action == "answered":
        followups.answered(conn, uid, fid)
    else:
        followups.choose(conn, uid, f["job_id"], "no" if body.action == "stop" else body.action)
    return {"followups": followups.listing(conn, uid)}


# ------------------------------------------------------------------ report
@router.get("/report")
def get_report(uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    s = _setup(conn, uid)
    return {"today": report.today(conn, uid, s), "learned": report.learned(conn, uid, s)}


@router.post("/report/order")
def accept_order(uid: int = Depends(soft_user), conn=Depends(conn_ready)) -> dict:
    order = report.learned(conn, uid, _setup(conn, uid))["order"]
    if order:
        report.reorder(conn, uid, order)
    return {"setup": store.setup(conn, uid)}
