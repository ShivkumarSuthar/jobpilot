"""The dashboard's job cards in one small answer (GET /api/dashboard), instead of the page loading every job.

Why: the page used to fetch the whole job list (GET /api/jobs, capped at 300 and sorted by score) and work out its
cards in the browser. That was slow for people with many jobs, and past 300 jobs today's unscored ones fell off the
end, so "new today" and the lists were wrong.

How:
- counts: one SQL pass with COUNT(*) FILTER over the user's jobs: exact, no cap;
- lists: each card asks Postgres for its own top candidates (ORDER BY ... LIMIT, so the database picks the top k
  instead of sorting everything here), the candidates are de-duplicated by id and checked for fake hiring once
  (trust.annotate needs the description, so only these few rows pay for it), scams are dropped, and each list keeps
  its first few;
- today's jobs (fetched today) are all checked, bounded by TODAY_MAX, so "new today" and "scams flagged" are right.

New people with jobs but no AI score get `keyword`: their jobs ranked by how many of their skills each one names
(skill_matches, worked out during the search, free), so the dashboard always has a first match to show.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from typing import Callable

from . import alerts, db
from .trust import _parse

CANDIDATES = 24     # rows each list asks for: enough that a few scams among them still leave a full list
SHOW = 4            # best match + 3 rows
SAVED_SHOW = 3
RANKED_SHOW = 10    # the one list from top to bottom
TODAY_MAX = 300     # jobs found today that are checked one by one (a normal day is far below this)
FRESH_HOURS = 48    # keep in step with frontend lib/freshness.ts
UNRELIABLE_DATE = {"greenhouse"}  # its date is the last edit, not the posting (same as freshness.ts / trust.py)

REVIEWABLE = "status IN ('new', 'shortlisted')"


def _fresh(job: dict, now: datetime) -> bool:
    """Posted in the last 48 hours, when the source gives a real posting date."""
    if not job.get("posted") or job.get("source") in UNRELIABLE_DATE:
        return False
    t = _parse(job["posted"])
    if t is None:
        return False
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    return now - t <= timedelta(hours=FRESH_HOURS)


def _skills(job: dict) -> int:
    return len(job.get("skill_matches") or [])


def _rows(conn, uid: int, where: str, order: str, args: tuple = (), limit: int = CANDIDATES):
    return conn.execute(
        f"SELECT {db._job_list_select(conn)} FROM jobs WHERE user_id = ? AND {where} ORDER BY {order} LIMIT ?",
        (uid, *args, limit)).fetchall()


def _recent_activity(conn, uid: int, checked: dict[int, dict], asks: dict[str, list],
                     scams_today: list[dict], limit: int = 5) -> list[dict]:
    """Real recent actions from user_events (activity.py), falling back gracefully to job timestamps."""
    from . import activity

    out: list[dict] = []
    seen: set[str] = set()
    rows = conn.execute(
        """SELECT event, page, detail, created_at FROM user_events
           WHERE user_id = ? AND event IN ('action', 'search_done', 'daily_search_done')
           ORDER BY created_at DESC, id DESC LIMIT 20""",  # by time: the (user_id, created_at) index serves it
        (uid,),
    ).fetchall()
    for r in rows:
        ev, page, detail, at = r["event"], r["page"] or "", r["detail"] or "", r["created_at"]
        if ev == "action":
            status = detail.split(" ")[-1] if detail else ""
            if status.startswith(("4", "5")):
                continue
            label = activity.ACTION_LABELS.get(page)
            if not label:
                continue
            tone = "accent" if ("tailor" in page or "resume" in page or "score" in page) else "muted"
        elif ev in ("search_done", "daily_search_done"):
            # runs.execute notes the daily run as daily_search_done and a "Find jobs now" as search_done
            found = detail.split(" new jobs")[0] if " new jobs" in detail else ""
            what = "Daily job search" if ev == "daily_search_done" else "Job search"
            label = f"{what} found {found} new jobs" if found.isdigit() else f"{what} finished"
            tone = "success"
        else:
            continue
        key = f"{label}:{at[:13]}"
        if key in seen:
            continue
        seen.add(key)
        out.append({"text": label, "at": at, "tone": tone})
        if len(out) >= limit:
            return out

    # Supplement with concrete job milestones if user_events is sparse (e.g. fresh account or test DB).
    for r in asks["tailored"][:2]:
        j = checked.get(r["id"])
        if j and len(out) < limit:
            out.append({"text": f"Resume tailored for {j.get('company') or 'a job'}",
                        "at": j.get("status_at") or j.get("fetched_at") or "", "tone": "success"})
    for r in asks["interview"][:1]:
        j = checked.get(r["id"])
        if j and len(out) < limit:
            out.append({"text": f"{j.get('company') or 'Job'} moved to Interview",
                        "at": j.get("interview_at") or j.get("status_at") or "", "tone": "deep"})
    for j in scams_today[:1]:
        if len(out) < limit:
            out.append({"text": f"Scam flagged: {(j.get('title') or '')[:28]}",
                        "at": j.get("fetched_at") or "", "tone": "danger"})
    return out[:limit]


def _continue_items(conn, uid: int, checked: dict[int, dict], limit: int = 3,
                    jobs_out: Callable[[object, int, list], list[dict]] | None = None) -> list[dict]:
    """Abandoned intent items: tailored-not-applied, stale tailored score, and saved unscored jobs."""
    items: list[dict] = []
    seen_ids: set[int] = set()

    # 1. Tailored resumes not applied yet (alias raw tailor_audit separately because _job_list_select replaces it with '1').
    rows = conn.execute(
        f"""SELECT {db._job_list_select(conn)}, tailor_audit AS raw_tailor_audit FROM jobs
            WHERE user_id = ? AND tailored_resume IS NOT NULL AND status IN ('new', 'shortlisted')
            ORDER BY COALESCE(status_at, fetched_at) DESC NULLS LAST, id DESC LIMIT 6""",
        (uid,),
    ).fetchall()
    # A tailored draft can be older than every list above (their 4-24 newest): check those few here too, so it
    # isn't left out of "Continue" for not being in `checked`.
    missing = [r for r in rows if r["id"] not in checked]
    if missing and jobs_out:
        checked = {**checked, **{d["id"]: d for d in jobs_out(conn, uid, missing)}}
    for r in rows:
        stale = False
        try:
            audit = json.loads(r["raw_tailor_audit"] or "{}") if r["raw_tailor_audit"] else {}
            ts = audit.get("tailored_score") if isinstance(audit, dict) else None
            # as api._jobs_out's tailored_match.stale: no score yet, or the resume changed after it
            stale = isinstance(audit, dict) and (bool(audit.get("tailored_score_stale"))
                                                 or not (isinstance(ts, dict) and ts.get("score") is not None))
        except (TypeError, ValueError):
            stale = False
        j = checked.get(r["id"])
        if not j:
            continue
        if j.get("trust", {}).get("level") == "scam":
            continue
        seen_ids.add(r["id"])
        items.append({
            "id": r["id"],
            "title": r["title"],
            "company": r["company"] or "",
            "kind": "stale_score" if stale else "tailored_draft",
            "label": "Score changed · Re-check" if stale else "Tailored · Not applied",
            "at": r["status_at"] or r["fetched_at"] or "",
            "href": f"/jobs/{r['id']}",
            "cta": "Check score →" if stale else "Finish →",
        })
        if len(items) >= limit:
            return items

    # 2. Saved (shortlisted) jobs waiting to be tailored/applied.
    saved_rows = conn.execute(
        f"""SELECT {db._job_list_select(conn)} FROM jobs
            WHERE user_id = ? AND status = 'shortlisted'
            ORDER BY score IS NULL, score DESC, id DESC LIMIT 4""",
        (uid,),
    ).fetchall()
    for r in saved_rows:
        if r["id"] in seen_ids:
            continue
        j = checked.get(r["id"])
        if j and j.get("trust", {}).get("level") == "scam":
            continue
        items.append({
            "id": r["id"],
            "title": r["title"],
            "company": r["company"] or "",
            "kind": "saved_unscored" if r["score"] is None else "saved_ready",
            "label": "Saved · Unscored" if r["score"] is None else f"Saved · {r['score']}% match",
            "at": r["status_at"] or r["fetched_at"] or "",
            "href": f"/jobs/{r['id']}",
            "cta": "Score →" if r["score"] is None else "Apply →",
        })
        if len(items) >= limit:
            break
    return items


DAILY_TRIAGE = ("new", "shortlisted")  # the dashboard's Daily list is for choosing: done/skipped jobs leave it


def daily_for_triage(conn, uid: int, latest: dict, jobs_out: Callable[[object, int, list], list[dict]]) -> dict:
    """The latest daily run's jobs as the dashboard's Daily list: only ones still to choose from, no scams (the
    other tabs drop them too), and `today` says whether that run was today (the "Today" label)."""
    jobs = [j for j in latest.get("jobs") or [] if j.get("status") in DAILY_TRIAGE]
    if jobs:
        ids = [j["id"] for j in jobs]
        rows = _rows(conn, uid, f"id IN ({','.join('?' * len(ids))})", "id DESC", tuple(ids), limit=len(ids))
        scam = {d["id"] for d in jobs_out(conn, uid, list(rows)) if d.get("trust", {}).get("level") == "scam"}
        jobs = [j for j in jobs if j["id"] not in scam]
    return {**latest, "jobs": jobs, "today": latest.get("date") == db.today()}


WEEKS = 4  # bars in "Applied each week"


def applications(conn, uid: int) -> dict:
    """What became of everything the user applied to, and how many they sent in each of the last weeks (from Monday).
    A job counts in every stage it reached (db._STAGES), so a rejected one still counts as applied."""
    monday = datetime.now().date() - timedelta(days=datetime.now().weekday())
    starts = [monday - timedelta(weeks=n) for n in range(WEEKS - 1, -1, -1)]
    c = conn.execute(
        f"""SELECT COUNT(*) AS applied, COUNT(replied_at) AS replied, COUNT(interview_at) AS interview,
                   COUNT(offer_at) AS offer,
                   {", ".join(f"COUNT(*) FILTER (WHERE applied_at >= ? AND applied_at < ?) AS w{i}" for i in range(WEEKS))}
            FROM jobs WHERE user_id = ? AND applied_at IS NOT NULL""",
        (*[d.isoformat() for s in starts for d in (s, s + timedelta(weeks=1))], uid)).fetchone()
    return {**{k: int(c[k] or 0) for k in ("applied", "replied", "interview", "offer")},
            "weeks": [{"start": s.isoformat(), "count": int(c[f"w{i}"] or 0)} for i, s in enumerate(starts)]}


START_MAX = 100     # jobs in the "Start" list: more than anybody goes through at once
_ROLE_FILLER = {"developer", "engineer", "manager", "executive", "specialist", "associate", "senior", "junior", "sr", "jr",
                "lead", "staff", "intern", "trainee", "the", "and", "of", "for", "in"}


def role_of(title: str, roles: list[str]) -> str:
    """Which of the user's roles a job's title is about, "" when none. The words that tell roles apart ("ui", "react")
    count, "developer" only decides between equals: "React Developer" is not a "UI Developer"."""
    has = set(re.findall(r"[a-z0-9+#.]+", re.sub(r"front[ -]?end", "frontend", re.sub(r"back[ -]?end", "backend", title.lower()))))
    best, top = "", (0.0, 0.0)
    for role in roles:
        words = re.findall(r"[a-z0-9+#.]+", re.sub(r"front[ -]?end", "frontend", re.sub(r"back[ -]?end", "backend", role.lower())))
        telling = [w for w in words if w not in _ROLE_FILLER] or words
        if not words:
            continue
        got = (sum(w in has for w in telling) / len(telling), sum(w in has for w in words) / len(words))
        if got[0] > 0 and got > top:
            best, top = role, got
    return best


def start_list(conn, uid: int, threshold: int, roles: list[str],
               jobs_out: Callable[[object, int, list], list[dict]]) -> dict:
    """The jobs "Start" goes through, best first, the same on the website and in the extension: good AI scores, then jobs
    not scored yet by the skills they share, then weak scores. Only jobs that can be opened and applied to: no scams,
    none that closed, none without a link."""
    order = "CASE WHEN score >= ? THEN 0 WHEN score IS NULL THEN 1 ELSE 2 END, score DESC, " \
            "COALESCE(json_array_length(skill_matches), 0) DESC, id DESC"
    rows = conn.execute(
        f"""SELECT {db._job_list_select(conn)} FROM jobs WHERE user_id = ? AND {REVIEWABLE} AND applied_at IS NULL
            AND url LIKE 'http%' AND COALESCE(live_state, '') <> 'closed' ORDER BY {order} LIMIT ?""",
        (uid, threshold, START_MAX + CANDIDATES)).fetchall()
    jobs = [{"id": j["id"], "title": j.get("title") or "", "company": j.get("company") or "",
             "location": j.get("location") or "", "url": j["url"], "score": j.get("score"),
             "skills": (j.get("matching") or j.get("skill_matches") or [])[:3], "skill_count": _skills(j),
             "role": role_of(j.get("title") or "", roles),
             # came with an alert email: its text isn't read yet, so there is no match to show
             "from": alerts.site_of(j["url"]) if j.get("source") == "alert" else ""}
            for j in jobs_out(conn, uid, list(rows)) if j.get("trust", {}).get("level") != "scam"][:START_MAX]
    counts = {r: sum(1 for j in jobs if j["role"] == r) for r in roles}
    return {"jobs": jobs, "roles": [{"role": r, "count": n} for r, n in counts.items() if n]}


def summary(conn, uid: int, threshold: int, since: str | None,
            jobs_out: Callable[[object, int, list], list[dict]]) -> dict:
    """Everything the dashboard's job cards show. `jobs_out` is api._jobs_out (job dicts + trust, long fields off)."""
    today = db.today()
    c = conn.execute(
        f"""SELECT COUNT(*) AS total,
                   COUNT(*) FILTER (WHERE {REVIEWABLE}) AS reviewable,
                   COUNT(*) FILTER (WHERE {REVIEWABLE} AND score IS NULL) AS unscored,
                   COUNT(*) FILTER (WHERE {REVIEWABLE} AND score >= ?) AS matched,
                   COUNT(*) FILTER (WHERE status = 'shortlisted') AS saved,
                   COUNT(*) FILTER (WHERE status = 'skipped') AS skipped,
                   COUNT(*) FILTER (WHERE status = 'interview') AS interviews,
                   COUNT(*) FILTER (WHERE status <> 'new' OR score IS NOT NULL OR tailored_resume IS NOT NULL) AS acted,
                   COUNT(*) FILTER (WHERE fetched_at > ?) AS since_new
            FROM jobs WHERE user_id = ?""",
        (threshold, since or "9999", uid)).fetchone()

    # Each list's candidates, straight from the database in its own order.
    asks = {
        "best": _rows(conn, uid, f"{REVIEWABLE} AND score >= ?", "score DESC, id DESC", (threshold,)),
        "keyword": _rows(conn, uid, f"{REVIEWABLE} AND score IS NULL",
                         "COALESCE(json_array_length(skill_matches), 0) DESC, id DESC"),
        "weak": _rows(conn, uid, f"{REVIEWABLE} AND score < ?", "score DESC, id DESC", (threshold,), limit=RANKED_SHOW),
        "saved": _rows(conn, uid, "status = 'shortlisted'", "score IS NULL, score DESC, id DESC"),
        "interview": _rows(conn, uid, "status = 'interview'", "status_at DESC NULLS LAST, id DESC", limit=3),
        "tailored": _rows(conn, uid, "tailored_resume IS NOT NULL",
                          "COALESCE(status_at, fetched_at) DESC NULLS LAST, id DESC", limit=4),
        "today": _rows(conn, uid, "fetched_at >= ? AND status <> 'skipped'", "id DESC", (today,), limit=TODAY_MAX),
    }
    # One trust check per job, however many lists it is in (a hash map by id).
    unique = {r["id"]: r for rows in asks.values() for r in rows}
    checked = {d["id"]: d for d in jobs_out(conn, uid, list(unique.values()))}
    ok = lambda rows: [checked[r["id"]] for r in rows if checked[r["id"]].get("trust", {}).get("level") != "scam"]  # noqa: E731

    now = datetime.now(timezone.utc)
    best = ok(asks["best"])
    best.sort(key=lambda j: (-(j.get("score") or 0), -_fresh(j, now), -j["id"]))  # same score: the fresher first
    keyword = ok(asks["keyword"])
    keyword.sort(key=lambda j: (-_skills(j), -_fresh(j, now), -j["id"]))
    today_all = [checked[r["id"]] for r in asks["today"]]
    scams_today = [j for j in today_all if j.get("trust", {}).get("level") == "scam"]
    today_ok = [j for j in today_all if j.get("trust", {}).get("level") != "scam"]
    return {
        "threshold": threshold,
        "counts": {k: int(c[k] or 0) for k in ("total", "reviewable", "unscored", "matched", "saved", "skipped",
                                                "interviews", "acted", "since_new")},
        "today": {"count": len(today_ok), "new": sum(1 for j in today_ok if j.get("status") == "new"),
                  "scams": len(scams_today)},
        "applications": applications(conn, uid),
        "best": best[:SHOW],
        "keyword": keyword[:SHOW],
        # One order for everything: good AI scores, then jobs not scored yet by skills, then the ones AI found weak
        # (a known weak match must not stand above a job nobody has checked).
        "ranked": (best + keyword + ok(asks["weak"]))[:RANKED_SHOW],
        "saved": ok(asks["saved"])[:SAVED_SHOW],
        "interview": (ok(asks["interview"]) or [None])[0],
        "last_tailored": (ok(asks["tailored"]) or [None])[0],
        "last_scam": scams_today[0] if scams_today else None,
        "continue_items": _continue_items(conn, uid, checked, jobs_out=jobs_out),
        "recent_activity": _recent_activity(conn, uid, checked, asks, scams_today),
    }
