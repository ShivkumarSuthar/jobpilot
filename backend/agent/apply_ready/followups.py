"""Follow-ups to the recruiter the user mailed: sent by themselves ("auto") or after a question ("ask").

We can only send from Gmail, not read it, so we can't see an answer. That is why an automatic follow-up is always
announced a day before ("Did they answer?"), and why nothing is sent when that announcement didn't reach the user.
The rules on when one is due and how many (7 days, 2 at most) and the sending are the app's own (followup.py).

A follow-up is never sent twice: the row is moved to "sending" before Gmail is called, and only one process can do
that. If the server dies right then, or Gmail doesn't answer, it is not tried again: the user is told to look."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta

from fastapi import HTTPException

from .. import apply, db, errors, followup, mail_send, mailer, notify
from ..routes_apply import applicant_name
from ..routes_mail import FollowupBody, send_followup

from . import routes, store

log = logging.getLogger("apply_ready")
HOURS = (9, 18)                 # weekdays, India time
WARN_BEFORE = timedelta(days=1)
STUCK = timedelta(minutes=30)
LINK = "/auto-apply#followups"


def _iso(t: datetime) -> str:
    return t.isoformat(timespec="seconds")


def _open_hours(now: datetime) -> bool:
    return now.weekday() < 5 and HOURS[0] <= now.hour < HOURS[1]


def _set(conn, fid: int, **cols) -> None:
    names = list(cols)
    conn.execute(f"UPDATE ar_followups SET {', '.join(f'{n} = ?' for n in names)}, updated_at = ? WHERE id = ?", (*[cols[n] for n in names], store._now(), fid))
    conn.commit()


def _key(fid: int) -> str:
    return f"ar_followup_{fid}"


# ------------------------------------------------------------------ what the user chooses
def choose(conn, uid: int, job_id: int, mode: str, to_name: str = "") -> dict | None:
    if mode == "no":
        r = conn.execute("UPDATE ar_followups SET status = 'stopped', updated_at = ? WHERE user_id = ? AND job_id = ? AND status <> 'sending' RETURNING id",
                         (store._now(), uid, job_id)).fetchone()
        conn.commit()
        if r:
            notify.resolve(conn, uid, _key(r[0]))
        return None
    conn.execute("""INSERT INTO ar_followups (user_id, job_id, mode, to_name, updated_at) VALUES (?,?,?,?,?)
                    ON CONFLICT (user_id, job_id) DO UPDATE SET mode = excluded.mode, status = 'waiting', warned_at = NULL, email_id = NULL, error = '',
                    to_name = CASE WHEN excluded.to_name = '' THEN ar_followups.to_name ELSE excluded.to_name END, updated_at = excluded.updated_at
                    WHERE ar_followups.status <> 'sending'""", (uid, job_id, mode, to_name[:100], store._now()))
    conn.commit()
    return one(conn, uid, job_id=job_id)


_SELECT = """SELECT f.*, j.title, j.company, j.matching, j.status AS job_status, j.applied_at, j.replied_at, j.followup_at, j.followup_count,
             (SELECT MAX(sent_at) FROM mail_sends m WHERE m.job_id = f.job_id AND m.user_id = f.user_id) AS mailed_at
             FROM ar_followups f JOIN jobs j ON j.id = f.job_id JOIN users u ON u.id = f.user_id"""


def due_at(r) -> datetime:
    return datetime.fromisoformat(max(x for x in (r["applied_at"], r["followup_at"], r["mailed_at"]) if x)) + timedelta(days=followup.FOLLOWUP_DAYS)


def finished(r) -> bool:
    return (r["job_status"] != "applied" or not r["applied_at"] or not r["mailed_at"] or bool(r["replied_at"])
            or int(r["followup_count"] or 0) >= followup.MAX_FOLLOWUPS)


def _text(conn, r) -> str:
    return r["body"] or followup.message(r, applicant_name(conn, r["user_id"], apply.get(conn, r["user_id"])), r["to_name"])["body"]


def _out(conn, r) -> dict:
    done = finished(r)
    return {"id": r["id"], "job_id": r["job_id"], "title": r["title"], "company": r["company"], "mode": r["mode"],
            "status": "done" if done and r["status"] not in ("stopped", "failed") else r["status"], "due_at": None if done else _iso(due_at(r)),
            "number": int(r["followup_count"] or 0) + 1, "sent": int(r["followup_count"] or 0), "replied": bool(r["replied_at"]),
            "body": "" if done else _text(conn, r), "error": r["error"]}


def one(conn, uid: int, *, fid: int | None = None, job_id: int | None = None) -> dict | None:
    r = conn.execute(f"{_SELECT} WHERE f.user_id = ? AND {'f.id' if fid else 'f.job_id'} = ?", (uid, fid or job_id)).fetchone()
    return _out(conn, r) if r else None


def listing(conn, uid: int) -> list[dict]:
    return [_out(conn, r) for r in conn.execute(f"{_SELECT} WHERE f.user_id = ? ORDER BY f.id DESC LIMIT 100", (uid,)).fetchall()]


def answered(conn, uid: int, fid: int) -> None:
    r = one(conn, uid, fid=fid)
    if r:
        db.set_replied(conn, uid, r["job_id"], True)
        choose(conn, uid, r["job_id"], "no")


# ------------------------------------------------------------------ sending
def send(conn, uid: int, fid: int, allowed: tuple[str, ...], body: str | None = None) -> str:
    """"" when it went out, else why not. `allowed`: the states it may be sent from."""
    marks = ",".join("?" * len(allowed))
    mine = conn.execute(f"UPDATE ar_followups SET status = 'sending', updated_at = ? WHERE id = ? AND user_id = ? AND status IN ({marks})",
                        (store._now(), fid, uid, *allowed)).rowcount
    conn.commit()
    if not mine:
        return "This follow-up is already being sent, or was stopped."
    r = conn.execute(f"{_SELECT} WHERE f.id = ?", (fid,)).fetchone()  # read after taking it: "they answered" may have come in
    if finished(r):
        _set(conn, fid, status="waiting")
        return "No follow-up is due for this job any more."
    try:
        send_followup(r["job_id"], FollowupBody(subject="", body=body or _text(conn, r)), uid, conn)
    except HTTPException as e:
        conn.rollback()
        _set(conn, fid, status="failed", error=str(e.detail)[:300])
        return str(e.detail)
    except Exception:  # noqa: BLE001 - it may have gone out: never try again by itself
        log.exception("Follow-up %s failed", fid)
        conn.rollback()
        _set(conn, fid, status="failed", error=UNSURE)
        return UNSURE
    _set(conn, fid, status="waiting", warned_at=None, email_id=None, body="", error="")
    notify.resolve(conn, uid, _key(fid))
    return ""


UNSURE = "We don't know if this follow-up went out. Look in your Gmail's Sent folder before you send it again."


# ------------------------------------------------------------------ the worker
def _warn(conn, r) -> None:
    """Say it a day before, in the bell and by email. Only marked as announced when one of them is really there."""
    uid, fid, company = r["user_id"], r["id"], r["company"] or "this company"
    title = f"Follow-up to {company} goes out tomorrow"
    text = f"Did {company} answer you about {r['title']}? If yes, tell us and nothing is sent. If not, there's nothing to do."
    notify.push(conn, uid, "followup", _key(fid), title, text, LINK)
    bell = conn.execute("SELECT 1 FROM notifications WHERE user_id = ? AND key = ?", (uid, _key(fid))).fetchone()
    email_id = None
    user = db.user_by_id(conn, uid)
    if user["email_verified"] and mailer.general_configured():
        try:
            mailer.send_general_email(user["email"], title, text, kind="ar_followup", button=("They answered / Change it", mailer.app_url() + LINK))
            q = conn.execute("SELECT MAX(id) FROM email_queue WHERE kind = 'ar_followup' AND to_email = ? AND subject = ?", (user["email"], title)).fetchone()
            email_id = q[0]
        except Exception:  # noqa: BLE001
            log.exception("Follow-up notice %s by email failed", fid)
            conn.rollback()
    if bell or email_id:
        _set(conn, fid, status="warned", warned_at=store._now(), email_id=email_id)


def _told(conn, r) -> bool:
    """Did the announcement reach them? In the bell, or an email that was really sent (not one still in the queue)."""
    if conn.execute("SELECT 1 FROM notifications WHERE user_id = ? AND key = ?", (r["user_id"], _key(r["id"]))).fetchone():
        return True
    q = conn.execute("SELECT status FROM email_queue WHERE id = ?", (r["email_id"],)).fetchone() if r["email_id"] else None
    return bool(q and q["status"] == "sent")


def _one_tick(conn, r, now: datetime) -> None:
    uid, fid = r["user_id"], r["id"]
    if finished(r):
        if r["status"] in ("warned", "asked"):
            _set(conn, fid, status="waiting", warned_at=None)
            notify.resolve(conn, uid, _key(fid))
        return
    due = due_at(r)
    if r["mode"] == "ask":
        if r["status"] == "waiting" and now >= due:
            notify.push(conn, uid, "followup", _key(fid), f"Send a follow-up to {r['company'] or 'the recruiter'}?",
                        "It's written. Read it and press Send, or tell us they answered.", LINK)
            _set(conn, fid, status="asked", warned_at=store._now())
        return
    if not _open_hours(now):
        return
    if r["status"] == "waiting" and now >= due - WARN_BEFORE:
        _warn(conn, r)
    elif r["status"] == "warned" and now >= due and now >= datetime.fromisoformat(r["warned_at"]) + WARN_BEFORE:
        if not _told(conn, r):
            _set(conn, fid, status="waiting", warned_at=None, email_id=None)  # announce it again instead
        elif mail_send.sent_today(conn, uid) < mail_send.DAILY_LIMIT:
            problem = send(conn, uid, fid, ("warned",))
            if problem:
                notify.push(conn, uid, "followup", _key(fid), f"Follow-up to {r['company'] or 'the recruiter'} wasn't sent", problem, LINK)


def tick(now: datetime | None = None) -> None:
    """Run by the scheduler every minute. Switched off in Admin: nothing is announced or sent (admins' own still are)."""
    now = now or datetime.now()
    conn = db.connect()
    try:
        everyone = routes.allowed(conn, "user")
        conn.execute("UPDATE ar_followups SET status = 'failed', error = ? WHERE status = 'sending' AND updated_at < ?", (UNSURE, _iso(datetime.now() - STUCK)))
        conn.commit()
        for r in conn.execute(f"{_SELECT} WHERE f.status IN ('waiting', 'warned', 'asked') AND u.disabled = 0 AND (? = 1 OR u.role = 'admin') ORDER BY f.id", (int(everyone),)).fetchall():
            try:
                _one_tick(conn, r, now)
            except Exception as e:  # noqa: BLE001 - one person's broken row must not stop the others
                log.exception("Follow-up %s", r["id"])
                errors.record("scheduler", "auto apply follow-up", e)
                conn.rollback()
    finally:
        conn.close()
