"""Resume length checker (/resume-length-checker): is this resume the right length for the person's level?

Plain Python, no AI. Bands use market.band (fresher < 1.5 years, mid < 5, senior), and every limit stays inside
the ATS checker's 300-900 words (resume_check.checks) and the bullet checker's 30-word bullets (bullet_check), so
the free tools never disagree:
  fresher  300-550 words, 1 page
  mid      400-700 words, 1 page
  senior   600-900 words, up to 2 pages
Also: words per section, a summary over 80 words, bullets over 30 words and paragraphs over 60 words.
"""
from __future__ import annotations

import math
import re
from typing import Any

from .bullet_check import LEN_MAX as BULLET_MAX
from .market import band
from .resume_check import BULLET, SECTIONS

BANDS = {
    "fresher": {"label": "Fresher (under 1.5 years)", "min": 300, "max": 550, "pages": 1},
    "mid": {"label": "1.5 to 5 years", "min": 400, "max": 700, "pages": 1},
    "senior": {"label": "5+ years", "min": 600, "max": 900, "pages": 2},
}
WORDS_PER_PAGE = 450      # a typical one-column A4 resume page
SUMMARY_MAX = 80
PARAGRAPH_MAX = 60
SHOW_LONG = 5

_HEADINGS = {**SECTIONS, "summary": r"(professional )?summary|profile|about( me)?|objective|career objective",
             "certifications": r"certifications?|courses|achievements|awards"}
_HEAD_RX = {k: re.compile(rf"^\s*({rx})\s*:?\s*$", re.I) for k, rx in _HEADINGS.items()}


def _words(s: str) -> int:
    return len(re.findall(r"\w+", s))


def sections(text: str) -> list[dict[str, Any]]:
    """Words under each recognised heading, in resume order. Text before the first heading is 'header'."""
    out: list[dict[str, Any]] = [{"name": "header", "words": 0}]
    for line in text.splitlines():
        key = next((k for k, rx in _HEAD_RX.items() if rx.match(line)), None)
        if key:
            out.append({"name": key, "words": 0})
        else:
            out[-1]["words"] += _words(line)
    return [s for s in out if s["words"] or s["name"] != "header"]


def report(text: str, years: float | None, pdf_pages: int | None = None) -> dict[str, Any]:
    level = band(years)
    b = BANDS[level]
    words = _words(text)
    est_pages = round(words / WORDS_PER_PAGE, 1)
    pages = pdf_pages or max(1, math.ceil(words / WORDS_PER_PAGE))
    verdict = "short" if words < b["min"] else "long" if words > b["max"] or pages > b["pages"] else "good"

    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    bullets = [m.group(1).strip() for m in BULLET.finditer(text)]
    if len(bullets) < 3:  # PDFs often lose bullet characters
        bullets = [ln for ln in lines if 40 <= len(ln) <= 300 and not ln.endswith(":")]
    long_bullets = [x for x in bullets if _words(x) > BULLET_MAX]
    paragraphs = [ln for ln in lines if _words(ln) > PARAGRAPH_MAX]
    secs = sections(text)
    summary = next((s for s in secs if s["name"] == "summary"), None)

    fixes: list[str] = []
    if verdict == "short":
        fixes.append(f"Add {b['min'] - words} or more words: describe what you built or did in each role and its result.")
    elif verdict == "long":
        cut = max(words - b["max"], 0)
        fixes.append((f"Cut about {cut} words" if cut else f"Fit it on {b['pages']} page{'s' if b['pages'] > 1 else ''}")
                     + ": shorten older roles to 1-2 bullets and drop duties without a result.")
    if summary and summary["words"] > SUMMARY_MAX:
        fixes.append(f"Shorten your summary from {summary['words']} to under {SUMMARY_MAX} words: role, years, top skills, one result.")
    if long_bullets:
        fixes.append(f"{len(long_bullets)} bullet{'s are' if len(long_bullets) > 1 else ' is'} over {BULLET_MAX} words: keep one idea per bullet.")
    if paragraphs:
        fixes.append(f"{len(paragraphs)} paragraph{'s are' if len(paragraphs) > 1 else ' is'} over {PARAGRAPH_MAX} words: break them into bullets.")

    return {
        "words": words, "est_pages": est_pages, "pdf_pages": pdf_pages, "level": level, "band": b,
        "verdict": verdict, "sections": secs, "summary_words": summary["words"] if summary else None,
        "long_bullets": long_bullets[:SHOW_LONG], "long_bullet_count": len(long_bullets),
        "paragraph_count": len(paragraphs), "fixes": fixes,
    }
