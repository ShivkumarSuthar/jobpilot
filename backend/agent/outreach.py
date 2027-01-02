"""Who the user asked to connect on LinkedIn, how far each one is, and when to look again (user, 2026-12-29).

The extension writes a row when a request or message went out, and the new status after the user checks LinkedIn. We keep
who, for which job and how far it is, never a recruiter's words: only what kind of question it was ("notice").

- Reminders for one status: the next working day, then 4 and 10 days later (never on a weekend). After that no more
  reminders, but the person stays on the list: a request accepted after ten days still gets its answer.
- After our message one short nudge, NUDGE_DAYS later, and no more.
- `linkedin_tools` (Admin -> Settings) switches all of it off at once, for everybody, without a new extension.
"""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import db, platform_settings
from .deps import current_user, get_conn, soft_user

router = APIRouter()

OPEN_PATH = "/tracker?followup=1"  # the extension opens its box there, on the follow-up list (background.js)
REMIND_DAYS = (1, 4, 10)
NUDGE_DAYS = 5
OLD_DAYS = 30        # a request nobody accepted for this long: no reminders, shown as "No answer"
KEEP_ROWS = 400
# sent -> accepted -> messaged -> replied -> answered; closed = the user is done with this person
WAITING = ("sent", "messaged", "answered")
NEEDS = ("accepted", "replied")
_ORDER = {"sent": 0, "accepted": 1, "messaged": 2, "replied": 3, "answered": 3, "closed": 4}
ASKED = ("", "resume", "notice", "ctc", "location", "experience", "phone", "email", "portal", "call", "filled")


def enabled(conn) -> bool:
    return bool(platform_settings.settings(conn).get("linkedin_tools"))


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _day(iso: str | None) -> date | None:
    try:
        return datetime.fromisoformat(iso).date() if iso else None
    except ValueError:
        return None


def workday(d: date) -> date:
    """Recruiters don't answer on a weekend: Saturday and Sunday become Monday."""
    return d + timedelta(days=7 - d.weekday()) if d.weekday() >= 5 else d


def points(row) -> list[date]:
    base = _day(row["status_at"])
    if not base or row["status"] == "closed":
        return []
    return [workday(base + timedelta(days=n)) for n in REMIND_DAYS]


def due(row, today: date) -> bool:
    """A reminder day has come since the last look at this person."""
    seen = max(d for d in (_day(row["status_at"]), _day(row["checked_at"]), date.min) if d)
    return any(seen < p <= today for p in points(row))


def _skills(matching: str | None) -> list[str]:
    try:
        return [s for s in json.loads(matching or "[]") if isinstance(s, str)][:6]
    except ValueError:
        return []


def _rows(conn, uid: int) -> list:
    return conn.execute(
        """SELECT o.*, j.title, j.company, j.status AS job_status, j.applied_at, j.live_state,
                  j.matching, j.tailored_resume IS NOT NULL AS has_resume FROM outreach o
           JOIN jobs j ON j.id = o.job_id WHERE o.user_id = ? ORDER BY o.sent_at DESC, o.id LIMIT ?""",
        (uid, KEEP_ROWS)).fetchall()


def overview(conn, uid: int, now: datetime | None = None) -> dict:
    """The follow-up list: jobs, newest first, the ones with something to do on top. Somebody asked for two jobs is
    listed once, under the newer one, so they never get two messages."""
    today = (now or datetime.now()).date()
    jobs: dict[int, dict] = {}
    seen: set[str] = set()
    coming: list[date] = []
    for r in _rows(conn, uid):
        if r["url"] in seen:
            continue
        seen.add(r["url"])
        since = max(0, (today - (_day(r["status_at"]) or today)).days)
        is_due, needs = due(r, today), r["status"] in NEEDS
        coming += [p for p in points(r) if p > today]
        job = jobs.setdefault(r["job_id"], {
            "id": r["job_id"], "title": r["title"] or "", "company": r["company"] or "", "applied": bool(r["applied_at"]),
            "status": r["job_status"], "closed": r["job_status"] == "rejected" or r["live_state"] == "closed", 
            "resume": bool(r["has_resume"]), "skills": _skills(r["matching"]), "people": []})
        job["people"].append({
            "url": r["url"], "name": r["name"], "headline": r["headline"], "tag": r["tag"], "status": r["status"],
            "asked": r["asked"], "with_note": bool(r["with_note"]), "days": since,
            "waited": max(0, (today - (_day(r["sent_at"]) or today)).days), "due": is_due, "needs": needs,
            "messaged": bool(r["messaged"]), "nudge": r["status"] == "messaged" and since >= NUDGE_DAYS and not r["nudges"],
            "old": r["status"] == "sent" and since >= OLD_DAYS})
    todo = [p for j in jobs.values() for p in j["people"] if p["due"] or p["needs"]]
    order = sorted(jobs.values(), key=lambda j: not any(p["due"] or p["needs"] for p in j["people"]))
    return {"on": True, "due": len(todo), "next": min(coming).isoformat() if coming else None, "jobs": order}


def remind(conn, uid: int, now: datetime | None = None) -> list[dict]:
    """The jobs with people whose reminder day is today or passed unseen, for the daily email and the bell."""
    if not enabled(conn):
        return []
    out = []
    for j in overview(conn, uid, now)["jobs"]:
        people = [p for p in j["people"] if p["due"]]
        if people:
            out.append({**j, "people": people})
    return out


# ------------------------------------------------------------------ routes
class Person(BaseModel):
    url: str = Field(min_length=8, max_length=300, pattern=r"^https?://([a-z0-9-]+\.)*linkedin\.com/in/")
    name: str = Field(min_length=1, max_length=120)
    headline: str = Field(default="", max_length=200)
    tag: str = Field(default="", max_length=30)
    message: bool = False    # a message to someone already connected, not a request
    with_note: bool = False


class SentBody(BaseModel):
    job_id: int
    people: list[Person] = Field(min_length=1, max_length=20)


class StatusItem(BaseModel):
    url: str = Field(max_length=300)
    status: Literal["sent", "accepted", "messaged", "replied", "answered", "closed"]
    asked: str = Field(default="", max_length=20)
    nudge: bool = False
    wrong: bool = False      # "accepted" was somebody else with that name: back to waiting


class StatusBody(BaseModel):
    items: list[StatusItem] = Field(default_factory=list, max_length=100)
    checked: list[str] = Field(default_factory=list, max_length=KEEP_ROWS)


class RemoveBody(BaseModel):
    url: str = Field(max_length=300)


def _need_on(conn) -> None:
    if not enabled(conn):
        raise HTTPException(503, "LinkedIn follow-ups are switched off for now.")


@router.get("/api/outreach")
def get_outreach(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    if not enabled(conn):
        return {"on": False, "due": 0, "next": None, "jobs": []}
    return overview(conn, uid)


@router.post("/api/outreach")
def post_outreach(body: SentBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """A request or message went out."""
    _need_on(conn)
    if not db.get(conn, uid, body.job_id):
        raise HTTPException(404, "Job not found")
    now = _now()
    for p in body.people:
        # sent twice (a second try, or the page read again): the first date counts, and a later status is never lost
        conn.execute(
            """INSERT INTO outreach (user_id, job_id, url, name, headline, tag, status, with_note, messaged,
               sent_at, status_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id, job_id, url) DO NOTHING""",
            (uid, body.job_id, p.url, p.name.strip(), p.headline.strip(), p.tag, "messaged" if p.message else "sent",
             1 if p.with_note else 0, 1 if p.message else 0, now, now))
    conn.commit()
    return overview(conn, uid)


@router.post("/api/outreach/status")
def post_status(body: StatusBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """What the check on LinkedIn, or the user, found. It counts for the person, so for every job they were asked for."""
    _need_on(conn)
    now = _now()
    for url in set(body.checked):
        conn.execute("UPDATE outreach SET checked_at = ? WHERE user_id = ? AND url = ?", (now, uid, url))
    for it in body.items:
        asked = it.asked if it.asked in ASKED else ""
        for r in conn.execute("SELECT id, status, nudges FROM outreach WHERE user_id = ? AND url = ?", (uid, it.url)).fetchall():
            # "accepted" seen again after our message is no news
            if it.wrong and r["status"] == "accepted":
                conn.execute("UPDATE outreach SET status = 'sent', status_at = sent_at, checked_at = ? WHERE id = ?", (now, r["id"]))
                continue
            if it.status in ("sent", "accepted") and _ORDER[r["status"]] >= _ORDER[it.status]:
                continue
            if it.status == r["status"] and not it.nudge:
                conn.execute("UPDATE outreach SET asked = ? WHERE id = ?", (asked, r["id"]))
                continue
            conn.execute("UPDATE outreach SET status = ?, asked = ?, nudges = ?, messaged = GREATEST(messaged, ?), "
                         "status_at = ?, checked_at = ? WHERE id = ?",
                         (it.status, asked, r["nudges"] + (1 if it.nudge else 0),
                          1 if it.status in ("messaged", "answered") else 0, now, now, r["id"]))
    conn.commit()
    return overview(conn, uid)


@router.post("/api/outreach/remove")
def post_remove(body: RemoveBody, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    """Forget this person: works also while the feature is switched off."""
    conn.execute("DELETE FROM outreach WHERE user_id = ? AND url = ?", (uid, body.url))
    conn.commit()
    return overview(conn, uid)
