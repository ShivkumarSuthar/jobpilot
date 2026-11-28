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


# ------------------------------------------------------------------ seniority
# A real search (Nov 2026, React profile with 3 years) had 29 of 54 matches titled Senior / Sr / III.
_LEVEL_PATTERNS = (
    ("staff", r"staff|principal|distinguished|head of|director|vp|vice president|architect|chief"),
    ("senior", r"senior|sr\.?|iii|iv|lead|sde[\s-]?3|sde[\s-]?iii|level[\s-]?3|l5|l6|expert"),
    ("mid", r"ii|sde[\s-]?2|level[\s-]?2|mid|intermediate"),
    ("junior", r"junior|jr\.?|associate|entry[\s-]?level|graduate|fresher|trainee|intern|sde[\s-]?1|level[\s-]?1"),
)
_LEVEL_RES = [(lvl, re.compile(rf"(?<![a-z0-9])(?:{p})(?![a-z0-9])")) for lvl, p in _LEVEL_PATTERNS]


def title_level(title: str) -> str | None:
    """'staff' / 'senior' / 'mid' / 'junior' from the job title, or None when the title doesn't say."""
    t = (title or "").lower()
    for level, rx in _LEVEL_RES:
        if rx.search(t):
            return level
    if re.search(r"\b(engineer|developer)\s+i\b", t):   # "Software Engineer I"
        return "junior"
    return None


def allowed_levels(years: float | None) -> set[str] | None:
    """Title levels that fit this much experience. None = experience unknown: allow everything."""
    if years is None:
        return None
    if years < 1:
        return {"junior"}
    if years < 5:
        return {"junior", "mid"}        # "Senior" usually asks for 5+ years
    if years < 8:
        return {"mid", "senior"}
    return {"mid", "senior", "staff"}


_YEARS_RE = re.compile(r"(?<![\d.])(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?)",
                       re.IGNORECASE)


def years_required(description: str) -> int | None:
    """Minimum years of experience a job asks for ('5+ years of experience' -> 5). Numbers that aren't about
    experience ('10 years in business') are ignored. With several, the highest counts."""
    best = None
    text = description or ""
    for m in _YEARS_RE.finditer(text):
        around = (text[max(0, m.start() - 40): m.start()] + " " + text[m.end(): m.end() + 60]).lower()
        if "experience" not in around and "exp " not in around:
            continue
        n = int(m.group(1))
        if 0 < n <= 25:
            best = n if best is None else max(best, n)
    return best


YEARS_TOLERANCE = 1  # "4+ years" is still worth showing to someone with 3


def seniority_ok(job: Job, years: float | None) -> bool:
    if years is None:
        return True
    allowed = allowed_levels(years)
    level = title_level(job.title)
    if level and allowed is not None and level not in allowed:
        return False
    need = years_required(job.description)
    return need is None or need <= years + YEARS_TOLERANCE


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
    years = (cfg.get("profile") or {}).get("experience_years") if s.get("seniority_filter", True) else None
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
        if not seniority_ok(job, years):
            continue
        matched = skill_matches(job, s.get("skills", []))
        if s.get("skills") and len(matched) < min_matches:  # no skills listed yet: let the AI score decide
            continue
        kept.append((job, matched))
    kept.sort(key=lambda x: len(x[1]), reverse=True)
    return kept
