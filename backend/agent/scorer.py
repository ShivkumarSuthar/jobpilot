"""AI step 1: score each job against the resume (0-100) with reasons."""
from __future__ import annotations

import logging


log = logging.getLogger(__name__)

SCORE_SCHEMA = {
    "type": "object",
    "properties": {
        "score": {"type": "integer", "description": "0-100 fit score"},
        "verdict": {"type": "string", "enum": ["strong", "good", "weak", "no"]},
        "matching_skills": {"type": "array", "items": {"type": "string"}},
        "missing_skills": {"type": "array", "items": {"type": "string"}},
        "reason": {"type": "string", "description": "1-2 sentence explanation"},
    },
    "required": ["score", "verdict", "matching_skills", "missing_skills", "reason"],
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
List only skills the job actually asks for. Keep the reason short and specific."""


def format_job(row, max_chars: int) -> str:
    desc = row["description"] or ""
    if len(desc) > max_chars:
        desc = desc[:max_chars] + "\n[description shortened]"
    return (
        f"Title: {row['title']}\nCompany: {row['company']}\nLocation: {row['location']}\n"
        f"Salary: {row['salary'] or 'not listed'}\n\nDescription:\n{desc}"
    )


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
    return result
