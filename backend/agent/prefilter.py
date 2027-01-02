"""FREE filtering step - runs in plain Python before any AI call.

This is the biggest cost saver: usually 80-90% of fetched jobs are thrown
away here, so the paid AI only looks at the few that might fit.
"""
from __future__ import annotations

import re
from functools import lru_cache

from . import roles as R
from .sources import INDIA_PLACES, Job

EXCERPT_SOURCES = {"adzuna", "careerjet", "jooble", "jobicy"}  # a few lines of the ad, not all of it
TITLE_ONLY_SOURCES = {"dataforseo"}  # = trust.TITLE_ONLY_SOURCES (no import: trust imports nothing here)


def _has_any(text: str, words: list[str]) -> bool:
    text = text.lower()
    return any(w.lower() in text for w in words)


def _title_has(title: str, words: list[str]) -> bool:
    """A word of the title starts with one of these ("react" finds "ReactJS"); short ones only whole. Plain "in" threw
    away "Internal Tools Engineer" for "intern" and took "Three.js" for "hr"."""
    return R._has(title.lower(), [w.strip().lower() for w in words if w.strip()])


def _title_names(title: str, words: list[str]) -> bool:
    """One of these words or phrases stands in the title as a whole."""
    rx = _whole(tuple(w.strip().lower() for w in words if w.strip()))
    return bool(rx and rx.search(title.lower()))


@lru_cache(maxsize=1024)
def _whole(words: tuple[str, ...]) -> re.Pattern | None:
    return re.compile(rf"(?<![a-z0-9])(?:{'|'.join(re.escape(w) for w in words)})(?:s|ship)?(?![a-z0-9])") if words else None


@lru_cache(maxsize=4096)
def _skill_rx(skill: str) -> re.Pattern:
    return re.compile(rf"(?<![a-z0-9]){re.escape(skill.lower())}(?![a-z0-9])")


# Delhi NCR is one job market: somebody who picked it means all of these.
NCR = ("delhi", "new delhi", "ncr", "delhi ncr", "gurgaon", "gurugram", "noida", "greater noida", "ghaziabad", "faridabad")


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
        if low in ("ncr", "delhi ncr", "delhi/ncr", "delhi-ncr"):
            out.extend(NCR)
        for group in CITY_ALIASES:
            if low in group:
                out.extend(group - {low})
    return list(dict.fromkeys(out))


def skill_matches(job: Job, skills: list[str]) -> list[str]:
    text = f"{job.title}\n{job.description}".lower()
    found = []
    for s in skills:
        if _skill_rx(s).search(text):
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


# Remote jobs that are really for one country / region only ("Remote - US", "must be based in the US").
_FOREIGN = (r"united\s+states|u\.?s\.?a?|north\s+america|canada|united\s+kingdom|u\.?k\.?|europe|e\.?u\.?|emea|"
            r"latam|latin\s+america|brazil|mexico|germany|france|spain|poland|netherlands|ireland|australia|"
            r"new\s+zealand|philippines|singapore|japan|israel")
_FOREIGN_LOC = re.compile(rf"(?<![a-z])({_FOREIGN})(?![a-z])")
_REGION_LOCK = re.compile(
    rf"(?<![a-z])({_FOREIGN})[\s-]*(only|based\s+only)(?![a-z])|"
    rf"\b(must|need\s+to|required\s+to|should)\s+(be\s+)?(located|based|reside|residing|live|living)\s+(in|within)\s+"
    rf"(the\s+)?({_FOREIGN})(?![a-z])|"
    rf"\b(authori[sz]ed|eligible|authori[sz]ation|right)\s+to\s+work\s+in\s+(the\s+)?({_FOREIGN})(?![a-z])|"
    rf"\b(open|available)\s+(only\s+)?to\s+(candidates|residents|applicants)\s+(based\s+|located\s+)?in\s+(the\s+)?"
    rf"({_FOREIGN})(?![a-z])|"
    rf"\b(us|u\.s\.)\s+(citizens?|green\s+card)", re.I)
_INDIA_OK = re.compile(r"(?<![a-z])(india|apac|asia|worldwide|anywhere\s+in\s+the\s+world|global(ly)?)(?![a-z])", re.I)


_OPEN_LOC = re.compile(r"(?<![a-z])(india|apac|asia|worldwide|global(ly)?|anywhere\s+in\s+the\s+world)(?![a-z])", re.I)
_ANYWHERE = re.compile(r"(?<![a-z])anywhere(?!\s+in\b)(?![a-z])", re.I)  # not "Anywhere in Spain"


def region_locked(job: Job, regions: list[str]) -> bool:
    """A remote job whose location or text limits it to a region outside the user's (e.g. US-only), unless it
    also says India / Asia / worldwide is fine. Regions the user allows (remote_allowed_regions) never lock."""
    allowed = " ".join(r.lower() for r in regions)
    loc = (job.location or "").lower()
    text = f"{loc}\n{(job.description or '')[:6000]}"
    if _INDIA_OK.search(loc) or INDIA_PLACES.search(loc):  # "Remote - US; Bengaluru" is open to India too
        return False
    m = _FOREIGN_LOC.search(loc)
    if m and m.group(1).strip() not in allowed:
        return True
    lock = _REGION_LOCK.search(text)
    if not lock:
        return False
    where = next((g for g in lock.groups() if g and _FOREIGN_LOC.fullmatch(g.lower())), "")
    if where and where.lower() in allowed:
        return False
    return not _INDIA_OK.search(text)


def open_to_india(job: Job) -> bool:
    """Is this job in India, or remote with a place that says India / Asia / worldwide is fine? A bare "Remote"
    says neither, so it is False here (it often means US-only); see maybe_open_to_india."""
    loc = (job.location or "").lower()
    if INDIA_PLACES.search(loc):
        return True
    if not (job.remote or re.search(r"remote|anywhere|worldwide", loc)):
        return False
    # Place by place: "Remote - US; Anywhere" is open, "Anywhere (USA)" is not.
    return any(_OPEN_LOC.search(p) or (_ANYWHERE.search(p) and not _FOREIGN_LOC.search(p)) for p in loc.split(";"))


def maybe_open_to_india(job: Job) -> bool:
    """open_to_india, or a bare "Remote" whose text doesn't limit it to another country."""
    if open_to_india(job):
        return True
    bare = (job.location or "").strip().lower() in ("", "remote", "fully remote")
    return bool(bare and (job.remote or job.location) and not region_locked(job, []))


def location_ok(job: Job, s: dict) -> bool:
    loc = (job.location or "").lower()
    regions = s.get("remote_allowed_regions") or []
    if job.remote:
        if not s.get("remote_ok"):
            return False
        if region_locked(job, regions):
            return False
        # Boards often name only the city of a remote job ("Bengaluru"), never the word India.
        if INDIA_PLACES.search(loc) and "india" in " ".join(regions).lower():
            return True
        return not loc or loc == "remote" or _has_any(loc, regions)
    cities = expand_cities(s.get("locations") or [])
    if not cities:
        return True
    if _has_any(loc, cities):
        return True
    return bool(s.get("remote_ok") and "remote" in loc and not region_locked(job, regions))


def prefilter(jobs: list[Job], cfg: dict) -> list[tuple[Job, list[str]]]:
    """Return (job, matched_skills) for jobs that pass, best first."""
    s = cfg["search"]
    min_matches = cfg["ai"].get("min_skill_matches", 2)
    mine = user_stacks(s)
    years = (cfg.get("profile") or {}).get("experience_years") if s.get("seniority_filter", True) else None
    kept = []
    roles = [k for k in s.get("keywords") or [] if k.strip()]
    titles = [w for w in s.get("title_must_include") or [] if w.strip()]
    titles = list(dict.fromkeys([*titles, *R.title_words(roles)]))  # also a role added after these words were saved
    for job in jobs:
        if titles and not _title_has(job.title, titles):
            continue
        if _title_names(job.title, s.get("title_exclude") or []):
            continue
        if other_stack(job.title, mine):
            continue
        if not location_ok(job, s):
            continue
        if not seniority_ok(job, years):
            continue
        matched = skill_matches(job, s.get("skills", []))
        # Where the ad's text is missing or only its first lines came, two skills can't be asked for: a title that names
        # one of the user's roles is enough ("React Developer"), a bare "Engineer" is not.
        if s.get("skills") and len(matched) < min_matches:
            short = job.source in TITLE_ONLY_SOURCES or job.source in EXCERPT_SOURCES or len(job.description or "") < 300
            if not (short and R.names_role(job.title, roles)):
                continue
        kept.append((job, matched))
    kept.sort(key=lambda x: len(x[1]), reverse=True)
    return kept
