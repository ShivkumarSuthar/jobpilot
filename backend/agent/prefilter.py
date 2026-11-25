"""FREE filtering step - runs in plain Python before any AI call.

This is the biggest cost saver: usually 80-90% of fetched jobs are thrown
away here, so the paid AI only looks at the few that might fit.
"""
from __future__ import annotations

import re

from .sources import Job


def _has_any(text: str, words: list[str]) -> bool:
    text = text.lower()
    return any(w.lower() in text for w in words)


def skill_matches(job: Job, skills: list[str]) -> list[str]:
    text = f"{job.title}\n{job.description}".lower()
    found = []
    for s in skills:
        if re.search(rf"(?<![a-z0-9]){re.escape(s.lower())}(?![a-z0-9])", text):
            found.append(s)
    return found


def location_ok(job: Job, s: dict) -> bool:
    loc = (job.location or "").lower()
    if job.remote:
        if not s.get("remote_ok"):
            return False
        regions = s.get("remote_allowed_regions") or []
        return not loc or loc == "remote" or _has_any(loc, regions)
    cities = s.get("locations") or []
    if not cities:
        return True
    return _has_any(loc, cities) or (s.get("remote_ok") and "remote" in loc)


def prefilter(jobs: list[Job], cfg: dict) -> list[tuple[Job, list[str]]]:
    """Return (job, matched_skills) for jobs that pass, best first."""
    s = cfg["search"]
    min_matches = cfg["ai"].get("min_skill_matches", 2)
    kept = []
    for job in jobs:
        if not _has_any(job.title, s.get("title_must_include", [])):
            continue
        if _has_any(job.title, s.get("title_exclude", [])):
            continue
        if not location_ok(job, s):
            continue
        matched = skill_matches(job, s.get("skills", []))
        if len(matched) < min_matches:
            continue
        kept.append((job, matched))
    kept.sort(key=lambda x: len(x[1]), reverse=True)
    return kept
