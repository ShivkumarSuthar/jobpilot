"""Strong / ok / weak for each skill, read from the resume. A suggestion only: the user corrects it.

Where a skill is *used* says more than where it is listed. In the headline, or in two or more lines about jobs and
projects (or a year of work) = strong; one line = ok; only in the skills list = weak ("listed, not shown").
"""
from __future__ import annotations

import json
import re

from .. import apply
from .. import skills as S

from . import words

LEVELS = ("strong", "ok", "weak")
_RANK = {"weak": 0, "ok": 1, "strong": 2}
STRONG_LINES = 2
STRONG_YEARS = 1

_SKILLS_HEAD = re.compile(r"^\W*(technical |key |core |professional )?(skills?|tech(nical)? stack|technologies|tools|competencies)\b.{0,25}$", re.I)
_USED_HEAD = re.compile(r"^\W*(work |professional |employment )?(experience|history|projects?|internships?|employment)\b.{0,25}$"
                        r"|^\W*(personal|academic|key|major) projects?\b.{0,15}$", re.I)
_OTHER_HEAD = re.compile(r"^\W*(education|certifications?|courses?|awards?|achievements?|languages?|hobbies|interests|references)\b.{0,25}$", re.I)
_LISTING = re.compile(r"^[\w /&-]{2,30}:\s")  # "Frontend: React, Next.js" is a skills list wherever it stands


def _lines(text: str) -> tuple[str, list[str]]:
    """(headline part, lines about work and projects) of a plain-text resume."""
    head, used, part = [], [], "head"
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line:
            continue
        if len(line) <= 45:
            new = "skills" if _SKILLS_HEAD.match(line) else "used" if _USED_HEAD.match(line) else "other" if _OTHER_HEAD.match(line) else None
            if new:
                part = new
                continue
        if part == "head" and len(head) < 6:
            head.append(line)
        elif part == "used" and not (_LISTING.match(line) and len(words.in_text(line)) >= 3):
            used.append(line)
    return "\n".join(head), used


def _structured(doc: dict) -> tuple[str, list[str]]:
    used = []
    for e in doc.get("experience") or []:
        if isinstance(e, dict):
            used += [str(e.get("title") or ""), *(str(b) for b in e.get("bullets") or [])]
    for p in doc.get("projects") or []:
        if isinstance(p, dict):
            used += [f"{p.get('name') or ''} {', '.join(str(t) for t in p.get('tech') or [])}", *(str(b) for b in p.get("bullets") or [])]
    return str(doc.get("headline") or ""), used


def better(a: str | None, b: str | None) -> str | None:
    return max((x for x in (a, b) if x), key=lambda x: _RANK[x], default=None)


def with_implied(levels: dict[str, str]) -> dict[str, str]:
    """Skills that come with others, at the same level: someone strong in Next.js knows React and JavaScript just as
    well. A skill the user set themselves is never changed."""
    out = dict(levels)
    for skill, level in levels.items():
        if level == "weak":
            continue
        for other in words.IMPLIES.get(skill, []):
            if other not in levels:
                out[other] = better(out.get(other), level) or level
    return out


def suggest(resume_text: str, resume_json: str | None = None) -> dict[str, str]:
    doc = None
    try:
        doc = json.loads(resume_json) if resume_json else None
    except ValueError:
        pass
    named = words.in_text(resume_text or "")
    if isinstance(doc, dict) and (doc.get("experience") or doc.get("projects")):
        head, used = _structured(doc)
        named |= words.in_text(json.dumps(doc, ensure_ascii=False))
        years = {y["skill"]: y["years"] for y in apply.skill_years_from_resume(doc, sorted(named), limit=100)}
    else:
        (head, used), years = _lines(resume_text or ""), {}
    in_head = words.in_text(head)
    counts: dict[str, int] = {}
    for line in used:
        for s in words.in_text(line):
            counts[s] = counts.get(s, 0) + 1
    out: dict[str, str] = {}
    for s in named:
        if s in in_head or counts.get(s, 0) >= STRONG_LINES or years.get(s, 0) >= STRONG_YEARS:
            out[s] = "strong"
        else:
            out[s] = "ok" if counts.get(s) else "weak"
    # Listed only, but part of something they clearly use ("CSS" next to two React projects): not weak.
    for s, level in list(out.items()):
        if level == "strong":
            for other in words.IMPLIES.get(s, []):
                if out.get(other) == "weak":
                    out[other] = "ok"
    return dict(sorted(out.items(), key=lambda kv: (-_RANK[kv[1]], -counts.get(kv[0], 0), kv[0])))


def years_of(cfg: dict, resume_text: str) -> float | None:
    y = ((cfg or {}).get("profile") or {}).get("experience_years")
    if isinstance(y, (int, float)) and not isinstance(y, bool):
        return float(y)
    return S.resume_years(resume_text or "")
