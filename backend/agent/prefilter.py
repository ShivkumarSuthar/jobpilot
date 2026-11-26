"""FREE filtering step - runs in plain Python before any AI call.

Order of checks (each rejection is counted so a run can explain itself):
  1. title relevant      - title contains one of your role words
  2. title not excluded  - no "lead", "manager", ... words you excluded
  3. role type           - mobile jobs (React Native, Android, iOS...) only if you list mobile skills
  4. location            - your cities, or remote jobs open to your region
  5. seniority           - title level and "X+ years" in the description fit your experience
  6. skills              - enough of your skills appear (stricter for generic titles)
  7. duplicates          - same job posted on several boards is kept once
This is the biggest cost saver: the AI only sees jobs that survive all of it.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

from .sources import Job


def _has_any(text: str, words: list[str]) -> bool:
    text = text.lower()
    return any(w.lower() in text for w in words)


def _word(term: str) -> str:
    return rf"(?<![a-z0-9]){re.escape(term.lower())}(?![a-z0-9])"


def _has_word(text: str, terms) -> bool:
    text = text.lower()
    return any(re.search(_word(t), text) for t in terms)


# ------------------------------------------------------------------ locations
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
    return _has_any(loc, cities) or bool(s.get("remote_ok") and "remote" in loc)


# ------------------------------------------------------------------ skills
def skill_matches(job: Job, skills: list[str]) -> list[str]:
    text = f"{job.title}\n{job.description}".lower()
    return [s for s in skills if re.search(_word(s), text)]


# ------------------------------------------------------------------ role type
MOBILE_TERMS = ["react native", "android", "ios", "flutter", "swift", "kotlin", "mobile", "xamarin"]

# Title words so broad that they say nothing about the stack; such jobs need more skill evidence.
GENERIC_TITLE_TERMS = {"software engineer", "software developer", "developer", "engineer", "sde",
                       "programmer", "web developer"}


def wants_mobile(s: dict) -> bool:
    mine = " ".join([*s.get("keywords", []), *s.get("skills", []), *s.get("title_must_include", [])])
    return _has_word(mine, MOBILE_TERMS)


def is_mobile_role(title: str) -> bool:
    return _has_word(title, MOBILE_TERMS)


def title_is_generic(title: str, must_include: list[str]) -> bool:
    """True when the only role words the title matched are generic ones."""
    hits = [w for w in must_include if w.lower() in title.lower()]
    return bool(hits) and all(h.lower() in GENERIC_TITLE_TERMS for h in hits)


# ------------------------------------------------------------------ seniority
_STAFF = r"staff|principal|distinguished|head of|director|vp|vice president|architect|chief"
_SENIOR = r"senior|sr\.?|iii|iv|lead|sde[\s-]?3|sde[\s-]?iii|level[\s-]?3|l5|l6|expert"
_MID = r"ii|sde[\s-]?2|level[\s-]?2|mid|intermediate"
_JUNIOR = r"junior|jr\.?|associate|entry[\s-]?level|graduate|fresher|trainee|intern|sde[\s-]?1|level[\s-]?1"


def title_level(title: str) -> str | None:
    t = title.lower()
    for level, pattern in (("staff", _STAFF), ("senior", _SENIOR), ("mid", _MID), ("junior", _JUNIOR)):
        if re.search(rf"(?<![a-z0-9])(?:{pattern})(?![a-z0-9])", t):
            return level
    # "Software Engineer I" (roman numeral one at the end) = junior
    if re.search(r"\b(engineer|developer)\s+i\b", t):
        return "junior"
    return None


def allowed_levels(years: float | None) -> set[str] | None:
    """Title levels that fit this much experience. None = experience unknown, allow everything."""
    if years is None:
        return None
    if years < 1:
        return {"junior"}
    if years < 3:
        return {"junior", "mid"}
    if years < 5:
        return {"junior", "mid"}          # "Senior" usually means 5+ years
    if years < 8:
        return {"mid", "senior"}
    return {"mid", "senior", "staff"}


_YEARS_RE = re.compile(
    r"(?<![\d.])(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?)",
    re.IGNORECASE,
)


def years_required(description: str) -> int | None:
    """Minimum years of experience the job asks for, e.g. '5+ years of experience' -> 5.
    Only counts numbers that are about experience, not '10 years in business'."""
    best = None
    for m in _YEARS_RE.finditer(description or ""):
        window = description[m.end(): m.end() + 60].lower() + " " + description[max(0, m.start() - 40): m.start()].lower()
        if "experience" not in window and "exp " not in window:
            continue
        n = int(m.group(1))
        if 0 < n <= 25:
            best = n if best is None else max(best, n)
    return best


# Gap we tolerate between what a job asks and what you have ("4+ years" is fine at 3).
YEARS_TOLERANCE = 1


def seniority_ok(job: Job, years: float | None) -> bool:
    if years is None:
        return True
    level = title_level(job.title)
    allowed = allowed_levels(years)
    if level and allowed is not None and level not in allowed:
        return False
    need = years_required(job.description)
    return need is None or need <= years + YEARS_TOLERANCE


# ------------------------------------------------------------------ duplicates
_COMPANY_NOISE = {"inc", "llc", "ltd", "limited", "pvt", "private", "corp", "corporation", "co", "company",
                  "technologies", "technology", "tech", "solutions", "software", "labs", "systems",
                  "interactive", "india", "global", "group", "services", "the",
                  # country / legal-entity suffixes: "Photon Interactive UK Limited" == "Photon"
                  "uk", "us", "usa", "emea", "apac", "europe", "gmbh", "bv", "ag", "sa", "pte", "plc",
                  "pty", "sarl", "srl", "oy", "ab", "kk", "holdings"}


def norm_company(name: str) -> str:
    words = re.findall(r"[a-z0-9]+", (name or "").lower())
    kept = [w for w in words if w not in _COMPANY_NOISE]
    return " ".join(kept or words)


def norm_title(title: str) -> str:
    t = (title or "").lower().replace("_", " ").replace("|", " ")
    t = re.sub(r"\(.*?\)|\[.*?\]", " ", t)                            # drop "(Remote - India)" etc.
    t = re.sub(r"\b(remote|hybrid|onsite|offshore|india|wfh)\b", " ", t)
    return " ".join(re.findall(r"[a-z0-9+#.]+", t))


def signature(title: str, company: str) -> str:
    return f"{norm_company(company)}|{norm_title(title)}"


# Direct company boards are the most reliable link, aggregators the least.
SOURCE_PRIORITY = {"greenhouse": 0, "lever": 0, "ashby": 0, "recruitee": 0, "adzuna": 2, "jooble": 3,
                   "jsearch": 3}


# ------------------------------------------------------------------ main entry
@dataclass
class FilterReport:
    kept: list[tuple[Job, list[str]]] = field(default_factory=list)
    rejected: Counter = field(default_factory=Counter)

    def summary(self) -> str:
        if not self.rejected:
            return "nothing filtered out"
        return ", ".join(f"{n} {reason}" for reason, n in self.rejected.most_common())


def run_filter(jobs: list[Job], cfg: dict, seen_signatures: set[str] | None = None) -> FilterReport:
    s = cfg["search"]
    years = cfg.get("profile", {}).get("experience_years")
    use_seniority = s.get("seniority_filter", True)
    min_matches = cfg["ai"].get("min_skill_matches", 2)
    mobile_ok = wants_mobile(s)
    must = s.get("title_must_include", [])
    seen = set(seen_signatures or ())
    rep = FilterReport()

    ordered = sorted(jobs, key=lambda j: SOURCE_PRIORITY.get(j.source, 1))
    for job in ordered:
        if not _has_any(job.title, must):
            rep.rejected["not your role"] += 1
            continue
        if _has_any(job.title, s.get("title_exclude", [])):
            rep.rejected["excluded title"] += 1
            continue
        if not mobile_ok and is_mobile_role(job.title):
            rep.rejected["mobile roles"] += 1
            continue
        if not location_ok(job, s):
            rep.rejected["wrong location"] += 1
            continue
        if use_seniority and not seniority_ok(job, years):
            rep.rejected["too senior"] += 1
            continue
        matched = skill_matches(job, s.get("skills", []))
        need = min_matches + (1 if title_is_generic(job.title, must) else 0)
        if len(matched) < need:
            rep.rejected["too few of your skills"] += 1
            continue
        sig = signature(job.title, job.company)
        if sig in seen:
            rep.rejected["duplicates"] += 1
            continue
        seen.add(sig)
        rep.kept.append((job, matched))

    rep.kept.sort(key=lambda x: len(x[1]), reverse=True)
    return rep


def prefilter(jobs: list[Job], cfg: dict) -> list[tuple[Job, list[str]]]:
    """Return (job, matched_skills) for jobs that pass, best first."""
    return run_filter(jobs, cfg).kept
