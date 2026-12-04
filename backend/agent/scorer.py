"""AI step 1: score each job against the resume (0-100) with reasons."""
from __future__ import annotations

import logging
import re


log = logging.getLogger(__name__)

_JD_REQ_HEADING = re.compile(
    r"(?:^|\n)\s*(?:#+\s*)?(?:requirements?|qualifications?|what we(?:'re| are) looking for|"
    r"required skills?|must[- ]haves?|tech(?:nical)? stack|skills? required|responsibilities|"
    r"what you(?:'ll| will) do|who you are|key qualifications?)\b",
    re.I,
)


def smart_clip_description(desc: str, max_chars: int) -> str:
    """Keep the most useful parts of a long job post instead of blindly slicing off Requirements at the bottom."""
    text = (desc or "").strip()
    if len(text) <= max_chars:
        return text
    # Try to preserve the intro + the requirements/stack section if it starts past the midpoint.
    head_budget = int(max_chars * 0.48)
    tail_budget = max_chars - head_budget - 40
    m = _JD_REQ_HEADING.search(text, head_budget // 2)
    if m and m.start() > head_budget:
        req_slice = text[m.start() : m.start() + tail_budget].strip()
        return f"{text[:head_budget].rstrip()}\n\n[...middle trimmed...]\n\n{req_slice}\n[description shortened]"
    # Fallback: keep top 55% (role & duties) + bottom 45% (qualifications & stack).
    top = int(max_chars * 0.55)
    bot = max_chars - top - 35
    return f"{text[:top].rstrip()}\n\n[...middle trimmed...]\n\n{text[-bot:].lstrip()}"


def format_job(row, max_chars: int) -> str:
    desc = smart_clip_description(row["description"] or "", max_chars)
    return (
        f"Title: {row['title']}\nCompany: {row['company']}\nLocation: {row['location']}\n"
        f"Salary: {row['salary'] or 'not listed'}\n\nDescription:\n{desc}"
    )

SCORE_SCHEMA = {
    "type": "object",
    "properties": {
        "score": {"type": "integer", "description": "0-100 fit score"},
        "verdict": {"type": "string", "enum": ["strong", "good", "weak", "no"]},
        "matching_skills": {"type": "array", "items": {"type": "string"}},
        "missing_skills": {"type": "array", "items": {"type": "string"}},
        "reason": {"type": "string", "description": "1-2 sentence explanation"},
        "red_flags": {
            "type": "array", "items": {"type": "string"},
            "description": "Concrete signs this post may be a scam or not a real opening; empty if none",
        },
    },
    "required": ["score", "verdict", "matching_skills", "missing_skills", "reason", "red_flags"],
    "additionalProperties": False,
}


def build_system_prompt(cfg: dict, resume: str) -> str:
    p = cfg["profile"]
    exp = p.get("experience_years")
    sal = p.get("min_salary_lpa")
    experience = f"{exp} years" if exp not in (None, "") else "not stated by the candidate; judge from the resume"
    salary = f"{sal} LPA" if sal not in (None, "") else "not stated"
    return f"""You are a recruiter screening jobs for one candidate. Judge how well each job fits THIS candidate.

<candidate_resume>
{resume}
</candidate_resume>

<candidate_preferences>
Experience: {experience}
Minimum salary: {salary}
Preferred locations: {", ".join(cfg["search"].get("locations", []))}; remote ok: {cfg["search"].get("remote_ok")}
Notes: {p.get("notes", "")}
</candidate_preferences>

Scoring guide:
- 85-100 strong: most required skills match and experience level fits; candidate should apply.
- 65-84 good: solid fit with 1-2 gaps that are learnable or only nice-to-have.
- 40-64 weak: several required skills missing or experience level clearly off.
- 0-39 no: different field, far more seniority required, or a deal-breaker (location, visa, language).
Be honest and strict: an inflated score wastes the candidate's time.
List only skills the job actually asks for. Keep the reason short and specific.

red_flags: also check whether the post looks like fake hiring. Add a short phrase (max 12 words) for each
concrete sign you can point to in the text, for example: asks the applicant to pay any fee or deposit;
contact only via WhatsApp/Telegram or a personal email; asks for bank details, ID or OTP before an interview;
pay far above normal for the work with no skills needed; no real duties described; says it collects CVs for
future openings rather than one specific role. Do not flag a post just because it is short, informal or
from a small company. Most real posts have no red flags: return an empty list then."""


def score_job(llm, model: str, cfg: dict, system_prompt: str, row) -> dict:
    result = llm.ask(
        model=model,
        system=system_prompt,
        user=format_job(row, int(cfg["ai"]["max_description_chars"])),
        effort="low",  # a fit score doesn't need deep reasoning -> cheaper
        max_tokens=4000,
        schema=SCORE_SCHEMA,
    )
    result["score"] = max(0, min(100, int(result["score"])))
    flags = result.get("red_flags") or []
    result["red_flags"] = [str(f).strip()[:120] for f in flags if str(f).strip()][:5]
    return result
