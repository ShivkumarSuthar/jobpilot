"""Today's account ("is everything done?") and what the last weeks teach. Counts only, no AI."""
from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timedelta

from .. import platform_settings

from . import items, proofs, store, words

DAYS = 30
MIN_APPLIED = 8   # fewer applications than this say nothing about a role
MIN_JOBS = 5      # the same for "asked for in N of M jobs"


def today(conn, uid: int, setup: dict) -> dict:
    day = datetime.now().date().isoformat()
    session = store.open_session(conn, uid) or items._row(conn.execute(
        "SELECT * FROM ar_sessions WHERE user_id = ? AND started_at >= ? ORDER BY id DESC LIMIT 1", (uid, day)).fetchone())
    rows = [items._row(r) for r in conn.execute(
        "SELECT * FROM ar_items WHERE user_id = ? AND (status = 'work' OR opened_at >= ? OR applied_at >= ?) ORDER BY id DESC LIMIT 200", (uid, day, day)).fetchall()]
    jobs = [items.view(conn, uid, r, setup["cover_letter"]) for r in rows]
    mailed = {r[0] for r in conn.execute("SELECT DISTINCT job_id FROM mail_sends WHERE user_id = ? AND job_id IS NOT NULL", (uid,))}
    for j in jobs:
        j["mailed"] = j["job_id"] in mailed
        if j["state"] == "applied":
            j["proof"] = proofs.of(conn, uid, j["id"])
    seen = {r["role"]: r for r in conn.execute("SELECT * FROM ar_role_days WHERE user_id = ? AND day = ?", (uid, day)).fetchall()}
    applied = [j for j in jobs if (j["applied_at"] or "") >= day]
    per_role = Counter(j["role"] for j in applied)
    roles = [{"name": r["name"], "looked": r["name"] in seen, "seen": seen[r["name"]]["seen"] if r["name"] in seen else 0,
              "good": seen[r["name"]]["good"] if r["name"] in seen else 0, "waiting": seen[r["name"]]["waiting"] if r["name"] in seen else 0,
              "applied": per_role[r["name"]]} for r in setup["roles"]]
    unsent = [j for j in jobs if j["state"] in ("ready", "waiting", "preparing", "failed")]
    left = []
    for r in roles:
        if not r["looked"]:
            left.append(f"{r['name']}: not looked at today")
        elif r["waiting"]:
            left.append(f"{r['name']}: {r['waiting']} good {'job' if r['waiting'] == 1 else 'jobs'} not opened yet")
    if unsent:
        left.append(f"{len(unsent)} {'job' if len(unsent) == 1 else 'jobs'} prepared or being prepared, not sent yet")
    return {"day": day, "session": session, "roles": roles, "jobs": jobs, "applied": len(applied), "target": setup["daily_target"],
            "sparks": items.spent(conn, uid, session)["all"], "left": left, "done": not left}


def _rate(applied: int, replied: int) -> dict:
    return {"applied": applied, "replied": replied, "rate": round(100 * replied / applied) if applied else None}


def learned(conn, uid: int, setup: dict) -> dict:
    since = (datetime.now() - timedelta(days=DAYS)).isoformat(timespec="seconds")
    rows = conn.execute("""SELECT i.role, i.verdict, i.applied_at, j.replied_at IS NOT NULL OR j.interview_at IS NOT NULL AS answered
                           FROM ar_items i LEFT JOIN jobs j ON j.id = i.job_id WHERE i.user_id = ? AND i.opened_at >= ?""", (uid, since)).fetchall()
    sent = [r for r in rows if r["applied_at"]]
    by_role = {}
    for r in setup["roles"]:
        mine = [x for x in sent if x["role"] == r["name"]]
        by_role[r["name"]] = _rate(len(mine), sum(bool(x["answered"]) for x in mine))
    groups = {}
    for g in ("ready", "small", "unsure", "gap"):
        mine = [x for x in sent if json.loads(x["verdict"])["group"] == g]
        groups[g] = _rate(len(mine), sum(bool(x["answered"]) for x in mine))
    other = conn.execute("""SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE replied_at IS NOT NULL OR interview_at IS NOT NULL) AS r FROM jobs j
                            WHERE user_id = ? AND applied_at >= ? AND NOT EXISTS (SELECT 1 FROM ar_items i WHERE i.job_id = j.id)""", (uid, since)).fetchone()

    asked: Counter = Counter()
    for r in rows:
        v = json.loads(r["verdict"])
        for name in {*v["weak"], *(m for m in v["missing"] if " or " not in m)}:
            asked[name] += 1
    levels = {s["skill"]: s["level"] for s in setup["skills"]}
    gaps = [{"skill": k, "jobs": n, "of": len(rows), "level": levels.get(k)} for k, n in asked.most_common()
            if n >= 2 and words.category(k) not in ("practice",)][:6] if len(rows) >= MIN_JOBS else []

    # Another role order only when both numbers mean something, and only as a question to the user.
    names = [r["name"] for r in setup["roles"]]
    strong = [n for n in names if by_role[n]["applied"] >= MIN_APPLIED]
    best = sorted(strong, key=lambda n: -by_role[n]["rate"])
    order = None
    if len(strong) >= 2 and best != strong:
        it = iter(best)
        order = [next(it) if n in strong else n for n in names]
    return {"days": DAYS, "opened": len(rows), "total": _rate(len(sent), sum(bool(x["answered"]) for x in sent)), "other": _rate(other["n"], other["r"]),
            "by_role": [{"name": n, **by_role[n]} for n in names], "by_group": groups, "gaps": gaps, "order": order,
            "interview_prep": bool(platform_settings.settings(conn).get("interview_prep_enabled")), "min_applied": MIN_APPLIED}


def reorder(conn, uid: int, names: list[str]) -> None:
    for i, n in enumerate(names):
        conn.execute("UPDATE ar_roles SET position = ? WHERE user_id = ? AND name = ?", (i, uid, n))
    conn.commit()
