"""Jobs the user opened, and getting them ready one step at a time.

What is done is never stored here: it is read from the job's own row (is there a score, a tailored resume, a
cover letter?). So closing the browser in the middle can't lose work or pay twice: the next step is worked out again
from what exists. The extension asks for a step (claim), the normal job APIs do the AI work and take the sparks, and
the step is given back (release)."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta

from .. import coins, db, versions
from ..sources import Job

from . import rank, store

STEPS = ("score", "resume", "cover_letter")
PREP_KINDS = ("score", "resume", "resume_update", "cover_letter")
BUSY_MINUTES = 6     # longer than the slowest AI call (the site's proxy gives up after 5)
MIN_TEXT = 80        # tailoring refuses to tailor for less
KEEP = ("group", "fit", "changes", "why", "notes", "have", "weak", "missing", "hidden", "ghost")


class Refused(Exception):
    """A plain sentence for the user, with a code the panel acts on."""

    def __init__(self, message: str, code: str = "") -> None:
        super().__init__(message)
        self.code = code


def _row(r) -> dict | None:
    return dict(zip(r.keys(), r)) if r else None


def _key(job: dict) -> str:
    return rank.job_link(job.get("url")) or "text:" + hashlib.sha1(
        f"{job['title']}|{job.get('company')}|{job.get('location')}".lower().encode()).hexdigest()[:16]


# ------------------------------------------------------------------ opening a job
def get(conn, uid: int, item_id: int) -> dict | None:
    return _row(conn.execute("SELECT * FROM ar_items WHERE id = ? AND user_id = ?", (item_id, uid)).fetchone())


def _twin(conn, uid: int, job: dict) -> dict | None:
    """The same job opened before, also when it came from another site (LinkedIn, then the company's own page)."""
    rows = conn.execute("SELECT id, title, company, location, url FROM ar_items WHERE user_id = ? ORDER BY id DESC LIMIT 1000", (uid,)).fetchall()
    book = rank._Book()
    for r in rows:
        book.add(_row(r), r["id"])
    at = book.find(job)
    return get(conn, uid, at) if at is not None else None


def open_job(conn, uid: int, session_id: int | None, job: dict, verdict: dict, role: str) -> dict:
    kept = json.dumps({k: verdict[k] for k in KEEP})
    age = verdict["age"]
    posted = (datetime.now().date() - timedelta(days=age)).isoformat() if age is not None else ""
    old = _twin(conn, uid, job)
    if old:
        conn.execute("UPDATE ar_items SET verdict = ?, session_id = COALESCE(?, session_id), status = CASE WHEN status = 'skipped' THEN 'open' ELSE status END "
                     "WHERE id = ?", (kept, session_id, old["id"]))
        conn.commit()
        return get(conn, uid, old["id"])
    r = conn.execute(
        """INSERT INTO ar_items (user_id, session_id, link, url, apply_url, title, company, location, posted_on, role, verdict, opened_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (user_id, link) DO UPDATE SET verdict = excluded.verdict RETURNING id""",
        (uid, session_id, _key(job), job.get("url") or "", job.get("apply_url") or "", job["title"], job.get("company") or "",
         job.get("location") or "", posted, role, kept, store._now())).fetchone()
    conn.commit()
    return get(conn, uid, r[0])


# ------------------------------------------------------------------ the user's jobs row
def _saved_job(conn, uid: int, item: dict) -> int | None:
    """The job may already be in the user's list (daily search, or saved with the current extension)."""
    if item["job_id"]:
        return item["job_id"]
    link = item["link"]
    if link.startswith("linkedin:"):
        r = conn.execute("SELECT id FROM jobs WHERE user_id = ? AND url LIKE ? ORDER BY id DESC LIMIT 1",
                         (uid, f"%linkedin.com/jobs/view/%{link[9:]}%")).fetchone()
    else:
        r = conn.execute("SELECT id FROM jobs WHERE user_id = ? AND url <> '' AND url = ? ORDER BY id DESC LIMIT 1", (uid, item["url"])).fetchone()
    return r[0] if r else None


def saved_text(conn, uid: int, job: dict) -> str:
    job_id = _saved_job(conn, uid, {"job_id": None, "link": _key(job), "url": job.get("url") or ""})
    return (db.get(conn, uid, job_id)["description"] or "") if job_id else ""


def to_work(conn, uid: int, item: dict, description: str, auto: bool, ok_gap: bool) -> dict:
    """From here the job is kept: one row in jobs, straight through db.insert_job. Not through
    POST /api/jobs/manual, which also offers every job to the admin to show to other users."""
    verdict = json.loads(item["verdict"])
    if item["status"] == "applied":
        raise Refused("You already applied to this job.")
    if verdict["group"] == "gap" and not ok_gap:
        raise Refused("A main part of this job doesn't fit you. Prepare it only if you still want it.", "gap")
    text = description.strip()
    job_id = _saved_job(conn, uid, item)
    if job_id:
        row = db.get(conn, uid, job_id)
        # only before any AI work: changing the text later would make the finished resume look out of date
        if len(text) > len(row["description"] or "") + 120 and row["score"] is None and not row["tailored_resume"]:
            db.update_job_details(conn, uid, job_id, description=text)
        elif len(row["description"] or "") < MIN_TEXT:
            raise Refused("The job text couldn't be read. Open the full job post and try again.", "text")
    else:
        if len(text) < MIN_TEXT:
            raise Refused("The job text couldn't be read. Open the full job post and try again.", "text")
        # the same key POST /api/jobs/manual would give it, so saving it there too finds this row
        sid = hashlib.sha1((item["url"] or item["link"]).encode()).hexdigest()[:16]
        job = Job("manual", sid, item["title"], item["company"], item["location"], item["url"], text, posted=item["posted_on"])
        job_id = db.insert_job(conn, uid, job, verdict["have"])
    if db.get(conn, uid, job_id)["status"] in ("new", "skipped"):
        db.set_status(conn, uid, job_id, "shortlisted", "Getting ready with Auto apply")
    conn.execute("UPDATE ar_items SET job_id = ?, status = 'work', auto = ?, error = '', queued_at = COALESCE(queued_at, ?) WHERE id = ? AND user_id = ?",
                 (job_id, int(auto), store._now(), item["id"], uid))
    conn.commit()
    return get(conn, uid, item["id"])


# ------------------------------------------------------------------ the steps
JOB_COLS = "id, title, company, description, score, tailored_resume, tailor_audit, cover_letter, hr_email, status, applied_at, replied_at, followup_count"


def _job(conn, uid: int, job_id: int | None):
    return conn.execute(f"SELECT {JOB_COLS} FROM jobs WHERE id = ? AND user_id = ?", (job_id, uid)).fetchone() if job_id else None


def left_to_do(job, cover_letter: bool) -> list[str]:
    done = {"score": job["score"] is not None, "resume": bool(job["tailored_resume"]), "cover_letter": bool((job["cover_letter"] or "").strip())}
    return [s for s in STEPS if not done[s] and (s != "cover_letter" or cover_letter)]


def reuse_from(conn, uid: int, job) -> int | None:
    """An earlier tailored resume close enough to adapt (1 spark instead of 3). A freshly written one is preferred over
    one that was itself adapted, so resumes don't drift further from the real one with each copy."""
    found = versions.similar(conn, uid, job)
    if not found:
        return None
    marks = ",".join("?" * len(found))
    adapted = {r[0] for r in conn.execute(f"SELECT id FROM jobs WHERE user_id = ? AND id IN ({marks}) AND tailor_audit LIKE '%\"reused_from\"%'",
                                          (uid, *[f["job_id"] for f in found]))}
    return min(found, key=lambda f: (f["job_id"] in adapted, -f["match"]))["job_id"]


def _price(conn, steps: list[str], reuse: bool) -> int:
    return sum(coins.rate(conn, "resume_update" if s == "resume" and reuse else s) for s in steps)


def _busy(item: dict, left: list[str]) -> bool:
    """A step still running. When its result is already there, it isn't, whatever the clock says."""
    return bool(item["busy_kind"] and item["busy_until"] > store._now() and item["busy_kind"] in left)


def spent(conn, uid: int, session: dict | None) -> dict:
    """Sparks taken for this session's jobs since it started, from the ledger itself. "prep" is what counts towards the
    limit the user agreed to; form answers, people and mail have their own button and price."""
    if not session:
        return {"prep": 0, "all": 0}
    marks = ",".join("?" * len(PREP_KINDS))
    r = conn.execute(f"""SELECT COALESCE(-SUM(delta) FILTER (WHERE kind IN ({marks})), 0) AS prep, COALESCE(-SUM(delta), 0) AS every FROM coin_ledger
                         WHERE user_id = ? AND delta < 0 AND refunded = 0 AND created_at >= ?
                         AND job_id IN (SELECT job_id FROM ar_items WHERE user_id = ? AND session_id = ?)""",
                     (*PREP_KINDS, uid, session["started_at"], uid, session["id"])).fetchone()
    return {"prep": int(r["prep"]), "all": int(r["every"])}


def view(conn, uid: int, item: dict, cover_letter: bool, with_price: bool = False) -> dict:
    job = _job(conn, uid, item["job_id"])
    left = left_to_do(job, cover_letter) if job else list(STEPS if cover_letter else STEPS[:2])
    out = {k: item[k] for k in ("id", "session_id", "job_id", "url", "apply_url", "title", "company", "location", "posted_on", "role", "error", "applied_at", "opened_at")}
    out.update(json.loads(item["verdict"]))
    applied = item["status"] == "applied" or bool(job and job["applied_at"])
    if applied:
        state = "applied"
    elif item["status"] in ("open", "skipped") or not job:
        state = "skipped" if item["status"] == "skipped" else "open"
    elif _busy(item, left):
        state = "preparing"
    elif item["error"] and left:
        state = "failed"
    else:
        state = "waiting" if left else "ready"
    out.update(state=state, left=left, auto=bool(item["auto"]), score=job["score"] if job else None,
               mailed=False, replied=bool(job and job["replied_at"]))
    if with_price and left and not applied:
        reuse = reuse_from(conn, uid, job) if job and "resume" in left else None
        out["price"] = _price(conn, left, bool(reuse))
        out["reuses_resume"] = bool(reuse)
    return out


def queue(conn, uid: int, session: dict | None, cover_letter: bool) -> list[dict]:
    """Jobs being worked on: this session's, and older ones that were prepared but never sent."""
    rows = conn.execute("SELECT * FROM ar_items WHERE user_id = ? AND (status = 'work' OR (session_id = ? AND status = 'applied')) "
                        "ORDER BY COALESCE(queued_at, opened_at), id LIMIT 100", (uid, session["id"] if session else 0)).fetchall()
    return [view(conn, uid, _row(r), cover_letter) for r in rows]


def claim(conn, uid: int, item_id: int, session: dict | None, cover_letter: bool) -> dict:
    """The next step of this job, for whoever asks first. One step at a time per person, also with two windows open."""
    conn.execute("SELECT pg_advisory_xact_lock(7311, ?)", (uid,))
    try:
        item = get(conn, uid, item_id)
        job = _job(conn, uid, item["job_id"]) if item else None
        if not job or item["status"] != "work" or job["applied_at"]:
            raise Refused("This job isn't waiting for anything.", "nothing")
        if not session or session["status"] != "running":
            raise Refused("Your session is paused. Continue it first.", "paused")
        left = left_to_do(job, cover_letter)
        if not left:
            raise Refused("This job is ready.", "nothing")
        for r in conn.execute("SELECT * FROM ar_items WHERE user_id = ? AND busy_until > ?", (uid, store._now())).fetchall():
            other = _row(r)
            other_job = _job(conn, uid, other["job_id"])
            if other_job and _busy(other, left_to_do(other_job, cover_letter)):
                raise Refused("Another step is still running.", "busy")
        source = reuse_from(conn, uid, job) if "resume" in left else None
        used = spent(conn, uid, session)["prep"]
        # Asked only before a job's first step: a job that was started is always finished.
        if left == list(STEPS if cover_letter else STEPS[:2]) and used + _price(conn, left, bool(source)) > session["max_sparks"]:
            raise Refused(f"This session has used {coins.unit(used)} of its {session['max_sparks']}. Raise the limit to prepare more jobs.", "limit")
        kind = left[0]
        until = (datetime.now() + timedelta(minutes=BUSY_MINUTES)).isoformat(timespec="seconds")
        conn.execute("UPDATE ar_items SET busy_kind = ?, busy_until = ?, error = '' WHERE id = ?", (kind, until, item_id))
        conn.commit()
        return {"step": kind, "job_id": item["job_id"], "from_job_id": source if kind == "resume" else None}
    except Refused:
        conn.rollback()
        raise


def release(conn, uid: int, item_id: int, error: str) -> None:
    conn.execute("UPDATE ar_items SET busy_kind = NULL, busy_until = NULL, error = ? WHERE id = ? AND user_id = ?", (error[:300], item_id, uid))
    conn.commit()


def change(conn, uid: int, item: dict, *, status: str | None = None, auto: bool | None = None, apply_url: str | None = None) -> dict:
    if status == "skipped" and item["status"] == "applied":
        raise Refused("You already applied to this job.")
    conn.execute("UPDATE ar_items SET status = COALESCE(?, status), auto = COALESCE(?, auto), apply_url = COALESCE(?, apply_url), error = CASE WHEN ? = 1 THEN '' ELSE error END "
                 "WHERE id = ? AND user_id = ?", (status, None if auto is None else int(auto), apply_url, int(auto is not None), item["id"], uid))
    conn.commit()
    return get(conn, uid, item["id"])


# ------------------------------------------------------------------ the list, per role and day
def count_role(conn, uid: int, role: str, seen: int, good: int, waiting: int) -> None:
    conn.execute("""INSERT INTO ar_role_days (user_id, day, role, seen, good, waiting) VALUES (?,?,?,?,?,?)
                    ON CONFLICT (user_id, day, role) DO UPDATE SET seen = GREATEST(ar_role_days.seen, excluded.seen),
                    good = GREATEST(ar_role_days.good, excluded.good), waiting = excluded.waiting""",
                 (uid, datetime.now().date().isoformat(), role, seen, good, waiting))
    conn.commit()


def company_page(conn, item: dict) -> str | None:
    """This job on the company's own careers page, when the shared job pool has read that company."""
    core = rank.company_core(item["company"])
    if not core:
        return None
    first = core.split()[0].replace("%", "").replace("_", "")
    want = rank.dedupe.title_key(item["title"])
    for r in conn.execute("SELECT title, company, url FROM job_pool WHERE lower(company) LIKE ? AND source IN "
                          "('greenhouse', 'lever', 'ashby', 'recruitee', 'smartrecruiters', 'workable', 'careers', 'zoho') ORDER BY fetched_at DESC LIMIT 400", (f"{first}%",)):
        if rank.dedupe.title_key(r["title"] or "") == want and rank._same_company(core, rank.company_core((r["company"] or "").replace("-", " "))):
            return r["url"] or None
    return None
