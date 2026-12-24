"""Follow-up reminders: applied, no answer yet -> a polite nudge, at most twice, then let it go.

Rules (kept simple and predictable):
  * due when the job is still "applied", nobody has replied, and FOLLOWUP_DAYS have passed since the
    application or the last follow-up;
  * after MAX_FOLLOWUPS nudges there are no more reminders (more would hurt, not help).
The message is a plain template (no AI, no cost). It only mentions skills the AI score found in BOTH the
resume and the job ("matching"), so it never claims anything the resume doesn't show.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta

FOLLOWUP_DAYS = 7
MAX_FOLLOWUPS = 2


def due(conn, uid: int, now: datetime | None = None) -> list:
    now = now or datetime.now()
    cutoff = (now - timedelta(days=FOLLOWUP_DAYS)).isoformat(timespec="seconds")
    return conn.execute(
        """SELECT * FROM jobs
           WHERE user_id = ? AND status = 'applied' AND applied_at IS NOT NULL AND replied_at IS NULL
             AND followup_count < ? AND COALESCE(followup_at, applied_at) <= ?
           ORDER BY COALESCE(followup_at, applied_at)""",
        (uid, MAX_FOLLOWUPS, cutoff),
    ).fetchall()


def count_due(conn, uid: int, now: datetime | None = None) -> int:
    """How many follow-ups are due (the bell's count): the same rule as due(), without loading the jobs."""
    now = now or datetime.now()
    cutoff = (now - timedelta(days=FOLLOWUP_DAYS)).isoformat(timespec="seconds")
    return int(conn.execute(
        """SELECT COUNT(*) FROM jobs
           WHERE user_id = ? AND status = 'applied' AND applied_at IS NOT NULL AND replied_at IS NULL
             AND followup_count < ? AND COALESCE(followup_at, applied_at) <= ?""",
        (uid, MAX_FOLLOWUPS, cutoff)).fetchone()[0])


def _date(iso: str | None) -> str:
    try:
        return datetime.fromisoformat(iso).strftime("%-d %B") if iso else "recently"
    except ValueError:
        return "recently"


def message(row, sender_name: str = "", recipient: str = "") -> dict:
    """{subject, body} for the next follow-up on this job."""
    title = row["title"] or "the role"
    company = row["company"] or "your company"
    nth = int(row["followup_count"] or 0) + 1
    try:
        skills = [s for s in json.loads(row["matching"] or "[]") if isinstance(s, str) and s.strip()][:3]
    except ValueError:
        skills = []
    hello = f"Hi {recipient.split()[0]}," if recipient.strip() else "Hello,"
    sign = f"\n\nThanks,\n{sender_name}" if sender_name.strip() else "\n\nThanks"

    if nth == 1:
        fit = (f" My experience with {', '.join(skills[:-1]) + ' and ' + skills[-1] if len(skills) > 1 else skills[0]}"
               f" matches what the role needs.") if skills else ""
        body = (f"{hello}\n\nI applied for the {title} position at {company} on {_date(row['applied_at'])} and wanted "
                f"to follow up. I'm still very interested in the role.{fit}\n\n"
                f"If it helps, I'm happy to share more details or have a quick call at a time that suits you."
                f"{sign}")
        subject = f"Following up on my application: {title}"
    else:
        body = (f"{hello}\n\nI'm checking in once more about the {title} role at {company}. If the position is still "
                f"open, I'd love to be considered, and if it has been filled, a quick note would help me too."
                f"{sign}")
        subject = f"Checking in: {title} application"
    return {"subject": subject, "body": body, "number": nth, "last": nth >= MAX_FOLLOWUPS}
