"""Resume bullet point checker (/resume-bullet-checker): scores each pasted bullet point, plain Python, no AI.

Per bullet (100 points): a strong first word (20), a result with a number (25), a readable length (15), no
"I / my / we" (10), active voice (10), no buzzwords (5) and believable numbers (15). A number that looks made up
does not count as a result either. The list's score is the average,
minus 5 when three or more bullets open with the same word. Rules reuse resume_check (NUMBER, WEAK_STARTS) and
profile_check (BUZZWORDS), so this page and the ATS checker never disagree.

"Believable" is what rule-only checkers miss: any digit is not a result. Over 100% with no starting point
("grew revenue by 300%") or a bare "100% success / impact" reads as made up to a recruiter.
"""
from __future__ import annotations

import re
from collections import Counter
from typing import Any

from .profile_check import _BUZZ
from .resume_check import NUMBER, WEAK_STARTS

MAX_BULLETS = 40
MIN_WORDS = 3
LEN_MIN, LEN_MAX = 8, 30
WEIGHTS = {"start": 20, "result": 25, "length": 15, "person": 10, "active": 10, "buzz": 5, "believable": 15}
REPEAT_MIN = 3
REPEAT_PENALTY = 5

_MARKER = re.compile(r"^\s*(?:[-•*▪●◦‣–►>]|\d+[.)])\s*")
# Openers that describe a duty or a person, not an action.
_WEAK_FIRST = {"i", "my", "me", "we", "our", "the", "a", "an", "was", "were", "am", "is", "are", "did", "do", "done",
               "doing", "working", "handling", "handled", "part", "member", "team", "job", "duties", "role", "task"}
_PERSON = re.compile(r"\b(i|my|me|we|our|us)\b", re.I)
_PASSIVE = re.compile(r"\b(?:was|were|been|being|is|are|got)\s+(?:\w+ly\s+)?\w+(?:ed|en)\b", re.I)
_PCT = re.compile(r"(\d+(?:\.\d+)?)\s?%")
_BASE = re.compile(r"\bfrom\b.+\bto\b|\bvs\.?\b|\bcompared\b|\bbaseline\b", re.I)
_VAGUE_100 = re.compile(r"\b100\s?%\s+(?:impact|success|satisfaction|efficiency|growth|results?|dedication|commitment)\b", re.I)


def split_bullets(text: str) -> list[str]:
    """One bullet per line, markers removed; short lines (headings, dates) dropped."""
    out = []
    for line in (text or "").splitlines():
        b = _MARKER.sub("", line).strip()
        if len(b.split()) >= MIN_WORDS:
            out.append(b)
    return out[:MAX_BULLETS]


def _check(key: str, ok: bool, label: str, fix: str) -> dict[str, Any]:
    return {"id": key, "ok": ok, "text": label, "fix": "" if ok else fix}


def check_bullet(b: str) -> dict[str, Any]:
    words = b.split()
    first = re.sub(r"[^a-z]", "", words[0].lower()) if words else ""
    weak = bool(WEAK_STARTS.search(b)) or first in _WEAK_FIRST
    has_num = bool(NUMBER.search(b))
    pcts = [float(x) for x in _PCT.findall(b)]
    unbelievable = bool(_VAGUE_100.search(b)) or (any(p > 100 for p in pcts) and not _BASE.search(b))
    buzz = sorted({m.group(1).lower() for m in _BUZZ.finditer(b)})
    n = len(words)
    items = [
        _check("start", not weak, f"Starts with \"{words[0]}\"" if words else "Starts with a verb",
               "Start with a strong past-tense verb: Built, Led, Reduced, Launched, Improved."),
        _check("result", has_num and not unbelievable,
               "Shows a result with a number" if has_num and not unbelievable
               else "Has a number, but it may not read as a real result" if has_num else "No number showing a result",
               "Add the result: users, %, ₹, time saved, team size or volume. Use a number you can explain."),
        _check("length", LEN_MIN <= n <= LEN_MAX, f"{n} words",
               "Too short to show what you did and why it mattered: add the result." if n < LEN_MIN
               else "Too long to skim: keep one idea and cut to about 15–25 words."),
        _check("person", not _PERSON.search(b), "No \"I / my / we\"", "Drop \"I\", \"my\" and \"we\": write \"Built X\", not \"I built X\"."),
        _check("active", not _PASSIVE.search(b), "Active voice", "Rewrite in active voice: \"Cut costs by 20%\", not \"Costs were reduced\"."),
        _check("buzz", not buzz, "No buzzwords" if not buzz else f"Buzzwords: {', '.join(buzz)}",
               "Replace buzzwords with what you did and the result."),
        _check("believable", not unbelievable, "Numbers look believable" if not unbelievable else "A number may look made up",
               "Give the starting point (\"from 2,000 to 15,000\") or a smaller, exact figure. A recruiter will ask."),
    ]
    score = sum(WEIGHTS[i["id"]] for i in items if i["ok"])
    return {"text": b, "score": score, "items": items}


def report(text: str) -> dict[str, Any]:
    bullets = [check_bullet(b) for b in split_bullets(text)]
    if not bullets:
        return {"score": 0, "count": 0, "bullets": [], "repeated": [], "counts": {}}
    openers = Counter(re.sub(r"[^a-z]", "", b["text"].split()[0].lower()) for b in bullets)
    repeated = sorted(w for w, k in openers.items() if w and k >= REPEAT_MIN)
    avg = sum(b["score"] for b in bullets) / len(bullets)
    score = max(0, round(avg) - (REPEAT_PENALTY if repeated else 0))
    counts = {k: sum(1 for b in bullets for i in b["items"] if i["id"] == k and not i["ok"]) for k in WEIGHTS}
    return {"score": score, "count": len(bullets), "bullets": bullets, "repeated": repeated, "counts": counts}
