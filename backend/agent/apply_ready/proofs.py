"""What was sent with each application: the answers and where each came from, the resume, when, and how we know."""
from __future__ import annotations

import json

from .. import apply, db

from . import items, store

SOURCES = ("profile", "saved", "ai", "you")


def save(conn, uid: int, item: dict, application_id: int | None, answers: list[dict], confirmed_by: str, page_url: str) -> None:
    """The job's stage lives in the jobs row: the panel changes that first, and this follows it."""
    job = db.get(conn, uid, item["job_id"]) if item["job_id"] else None
    if not job or not job["applied_at"]:
        raise items.Refused("Mark the job as applied first.")
    if application_id and not apply.one(conn, uid, item["job_id"], application_id):
        raise items.Refused("That form belongs to another job.")
    # Gender, caste, date of birth, identity numbers... are the user's to type and nobody's to keep.
    keep = [a for a in answers if not apply.SENSITIVE.search(a["question"]) and not apply._IDENTIFIER.search(a["answer"])]
    now = store._now()
    conn.execute("""INSERT INTO ar_proofs (item_id, user_id, application_id, answers, confirmed_by, page_url, at) VALUES (?,?,?,?,?,?,?)
                    ON CONFLICT (item_id) DO UPDATE SET application_id = excluded.application_id, answers = excluded.answers,
                    confirmed_by = excluded.confirmed_by, page_url = excluded.page_url""",
                 (item["id"], uid, application_id, json.dumps(keep), confirmed_by, page_url.split("?")[0].split("#")[0], now))
    conn.execute("UPDATE ar_items SET status = 'applied', applied_at = COALESCE(applied_at, ?), busy_kind = NULL, busy_until = NULL, error = '' WHERE id = ?", (now, item["id"]))
    conn.commit()


def undo(conn, uid: int, item: dict) -> None:
    conn.execute("DELETE FROM ar_proofs WHERE item_id = ? AND user_id = ?", (item["id"], uid))
    conn.execute("UPDATE ar_items SET status = 'work', applied_at = NULL WHERE id = ? AND user_id = ?", (item["id"], uid))
    conn.commit()


def of(conn, uid: int, item_id: int) -> dict | None:
    r = conn.execute("""SELECT p.*, a.file_name, a.resume_kind, a.cover_letter IS NOT NULL AS letter FROM ar_proofs p
                        LEFT JOIN applications a ON a.id = p.application_id WHERE p.item_id = ? AND p.user_id = ?""", (item_id, uid)).fetchone()
    if not r:
        return None
    return {"application_id": r["application_id"], "answers": json.loads(r["answers"]), "confirmed_by": r["confirmed_by"], "page_url": r["page_url"],
            "at": r["at"], "resume": r["file_name"], "resume_kind": r["resume_kind"], "cover_letter": bool(r["letter"])}
