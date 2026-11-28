"""Your results: applied -> replied -> interview -> offer, and what made the difference.

Every application counts once, by when it was sent. Stages are cumulative (an interview also counts as a reply),
so the rates never exceed 100%. The breakdowns compare groups (tailored resume or not, applied early or late,
where the job came from, match score) so the user can see which habits actually get replies.
Small groups are flagged: a rate from 3 applications means very little.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta

from .trust import _parse

MIN_SAMPLE = 8          # below this a group's rate is shown as "too few to tell"
EARLY_DAYS = 2          # applied within this many days of the job being posted
NO_REPLY_DAYS = 14      # after this long with no answer, treat an application as unanswered
FOLLOWUP_AGE = 7        # applications younger than this didn't need a follow-up yet

BOARD_SOURCES = {"greenhouse", "lever", "ashby", "recruitee"}
REMOTE_SOURCES = {"remotive", "remoteok", "jobicy", "himalayas", "weworkremotely", "arbeitnow"}


def source_group(source: str | None) -> str:
    s = (source or "").lower()
    if s in BOARD_SOURCES:
        return "Company career pages"
    if s == "jsearch":
        return "Google Jobs (LinkedIn, Shine, ...)"
    if s == "adzuna":
        return "Adzuna"
    if s in REMOTE_SOURCES:
        return "Remote job boards"
    if s == "manual":
        return "Added by you"
    if s == "curated":
        return "Posted by the admin"
    if s == "alert":
        return "Job-alert emails (Naukri, LinkedIn...)"
    return s.title() or "Other"


def _naive(dt: datetime | None) -> datetime | None:
    return dt.replace(tzinfo=None) if dt and dt.tzinfo else dt


def _days_between(start: str | None, end: str | None) -> float | None:
    a, b = _naive(_parse(start)), _naive(_parse(end))
    if not a or not b:
        return None
    return (b - a).total_seconds() / 86400


def _bucket() -> dict:
    return {"applied": 0, "replied": 0, "interview": 0, "offer": 0}


def _add(b: dict, row) -> None:
    b["applied"] += 1
    b["replied"] += bool(row["replied_at"])
    b["interview"] += bool(row["interview_at"])
    b["offer"] += bool(row["offer_at"])


def _rows(groups: dict[str, dict], order: list[str] | None = None) -> list[dict]:
    keys = order or sorted(groups, key=lambda k: -groups[k]["applied"])
    out = []
    for k in keys:
        g = groups.get(k)
        if not g or not g["applied"]:
            continue
        n = g["applied"]
        out.append({
            "label": k, **g,
            "reply_rate": round(100 * g["replied"] / n),
            "interview_rate": round(100 * g["interview"] / n),
            "enough_data": n >= MIN_SAMPLE,
        })
    return out


def funnel(conn, uid: int, days: int = 0, now: datetime | None = None) -> dict:
    now = now or datetime.now()
    args: list = [uid]
    where = "user_id = ? AND applied_at IS NOT NULL"
    if days > 0:
        where += " AND applied_at >= ?"
        args.append((now - timedelta(days=days)).isoformat(timespec="seconds"))
    rows = conn.execute(
        f"""SELECT source, score, posted, fetched_at, applied_at, replied_at, interview_at, offer_at, rejected_at,
                   apply_meta, followup_count FROM jobs WHERE {where}""", args).fetchall()

    total = _bucket()
    rejected = waiting = no_answer = 0
    by_source: dict[str, dict] = {}
    by_tailored = {"Tailored resume": _bucket(), "Same resume": _bucket()}
    by_speed = {f"Within {EARLY_DAYS} days of posting": _bucket(), f"After {EARLY_DAYS}+ days": _bucket(),
                "Posting date unknown": _bucket()}
    by_followup = {"Followed up": _bucket(), "No follow-up": _bucket()}
    by_score = {"Score 80+": _bucket(), "Score 60-79": _bucket(), "Below 60": _bucket(), "Not scored": _bucket()}
    reply_days: list[float] = []

    for r in rows:
        _add(total, r)
        rejected += bool(r["rejected_at"])
        if not r["replied_at"]:
            age = _days_between(r["applied_at"], now.isoformat())
            if age is not None and age > NO_REPLY_DAYS:
                no_answer += 1
            else:
                waiting += 1
        else:
            d = _days_between(r["applied_at"], r["replied_at"])
            if d is not None and d >= 0:
                reply_days.append(d)

        _add(by_source.setdefault(source_group(r["source"]), _bucket()), r)

        try:
            meta = json.loads(r["apply_meta"] or "{}")
        except ValueError:
            meta = {}
        _add(by_tailored["Tailored resume" if meta.get("tailored") else "Same resume"], r)

        # How fast: posting date if the source gives a real one, else when ApplyAlter first saw it.
        lag = _days_between(r["posted"] or r["fetched_at"], r["applied_at"])
        if lag is None or lag < -1:
            _add(by_speed["Posting date unknown"], r)
        elif lag <= EARLY_DAYS:
            _add(by_speed[f"Within {EARLY_DAYS} days of posting"], r)
        else:
            _add(by_speed[f"After {EARLY_DAYS}+ days"], r)

        # Only applications old enough to have needed a follow-up are compared.
        age = _days_between(r["applied_at"], now.isoformat())
        if r["followup_count"]:
            _add(by_followup["Followed up"], r)
        elif age is not None and age >= FOLLOWUP_AGE:
            _add(by_followup["No follow-up"], r)

        s = r["score"]
        key = "Not scored" if s is None else "Score 80+" if s >= 80 else "Score 60-79" if s >= 60 else "Below 60"
        _add(by_score[key], r)

    n = total["applied"]
    reply_days.sort()
    return {
        "days": days,
        "totals": {**total, "rejected": rejected, "waiting": waiting, "no_answer": no_answer},
        "rates": {
            "reply": round(100 * total["replied"] / n) if n else 0,
            "interview": round(100 * total["interview"] / n) if n else 0,
            "offer": round(100 * total["offer"] / n) if n else 0,
        },
        "median_reply_days": round(reply_days[len(reply_days) // 2], 1) if reply_days else None,
        "min_sample": MIN_SAMPLE,
        "breakdowns": [
            {"id": "tailored", "title": "Tailored resume vs same resume", "rows": _rows(by_tailored, list(by_tailored))},
            {"id": "speed", "title": "How fast you applied", "rows": _rows(by_speed, list(by_speed))},
            {"id": "followup", "title": "Followed up after a week (or not)", "rows": _rows(by_followup, list(by_followup))},
            {"id": "source", "title": "Where the job came from", "rows": _rows(by_source)},
            {"id": "score", "title": "Match score", "rows": _rows(by_score, list(by_score))},
        ],
    }
