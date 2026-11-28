"""Starter search settings from the user's resume (free, no AI).

New accounts begin with a template (React developer in Bangalore/Pune/Hyderabad) so the agent can run at all.
That template is wrong for most people, so when a resume is uploaded and the user hasn't edited their
settings yet, we replace the role, skills and experience with what the resume says.

meta.search_reviewed (set when the user saves Settings) decides:
  not set -> starter or resume-made settings: a resume upload (re)fills role, skills and experience
  set     -> the user's own choices: never overwritten
meta.from_resume marks settings that came from a resume, so the UI can say so.
Cities are not guessed (a resume's address is often not where someone wants to work).
"""
from __future__ import annotations

import copy
import re
from collections import Counter

from . import skills as S

MAX_SKILLS = 15

# Words that put a job title in each role family. The generic words let "Software Engineer" through; the
# skill check and the AI score then decide.
GENERIC_TITLES = ["software engineer", "software developer", "sde", "developer", "engineer"]
ROLE_TITLES = {
    "frontend": ["frontend", "front-end", "front end", "ui developer", "ui engineer", "web developer"],
    "backend": ["backend", "back-end", "back end", "api developer"],
    "full stack": ["full stack", "full-stack", "fullstack"],
    "mobile": ["mobile", "android", "ios", "app developer"],
    "data": ["data engineer", "data analyst", "data scientist", "machine learning", "ml engineer", "ai engineer",
             "analytics"],
    "devops": ["devops", "sre", "site reliability", "platform engineer", "cloud engineer"],
}
# Skills that name a stack worth putting in the title words and search keywords.
_TITLE_WORTHY = {"frontend", "backend", "mobile", "data", "language"}


def _search_term(skill: str) -> str:
    """The form job posts use most: the dictionary's first alias ("Tailwind CSS" -> "tailwind",
    "Django" -> "django"). Not the shortest one: that picks rare abbreviations like "drf", "psql" or "ts"."""
    aliases = [a for a in S.SKILLS.get(skill, ("", []))[1] if len(a) >= 2]
    return aliases[0] if aliases else skill.lower()


def _counts(resume: str, found: set[str]) -> Counter:
    low = resume.lower()
    c: Counter = Counter()
    for skill in found:
        for alias in S.SKILLS.get(skill, ("", []))[1] or [skill.lower()]:
            c[skill] += len(re.findall(rf"(?<![a-z0-9]){re.escape(alias)}(?![a-z0-9])", low))
        c[skill] = max(c[skill], 1)
    return c


def role_of(found: set[str], counts: Counter) -> str | None:
    weight: Counter = Counter()
    for skill in found:
        weight[S.category(skill)] += counts[skill]
    fe, be = weight["frontend"], weight["backend"]
    if weight["mobile"] and weight["mobile"] >= max(fe, be):
        return "mobile"
    if weight["data"] and weight["data"] >= max(fe, be):
        return "data"
    if weight["devops"] and weight["devops"] > max(fe, be):
        return "devops"
    if fe and be and min(fe, be) >= 0.4 * max(fe, be):
        return "full stack"
    if fe or be:
        return "frontend" if fe >= be else "backend"
    return None


def may_personalize(cfg: dict) -> bool:
    return not (cfg.get("meta") or {}).get("search_reviewed")


def from_resume(cfg: dict, resume: str) -> tuple[dict, dict | None]:
    """(new settings, summary of what changed) - or (cfg, None) when the resume says too little."""
    found = S.extract(resume or "")
    if len(found) < 3:
        return cfg, None
    counts = _counts(resume, found)
    ranked = sorted(found, key=lambda s: (-counts[s], s))
    role = role_of(found, counts)

    new = copy.deepcopy(cfg)
    s, profile = new["search"], new["profile"]
    s["skills"] = list(dict.fromkeys(_search_term(k) for k in ranked))[:MAX_SKILLS]

    stack_terms = [_search_term(k) for k in ranked if S.category(k) in _TITLE_WORTHY][:3]
    if role:
        role_word = "data" if role == "data" else role
        keywords = ([stack_terms[0]] if stack_terms and role != "data" else []) + [role_word]
        if role == "data":
            keywords = ["data engineer", "data analyst"] if "Spark" in found or "Airflow" in found else ["data analyst", "data scientist"]
        s["keywords"] = list(dict.fromkeys(keywords))
        titles = ROLE_TITLES[role] + (ROLE_TITLES["full stack"] if role in ("frontend", "backend") else [])
        if role == "full stack":
            titles += ROLE_TITLES["frontend"] + ROLE_TITLES["backend"]
        s["title_must_include"] = list(dict.fromkeys([*titles, *stack_terms, *GENERIC_TITLES]))
    elif not s.get("keywords"):
        # No clear tech role (e.g. analyst, marketing): search by the resume's strongest skills rather than leave
        # the search empty; the user can rename it in Settings.
        s["keywords"] = list(dict.fromkeys(_search_term(k) for k in ranked))[:2]

    years = S.resume_years(resume)
    filled_years = False
    if profile.get("experience_years") is None and years is not None:
        profile["experience_years"] = round(years, 1) if years % 1 else int(years)
        filled_years = True
    # Someone with work experience rarely wants internships; levels above them are handled by the seniority filter.
    exp = profile.get("experience_years")
    if not s.get("title_exclude") and isinstance(exp, (int, float)) and exp >= 1:
        s["title_exclude"] = ["intern", "internship", "trainee"]

    new["meta"] = {**(new.get("meta") if isinstance(new.get("meta"), dict) else {}), "from_resume": True}
    return new, {
        "role": role,
        "skills": s["skills"],
        "keywords": s["keywords"],
        "experience_years": profile["experience_years"] if filled_years else None,
    }
