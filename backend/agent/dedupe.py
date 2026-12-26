"""One job, one row: drop the same posting found twice (different searches, sources or IDs).

Two postings are the same job when all three match:
  * title    - lowercased, punctuation and experience notes ("(4-5 yrs)", "3+ years") removed; other
               brackets stay, they often name the real role: "Senior Engineer (NetSuite Developer)"
  * city     - first part of the location, aliases folded (Bengaluru = Bangalore); Remote/Anywhere/Worldwide
               fold to "remote". Only the location text is used, so saved rows (no remote flag) match too.
  * company  - legal suffixes removed (Pvt Ltd, Inc, Technologies...), and "Photon" equals
               "Photon Interactive UK" (one name is the start of the other, on a word boundary)

The same role in two cities stays two jobs: they are separate openings you could apply to.
Two IDs on the same company career board are never merged: the company's own board doesn't repeat a
posting, so those are separate openings (e.g. two "Senior Software Engineer" roles in different teams).
Of a duplicate group the most useful copy is kept: the company's own hiring system first (direct, verified:
Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, its careers page), then the longer description,
then a direct apply link. So a role found on both Google Jobs and the company's board shows the board's copy.

Titles also fold common spellings: "Sr." = "Senior", "Jr" = "Junior", "Front-end" = "Frontend",
"Engg" = "Engineer", "Mgr" = "Manager", "&" = "and".
"""
from __future__ import annotations

import re

from .people import company_core
from .prefilter import CITY_ALIASES
from .sources import Job
from .trust import norm

# The company's own hiring systems (trust.COMPANY_BOARDS) plus its own careers page.
COMPANY_BOARDS = {"greenhouse", "lever", "ashby", "recruitee", "smartrecruiters", "workable", "zoho", "careers"}

_YEARS = re.compile(r"\b\d+\s*(?:-|to|–)?\s*\d*\s*\+?\s*(?:yrs?|years?)\b")
_EXP_BRACKET = re.compile(r"[(\[][^)\]]*\b(?:yrs?|years?|exp|experience)\b[^)\]]*[)\]]")
_ALIAS = {name: sorted(group)[0] for group in CITY_ALIASES for name in group}


_SPELLINGS = [
    (re.compile(r"\bsr\b\.?|\bsnr\b\.?"), "senior"),
    (re.compile(r"\bjr\b\.?"), "junior"),
    (re.compile(r"\bfront[\s-]+end\b"), "frontend"),
    (re.compile(r"\bback[\s-]+end\b"), "backend"),
    (re.compile(r"\bfull[\s-]+stack\b"), "fullstack"),
    (re.compile(r"\bengg\b\.?|\beng\b\.?"), "engineer"),
    (re.compile(r"\bmgr\b\.?"), "manager"),
    (re.compile(r"\bdevops\b|\bdev[\s-]+ops\b"), "devops"),
    (re.compile(r"&"), " and "),
]


def title_key(title: str) -> str:
    t = _YEARS.sub(" ", _EXP_BRACKET.sub(" ", (title or "").lower()))
    for rx, to in _SPELLINGS:
        t = rx.sub(to, t)
    return norm(t)


_REMOTE = re.compile(r"^(remote|anywhere|worldwide|work from home|wfh)\b")


def city_key(location: str) -> str:
    loc = norm((location or "").split(",")[0])
    if _REMOTE.match(loc):
        return "remote"
    return _ALIAS.get(loc, loc)


def _same_company(a: str, b: str) -> bool:
    if not a or not b:
        return a == b
    return a == b or f"{a} ".startswith(f"{b} ") or f"{b} ".startswith(f"{a} ")


def _rank(job: Job) -> tuple:
    return (job.source in COMPANY_BOARDS, len(job.description or ""), bool(job.url))


class Seen:
    """Fingerprints already taken: (title, city) -> list of (company core, source)."""

    def __init__(self) -> None:
        self._by_tc: dict[tuple[str, str], list[tuple[str, str]]] = {}

    def has(self, title: str, company: str, location: str, source: str = "") -> bool:
        core = company_core(company)
        for other, other_source in self._by_tc.get((title_key(title), city_key(location)), []):
            if source in COMPANY_BOARDS and source == other_source:
                continue  # same company board, different ID: a separate opening
            if _same_company(core, other):
                return True
        return False

    def add(self, title: str, company: str, location: str, source: str = "") -> None:
        key = (title_key(title), city_key(location))
        self._by_tc.setdefault(key, []).append((company_core(company), source or ""))


def dedupe(kept: list[tuple[Job, list[str]]], seen: Seen | None = None) -> tuple[list[tuple[Job, list[str]]], int]:
    """Return (unique jobs in their original order, number dropped).

    `seen` holds jobs saved earlier (e.g. yesterday under another ID); matches of those are dropped too."""
    seen = seen or Seen()
    # Best copy of each group first, so it is the one that survives.
    order = sorted(range(len(kept)), key=lambda i: _rank(kept[i][0]), reverse=True)
    keep: set[int] = set()
    for i in order:
        j = kept[i][0]
        if seen.has(j.title, j.company, j.location, j.source):
            continue
        seen.add(j.title, j.company, j.location, j.source)
        keep.add(i)
    out = [kept[i] for i in range(len(kept)) if i in keep]
    return out, len(kept) - len(out)
