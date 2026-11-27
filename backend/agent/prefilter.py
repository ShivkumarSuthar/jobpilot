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


# Same city, different spellings used by job boards.
CITY_ALIASES = [
    {"bangalore", "bengaluru"}, {"gurgaon", "gurugram"}, {"mumbai", "bombay"}, {"chennai", "madras"},
    {"kolkata", "calcutta"}, {"delhi", "new delhi", "ncr", "delhi ncr"}, {"mysore", "mysuru"},
    {"trivandrum", "thiruvananthapuram"}, {"cochin", "kochi"}, {"pondicherry", "puducherry"},
]


def expand_cities(cities: list[str]) -> list[str]:
    out = []
    for c in cities:
        low = c.strip().lower()
        out.append(low)
        for group in CITY_ALIASES:
            if low in group:
                out.extend(group - {low})
    return list(dict.fromkeys(out))


def skill_matches(job: Job, skills: list[str]) -> list[str]:
    text = f"{job.title}\n{job.description}".lower()
    found = []
    for s in skills:
        if re.search(rf"(?<![a-z0-9]){re.escape(s.lower())}(?![a-z0-9])", text):
            found.append(s)
    return found


# Tech stacks a job title can be "about". Each group lists the words that mean that stack.
STACKS = {
    "react": ["react", "reactjs", "react.js", "next.js", "nextjs"],
    "angular": ["angular", "angularjs"],
    "vue": ["vue", "vuejs", "vue.js", "nuxt"],
    "node": ["node", "nodejs", "node.js", "express"],
    "dotnet": [".net", "c#", "asp.net", "dotnet"],
    "java": ["java", "spring", "spring boot", "j2ee"],
    "python": ["python", "django", "flask", "fastapi"],
    "php": ["php", "laravel", "wordpress", "magento", "drupal"],
    "ruby": ["ruby", "rails"],
    "go": ["golang"],
    "mobile-native": ["ios", "swift", "android", "kotlin"],
    "flutter": ["flutter", "dart"],
    "salesforce": ["salesforce"],
    "sap": ["sap", "abap"],
    "servicenow": ["servicenow"],
    "netsuite": ["netsuite"],
}


def _word(term: str) -> re.Pattern:
    return re.compile(rf"(?<![a-z0-9]){re.escape(term)}(?![a-z0-9#])")


_STACK_RES = {name: [_word(t) for t in terms] for name, terms in STACKS.items()}


def stacks_in(text: str) -> set[str]:
    text = (text or "").lower()
    return {name for name, res in _STACK_RES.items() if any(r.search(text) for r in res)}


def user_stacks(s: dict) -> set[str]:
    """Stacks the user works in: from their skills, search keywords and accepted title words."""
    words = [*s.get("skills", []), *s.get("keywords", []), *s.get("title_must_include", [])]
    return stacks_in(" | ".join(words))


def other_stack(title: str, mine: set[str]) -> bool:
    """True when the title is clearly about stacks the user doesn't work in.

    "Full Stack Developer (.NET, Angular)" for a React user -> True (dropped).
    "Java Full Stack with React" -> False: React is in the title. A generic title ("Software Engineer")
    names no stack -> False, the skills check and the AI score decide. With no known stack in the
    profile (e.g. a non-tech search) nothing is dropped."""
    if not mine:
        return False
    named = stacks_in(title)
    return bool(named) and not (named & mine)


def location_ok(job: Job, s: dict) -> bool:
    loc = (job.location or "").lower()
    if job.remote:
        if not s.get("remote_ok"):
            return False
        regions = s.get("remote_allowed_regions") or []
        return not loc or loc == "remote" or _has_any(loc, regions)
    cities = expand_cities(s.get("locations") or [])
    if not cities:
        return True
    return _has_any(loc, cities) or (s.get("remote_ok") and "remote" in loc)


def prefilter(jobs: list[Job], cfg: dict) -> list[tuple[Job, list[str]]]:
    """Return (job, matched_skills) for jobs that pass, best first."""
    s = cfg["search"]
    min_matches = cfg["ai"].get("min_skill_matches", 2)
    mine = user_stacks(s)
    kept = []
    for job in jobs:
        if not _has_any(job.title, s.get("title_must_include", [])):
            continue
        if _has_any(job.title, s.get("title_exclude", [])):
            continue
        if other_stack(job.title, mine):
            continue
        if not location_ok(job, s):
            continue
        matched = skill_matches(job, s.get("skills", []))
        if len(matched) < min_matches:
            continue
        kept.append((job, matched))
    kept.sort(key=lambda x: len(x[1]), reverse=True)
    return kept
