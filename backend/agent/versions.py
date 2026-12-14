"""Resume versions: every tailored resume the user made is a version (one per job). Before tailoring for a new job
we look for the closest earlier version, so the user can reuse it as is (free, no AI) or adapt it (one small AI
pass) instead of a full tailor. Plain Python on stored jobs: free and instant.

Closeness = 70% the skills both job posts ask for (skills.extract) + 30% the words in the two titles, lowered when
the experience asked for is clearly different.
"""
from __future__ import annotations

import re

from . import memo, skills as S

_PROFILES = memo.new()  # profile(), by title + description: similar() compares against every earlier version

SAME = 85    # at or above: the same kind of job, reuse as is
CLOSE = 50   # at or above: close enough to adapt
_TITLE_NOISE = {"senior", "sr", "junior", "jr", "lead", "principal", "staff", "intern", "trainee", "associate",
                "i", "ii", "iii", "iv", "the", "a", "an", "of", "and", "for", "with", "in", "at", "remote", "hybrid",
                "onsite", "fulltime", "full", "time", "contract", "level", "entry", "mid"}


def _title_words(title: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9+#.]+", (title or "").lower()) if w not in _TITLE_NOISE and len(w) > 1}


def _jaccard(a: set, b: set) -> float:
    return len(a & b) / len(a | b) if (a and b) else 0.0


def profile(row) -> dict:
    """What a job asks for, for closeness(). Remembered per text; read-only (frozensets)."""
    title, desc = row["title"] or "", row["description"] or ""
    return _PROFILES.get((title, desc), lambda: {
        "skills": frozenset(S.extract(f"{title}\n{desc[:12000]}")), "words": frozenset(_title_words(title)),
        "years": S.job_experience(title, desc)})


def closeness(a: dict, b: dict) -> int:
    """0-100: how alike two jobs are for one resume."""
    title = _jaccard(a["words"], b["words"])
    if len(a["skills"]) >= 3 and len(b["skills"]) >= 3:
        score = 0.7 * _jaccard(a["skills"], b["skills"]) + 0.3 * title
    else:  # too few known skills to judge: titles alone, never "the same job"
        score = 0.6 * title
    if a["years"] and b["years"] and abs(a["years"][0] - b["years"][0]) > 2:
        score *= 0.85  # a 1-year and a 5-year post want different resumes
    return round(100 * score)


def tier(pct: int) -> str:
    return "same" if pct >= SAME else "close" if pct >= CLOSE else "far"


def similar(conn, user_id: int, row, n: int = 3) -> list[dict]:
    """The user's earlier tailored resumes, closest to this job first (only close or same ones)."""
    me = profile(row)
    others = conn.execute(
        "SELECT id, title, company, description, status_at, fetched_at FROM jobs "
        "WHERE user_id = ? AND id <> ? AND tailored_resume IS NOT NULL AND tailored_resume <> ''",
        (user_id, row["id"])).fetchall()
    out = []
    for o in others:
        pct = closeness(me, profile(o))
        if pct >= CLOSE:
            out.append({"job_id": o["id"], "title": o["title"], "company": o["company"], "match": pct, "tier": tier(pct)})
    return sorted(out, key=lambda x: -x["match"])[:n]
