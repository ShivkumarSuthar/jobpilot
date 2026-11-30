"""AI step 2 (on demand only): tailored resume points, cover letter, HR message."""
from __future__ import annotations

import re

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


# ================================================================== full tailored resume (on demand)
_STR = {"type": "string"}
_STRS = {"type": "array", "items": _STR}


def _obj(**props) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


RESUME_SCHEMA = _obj(
    name=_STR,
    headline={"type": "string", "description": "Target role line, e.g. 'Frontend Developer - React, TypeScript'"},
    contact=_obj(email=_STR, phone=_STR, location=_STR, links=_STRS),
    summary={"type": "string", "description": "2-3 sentences aimed at this job, only true facts"},
    skills={"type": "array", "items": _obj(group=_STR, items=_STRS),
            "description": "Grouped skills, the job's most relevant ones first. Only skills in the resume."},
    experience={"type": "array", "items": _obj(title=_STR, company=_STR, location=_STR, start=_STR, end=_STR,
                                                bullets=_STRS)},
    projects={"type": "array", "items": _obj(name=_STR, link=_STR, tech=_STRS, bullets=_STRS)},
    education={"type": "array", "items": _obj(degree=_STR, school=_STR, year=_STR, details=_STR)},
    certifications=_STRS,
    other_sections={"type": "array", "items": _obj(title=_STR, items=_STRS),
                    "description": "Any other resume sections worth keeping (awards, languages...)"},
    notes=_obj(
        keywords_used={"type": "array", "items": _STR,
                       "description": "Job keywords worked in because the resume truly supports them"},
        not_claimed={"type": "array", "items": _STR,
                     "description": "Things the job asks for that the resume does not show (left out on purpose)"},
        changes={"type": "string", "description": "1-3 sentences: what was reordered or reworded"},
    ),
)

TAILOR_TASK = """Rewrite the candidate's resume so it is tailored to this job.

<job>
{job}
</job>

Rules:
- Use ONLY facts from the candidate's resume: same employers, titles, dates, degrees, projects and numbers.
  Never invent experience, skills, tools, metrics, certifications or contact details.
- Tailor by choosing, ordering and wording: lead with the experience, projects and skills that match this job,
  reword bullet points with the job's terminology where the resume truly supports it, and drop or shorten
  what is irrelevant. Keep every job in the work history (shorten old or unrelated ones instead of removing them).
- Bullets start with a strong verb, are one line or two at most, and keep the original numbers exactly.
- Keep it to what fits on 1-2 pages. Leave a field as an empty string or empty list when the resume has nothing for it.
- In notes.not_claimed, list what the job wants that the resume does not show, so the candidate knows."""


def tailor_resume(llm, model: str, cfg: dict, resume: str, row) -> dict:
    """A complete resume tailored to one job, as structured data (rendered and edited in the web app)."""
    return llm.ask(
        model=model,
        system=build_writer_prompt(cfg, resume),
        user=TAILOR_TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
        effort="medium",
        max_tokens=16000,
        schema=RESUME_SCHEMA,
    )


def clean_resume(data) -> dict:
    """Validate a tailored resume (from the AI or edited by the user) into the expected shape."""
    def s(v, n=2000):
        return str(v or "").strip()[:n]

    def lst(v, n=60):
        return [s(x, 600) for x in (v if isinstance(v, list) else []) if str(x or "").strip()][:n]

    def objs(v, fields, lists=()):
        out = []
        for o in (v if isinstance(v, list) else [])[:40]:
            if isinstance(o, dict):
                out.append({**{f: s(o.get(f)) for f in fields}, **{f: lst(o.get(f)) for f in lists}})
        return out

    if not isinstance(data, dict):
        raise ValueError("Resume must be an object")
    c = data.get("contact") if isinstance(data.get("contact"), dict) else {}
    n = data.get("notes") if isinstance(data.get("notes"), dict) else {}
    return {
        "name": s(data.get("name"), 120),
        "headline": s(data.get("headline"), 200),
        "contact": {"email": s(c.get("email"), 200), "phone": s(c.get("phone"), 60),
                    "location": s(c.get("location"), 120), "links": lst(c.get("links"), 8)},
        "summary": s(data.get("summary"), 1500),
        "skills": objs(data.get("skills"), ["group"], ["items"]),
        "experience": objs(data.get("experience"), ["title", "company", "location", "start", "end"], ["bullets"]),
        "projects": objs(data.get("projects"), ["name", "link"], ["tech", "bullets"]),
        "education": objs(data.get("education"), ["degree", "school", "year", "details"]),
        "certifications": lst(data.get("certifications"), 30),
        "other_sections": objs(data.get("other_sections"), ["title"], ["items"]),
        "notes": {"keywords_used": lst(n.get("keywords_used"), 40), "not_claimed": lst(n.get("not_claimed"), 40),
                  "changes": s(n.get("changes"), 1000)},
    }


# ================================================================== cover letter + email to HR (on demand)
COVER_TASK = """Write a cover letter for this job.

<job>
{job}
</job>

- 200-280 words, plain text, no Markdown.
- Start with "Dear Hiring Manager," (or the hiring team of the company), end with "Sincerely," and the
  candidate's name from the resume on the next line.
- Paragraph 1: the role and one specific reason this company/role fits. Paragraph 2-3: two or three
  concrete achievements from the resume that match the job's needs. Last paragraph: short, confident close.
- Only facts from the resume. Specific to this company and role, not generic."""

EMAIL_SCHEMA = {
    "type": "object",
    "properties": {
        "subject": {"type": "string", "description": "Email subject line, under 80 characters"},
        "body": {"type": "string", "description": "Plain-text email body"},
    },
    "required": ["subject", "body"],
    "additionalProperties": False,
}

EMAIL_TASK = """Write a short email to the recruiter / HR for this job, sent together with the resume.

<job>
{job}
</job>

- Subject: role name + candidate name, e.g. "Application: Frontend Developer - Asha Sharma".
- Body: 90-140 words, plain text. Greeting ("Hi Hiring Team,"), why the candidate fits in 2-3 sentences
  with one concrete fact from the resume, mention the resume is attached, a polite call to action,
  and a sign-off with the candidate's name (and phone/email if the resume has them).
- Only facts from the resume."""


def write_cover_letter(llm, model: str, cfg: dict, resume: str, row) -> str:
    return llm.ask(
        model=model, system=build_writer_prompt(cfg, resume), effort="medium", max_tokens=8000,
        user=COVER_TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
    ).strip()


def write_hr_email(llm, model: str, cfg: dict, resume: str, row) -> dict:
    out = llm.ask(
        model=model, system=build_writer_prompt(cfg, resume), effort="medium", max_tokens=8000,
        user=EMAIL_TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
        schema=EMAIL_SCHEMA,
    )
    return clean_email(out)


def clean_email(data) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Email must be an object")
    return {"subject": str(data.get("subject") or "").strip()[:300],
            "body": str(data.get("body") or "").strip()[:10000]}


# ================================================================== LinkedIn connection note (on demand)
NOTE_LIMIT = 300  # LinkedIn's limit for a connection-request note

NOTE_TASK = """Write a LinkedIn connection-request note from the candidate to {who} about this job.

<job>
{job}
</job>

- At most 280 characters (LinkedIn allows 300). Plain text, no emoji, no hashtags, no links.
- Greet the person by first name if given ("Hi Priya,"), otherwise "Hi,".
- Name the role, give ONE concrete reason the candidate fits (a fact from the resume), and ask politely
  if they'd be open to a quick look at the profile / to connect. No begging, no "Dear Sir/Madam".
- Only facts from the resume. Return only the note text."""


def write_connection_note(llm, model: str, cfg: dict, resume: str, row, name: str = "", headline: str = "") -> str:
    who = f"{name} ({headline})" if name and headline else (name or "a recruiter at the company")
    text = llm.ask(
        model=model, system=build_writer_prompt(cfg, resume), effort="low", max_tokens=2000,
        user=NOTE_TASK.format(who=who, job=format_job(row, int(cfg["ai"]["max_description_chars"]))),
    )
    return clean_note(text)


def clean_note(text) -> str:
    """Plain text within LinkedIn's limit; cut at a sentence/word end, never mid-word."""
    t = re.sub(r"\s+", " ", str(text or "")).strip().strip('"').strip()
    if len(t) <= NOTE_LIMIT:
        return t
    cut = t[:NOTE_LIMIT]
    end = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "))
    return cut[:end + 1] if end > 150 else cut[:cut.rfind(" ")].rstrip(",;:") + "…"


# ================================================================== answers for application-form questions (on demand)
FORM_ANSWERS_SCHEMA = {
    "type": "object",
    "properties": {
        "answers": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "ref": {"type": "string", "description": "The question's ref, exactly as given"},
                    "answer": {"type": "string", "description": "The answer, or an empty string to leave it to the candidate"},
                },
                "required": ["ref", "answer"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["answers"],
    "additionalProperties": False,
}

FORM_ANSWERS_TASK = """The candidate is filling in the application form for this job. Write their answers to the
questions below, in the first person, as the candidate.

<job>
{job}
</job>

<candidate_details>
{details}
</candidate_details>

<questions>
{questions}
</questions>

Rules:
- Use only facts from the resume and the candidate details. Never invent experience, numbers, employers or skills.
- Make each answer specific to this company and role, using the job post. Plain text, no Markdown, no greeting.
- Keep each answer within its max_chars. Short-answer questions get one or two sentences.
- If answering needs a fact you don't have (salary, visa or work permit, availability or joining date, willingness
  to relocate or work shifts, personal details, references, yes/no eligibility), return an empty answer: the
  candidate answers it.
- Return every ref once."""


def write_form_answers(llm, model: str, cfg: dict, resume: str, row, details: dict, questions: list[dict]) -> dict:
    """{ref: answer} for open questions on an application form. Empty answers mean "the candidate answers this"."""
    qs = "\n".join(
        f'<question ref="{q["ref"]}" max_chars="{q["max_chars"]}">{q["question"]}</question>' for q in questions)
    info = "\n".join(f"{k}: {v}" for k, v in details.items() if v not in ("", None))
    out = llm.ask(
        model=model, system=build_writer_prompt(cfg, resume), effort="medium", max_tokens=8000,
        user=FORM_ANSWERS_TASK.format(job=format_job(row, int(cfg["ai"]["max_description_chars"])),
                                      details=info or "(none)", questions=qs),
        schema=FORM_ANSWERS_SCHEMA,
    )
    if not isinstance(out, dict) or not isinstance(out.get("answers"), list):
        raise ValueError("Form answers must be an object with answers")
    limits = {q["ref"]: q["max_chars"] for q in questions}
    answers = {}
    for a in out["answers"]:
        if isinstance(a, dict) and a.get("ref") in limits:
            text = re.sub(r"\s+\n", "\n", str(a.get("answer") or "")).strip()
            answers[a["ref"]] = text[: limits[a["ref"]]].rstrip()
    return answers
