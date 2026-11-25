"""AI step 2 (on demand only): tailored resume points, cover letter, HR message."""
from __future__ import annotations

from .scorer import format_job


def build_writer_prompt(cfg: dict, resume: str) -> str:
    name = cfg["profile"].get("name") or "the candidate"
    return f"""You help {name} apply for jobs. You write in clear, simple, professional English.

<candidate_resume>
{resume}
</candidate_resume>

Hard rules:
- Never invent experience, skills, companies, numbers or degrees. Use only facts from the resume.
- If the job needs a skill the candidate lacks, do not claim it; you may mention willingness to learn.
- No cliches like "I am writing to express my interest" or "passionate team player"."""


TASK = """Prepare an application kit for this job.

<job>
{job}
</job>

Return Markdown with exactly these sections:

## 1. Resume tweaks
5-7 bullet points rewritten from the candidate's real experience, using the job's keywords where they truthfully apply. Then a one-line suggested resume summary.

## 2. Cover letter
Under 220 words. Specific to this company and role.

## 3. LinkedIn / email message to HR
Under 80 words.

## 4. Gaps and how to address them
Missing skills from the job, and one honest line for each on how to handle it in an interview."""


def write_application(llm, model: str, cfg: dict, resume: str, row) -> str:
    """Returns the application kit as Markdown. `llm` is a Claude or Gemini client."""
    text = llm.ask(
        model=model,
        system=build_writer_prompt(cfg, resume),
        user=TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
        effort="medium",
        max_tokens=16000,
    )
    score = row["score"] if row["score"] is not None else "not scored"
    header = "\n".join([
        f"# {row['title']} - {row['company']}",
        "",
        f"- Location: {row['location']}",
        f"- Apply: {row['url']}",
        f"- Match score: {score}",
        "",
        "---",
        "",
    ])
    return header + "\n" + text + "\n"
