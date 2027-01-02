"""JD requirements and the candidate's evidence for each (tailoring step 1).

One AI call splits a job description into atomic requirements (skills, duties, years, domain, education), each
with a weight (must / nice) and the candidate's evidence from the resume. The code then checks that evidence
itself, so a number on screen never rests on the AI's word alone:

  found     the resume shows it: a real resume line is quoted, or one of its terms is in the resume (whole word)
  related   the resume shows something close ("React" for "Next.js"): worth asking
  unknown   nothing in the resume: we ASK, never assume "no" (a resume is only part of what someone has done)

Answers go into the user's skill bank (table skill_bank), so the next job doesn't ask again. The view merges the
two at read time (0 AI calls), so the match moves as the user answers:

  before   what this resume alone shows
  now      resume + skill bank answers
  max      if every open question were answered "yes" (only "no" answers and real gaps keep it under 100)
"""
from __future__ import annotations

import json
import re
from datetime import datetime

from . import skills
from .scorer import format_job

KINDS = ("skill", "duty", "experience", "domain", "education", "other")
WEIGHTS = {"must": 3, "nice": 1}
SOURCES = ("work", "freelance", "project", "course", "")
LEVELS = ("basic", "regular", "expert", "")
MAX_REQS = 25
DESC_CAP = 12000

_STR = {"type": "string"}


def _obj(**props) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


REQ_SCHEMA = _obj(
    role_title={"type": "string", "description": "The job's role title, as the job writes it"},
    required_years={"type": "string", "description": "Years of experience the job asks for, e.g. '3+ years'; empty if not stated"},
    resume_role={"type": "string", "description": "The role the candidate's resume is written for, e.g. 'HTML Developer'"},
    role_shift={
        "type": "string",
        "enum": ["same", "adjacent", "different"],
        "description": "same: resume targets this role; adjacent: close role (HTML dev -> Frontend dev); different: another field",
    },
    requirements={
        "type": "array",
        "description": f"Every distinct requirement of the job, most important first (at most {MAX_REQS})",
        "items": _obj(
            text={"type": "string", "description": "The requirement in the job's own words, at most ~12 words"},
            kind={"type": "string", "enum": list(KINDS)},
            weight={"type": "string", "enum": ["must", "nice"],
                    "description": "must: required / core duty; nice: preferred, bonus, 'good to have'"},
            terms={"type": "array", "items": _STR,
                   "description": "For a skill: 1-3 spellings of ONE skill as an ATS would search it (e.g. ['Next.js','NextJS']). "
                                  "Empty for duties, domain, education."},
            status={"type": "string", "enum": ["found", "related", "unknown"]},
            evidence={"type": "string",
                      "description": "found/related: ONE line copied word for word from <candidate_resume> that shows it; else empty"},
            related_to={"type": "string",
                        "description": "related: the candidate's close skill or experience (e.g. 'React'); else empty"},
            question={"type": "string",
                      "description": "related/unknown: a short, friendly yes/no question to the candidate, e.g. "
                                     "'Have you worked with Next.js (job, freelance or your own project)?'; empty for found"},
        ),
    },
)

SYSTEM = """You read job descriptions and resumes for a job-application assistant.

<candidate_resume>
{resume}
</candidate_resume>

Rules:
- A resume shows only part of what a person has done: it may have been written for another role. Never treat
  "not in the resume" as "the candidate can't do it": mark it "unknown" and ask.
- Evidence must be copied word for word from <candidate_resume>. Never invent or paraphrase evidence.
- Split combined asks into one requirement each ("React and TypeScript" -> two skill requirements).
- Skip company boilerplate (benefits, culture, equal-opportunity text)."""

TASK = """List the requirements of this job and the candidate's evidence for each.

<job>
{job}
</job>

- kind "skill": a tool, language, framework or practice (Next.js, Docker, CI/CD, unit testing, accessibility).
- kind "duty": something the person will do ("own frontend performance", "mentor juniors", "work with designers").
- kind "experience": years or seniority. kind "domain": industry (fintech, healthcare). kind "education": degree / certification.
- status "found" only when the resume clearly shows it; "related" when it shows something close; else "unknown"."""


# ------------------------------------------------------------------ text helpers
def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9+#]+", " ", (text or "").lower())).strip()


def _has_term(resume_norm: str, term: str, resume_skills: set[str] | None = None) -> bool:
    """Whole-word match: "Java" is not in "JavaScript", "React" is not in "reactive". A known skill also matches
    any of its spellings ("NextJS" for "Next.js"); short words ("Go", "R") only through the skills dictionary,
    which reads them in unambiguous forms only ("golang"), so "go to market" is not Go."""
    t = _norm(term)
    if not t:
        return False
    canon = _canonical(term)
    if resume_skills is not None and canon and canon in resume_skills:
        return True
    if len(t) <= 2:
        return False
    return re.search(rf"(?<![a-z0-9+#]){re.escape(t)}(?![a-z0-9+#])", resume_norm) is not None


def _canonical(term: str) -> str | None:
    """The skills dictionary's name for a term ("reactjs" -> "React"), when it is exactly one known skill."""
    found = skills.extract(term)
    return next(iter(found)) if len(found) == 1 else None


def skill_key(term: str) -> str:
    """Key for the skill bank: one key per skill however it is spelled."""
    c = _canonical(term)
    return (c or _norm(term)).lower()[:120]


def req_keys(req: dict) -> list[str]:
    """Bank keys a requirement answers to: its skill terms, else its own words."""
    if req.get("kind") == "skill" and req.get("terms"):
        return list(dict.fromkeys(skill_key(t) for t in req["terms"] if _norm(t)))
    return [f"{req.get('kind') or 'other'}:{_norm(req.get('text') or '')}"[:160]]


def _resume_lines(resume: str) -> list[str]:
    return [ln.strip(" -•*\t") for ln in (resume or "").splitlines() if len(_norm(ln)) >= 3]


def _line_with(lines: list[str], terms: list[str]) -> str:
    for ln in lines:
        n = _norm(ln)
        if any(_has_term(n, t, skills.extract(ln)) for t in terms):
            return ln
    return ""


def _verify_evidence(evidence: str, lines: list[str]) -> str:
    """The real resume line the AI quoted, or "" when it isn't in the resume (no made-up evidence)."""
    ev = _norm(evidence)
    if len(ev) < 4:
        return ""
    words = set(ev.split())
    best, best_overlap = "", 0.0
    for ln in lines:
        n = _norm(ln)
        if ev in n or (len(n) >= 12 and n in ev):
            return ln
        lw = set(n.split())
        if words and lw:
            overlap = len(words & lw) / len(words)
            if overlap > best_overlap:
                best, best_overlap = ln, overlap
    return best if best_overlap >= 0.8 and len(words) >= 4 else ""


# ------------------------------------------------------------------ AI step + checks
def extract(llm, model: str, cfg: dict, resume: str, row) -> dict:
    """One AI call, then clean() checks it against the resume."""
    max_chars = max(int(cfg["ai"]["max_description_chars"]), DESC_CAP)
    raw = llm.ask(
        model=model,
        system=SYSTEM.format(resume=resume),
        user=TASK.format(job=format_job(row, max_chars)),
        effort="medium",
        max_tokens=8000,
        schema=REQ_SCHEMA,
    )
    return clean(raw, resume, row)


def clean(data, resume: str, row=None) -> dict:
    """Validate the AI's list and re-check every status against the resume itself."""
    if not isinstance(data, dict):
        raise ValueError("Requirements must be an object")

    def s(v, n=300) -> str:
        return re.sub(r"\s+", " ", str(v or "")).strip()[:n]

    lines = _resume_lines(resume)
    resume_norm = _norm(resume)
    resume_skills = skills.extract(resume)
    out: list[dict] = []
    seen: set[str] = set()
    for item in (data.get("requirements") or []):
        if not isinstance(item, dict) or not s(item.get("text")):
            continue
        kind = item.get("kind") if item.get("kind") in KINDS else "other"
        terms = [s(t, 60) for t in (item.get("terms") or []) if s(t, 60)][:3] if kind == "skill" else []
        if kind == "skill" and not terms:
            terms = [s(item.get("text"), 60)]
        req = {
            "id": "",
            "text": s(item.get("text"), 160),
            "kind": kind,
            "weight": "must" if item.get("weight") != "nice" else "nice",
            "terms": terms,
            "status": item.get("status") if item.get("status") in ("found", "related", "unknown") else "unknown",
            "evidence": _verify_evidence(s(item.get("evidence"), 400), lines),
            "related_to": s(item.get("related_to"), 80),
            "question": s(item.get("question"), 240),
            "checked": "ai",
        }
        key = req_keys(req)[0]
        if key in seen:  # the same skill twice ("React", "React.js")
            continue
        seen.add(key)

        # The resume itself decides: a term in it is found, whatever the AI said.
        hit = [t for t in terms if _has_term(resume_norm, t, resume_skills)]
        if hit:
            req["status"], req["checked"] = "found", "resume"
            req["evidence"] = req["evidence"] or _line_with(lines, hit)
        elif req["status"] == "found" and not req["evidence"]:
            # The AI called it found but quoted nothing real: ask instead of claiming it.
            req["status"] = "related" if req["related_to"] else "unknown"
        if req["status"] != "found" and not req["question"]:
            req["question"] = f"Have you done this: {req['text']}?"
        if req["status"] == "found":
            req["question"] = ""
        out.append(req)
        if len(out) >= MAX_REQS:
            break

    _check_years(out, resume, row)
    for i, r in enumerate(out, 1):
        r["id"] = f"r{i}"
    shift = data.get("role_shift") if data.get("role_shift") in ("same", "adjacent", "different") else "same"
    return {
        "role_title": s(data.get("role_title"), 160),
        "required_years": s(data.get("required_years"), 60),
        "resume_role": s(data.get("resume_role"), 160),
        "role_shift": shift,
        "requirements": out,
        "created_at": datetime.now().isoformat(timespec="seconds"),
    }


def _check_years(reqs: list[dict], resume: str, row) -> None:
    """Years of experience from the resume's own dates, not the AI's guess."""
    if row is None:
        return
    try:
        want = skills.job_experience(row["title"] or "", row["description"] or "")
    except (KeyError, IndexError, TypeError):
        return
    have = skills.resume_years(resume)
    if not want or have is None:
        return
    for r in reqs:
        if r["kind"] != "experience":
            continue
        if have >= want[0]:
            r["status"], r["checked"], r["question"] = "found", "resume", ""
            r["evidence"] = r["evidence"] or f"About {have:g} years of work in your resume dates"
        elif r["status"] == "found":
            r["status"] = "unknown"
            r["question"] = (f"Your resume dates show about {have:g} years. Any other experience not listed "
                             "(freelance, internships, part-time)?")


# ------------------------------------------------------------------ skill bank + the view
def bank_index(bank_rows) -> dict[str, dict]:
    return {str(r["skill_key"]): dict(r) for r in (bank_rows or [])}


def view(doc: dict, bank_rows=()) -> dict:
    """The requirements with skill-bank answers applied, the three match numbers and the open questions."""
    bank = bank_index(bank_rows)
    reqs: list[dict] = []
    totals = {"before": 0.0, "now": 0.0, "max": 0.0}
    weight_sum = 0
    for r in (doc.get("requirements") or []):
        item = dict(r)
        answer = next((bank[k] for k in req_keys(r) if k in bank), None)
        if r.get("status") == "found":
            state = "found"
        elif answer is not None:
            state = "confirmed" if int(answer.get("has") or 0) else "no"
        else:
            state = "ask"
        item["state"] = state
        item["answer"] = (
            {k: answer.get(k) for k in ("id", "has", "source", "place", "level", "detail")} if answer else None
        )
        w = WEIGHTS.get(r.get("weight"), 1)
        weight_sum += w
        resume_pts = 1.0 if r.get("status") == "found" else 0.5 if r.get("status") == "related" else 0.0
        now_pts = 1.0 if state in ("found", "confirmed") else 0.0 if state == "no" else resume_pts
        max_pts = 0.0 if state == "no" else 1.0
        totals["before"] += w * resume_pts
        totals["now"] += w * now_pts
        totals["max"] += w * max_pts
        reqs.append(item)

    def pct(v: float) -> int | None:
        return round(100 * v / weight_sum) if weight_sum else None

    order = {"must": 0, "nice": 1}
    questions = sorted((r for r in reqs if r["state"] == "ask"),
                       key=lambda r: (order.get(r.get("weight"), 1), r.get("status") != "related"))
    shift = doc.get("role_shift") or "same"
    return {
        "role_title": doc.get("role_title") or "",
        "required_years": doc.get("required_years") or "",
        "resume_role": doc.get("resume_role") or "",
        "role_shift": shift,
        # A resume written for another role misses most of this job: show one checklist, not 15 questions.
        "checklist_mode": shift == "different" or (shift == "adjacent" and len(questions) >= 4) or len(questions) >= 8,
        "requirements": reqs,
        "questions": [r["id"] for r in questions],
        "match": {"before": pct(totals["before"]), "now": pct(totals["now"]), "max": pct(totals["max"])},
        "counts": {s: sum(1 for r in reqs if r["state"] == s) for s in ("found", "confirmed", "ask", "no")},
        "created_at": doc.get("created_at") or "",
    }


def clean_answer(a: dict) -> dict:
    """One answer from the user: has it (and where / how well / what they did) or never."""
    def s(v, n) -> str:
        return re.sub(r"\s+", " ", str(v or "")).strip()[:n]

    has = bool(a.get("has"))
    return {
        "has": 1 if has else 0,
        "source": (a.get("source") if a.get("source") in SOURCES else "") if has else "",
        "place": s(a.get("place"), 120) if has else "",
        "level": (a.get("level") if a.get("level") in LEVELS else "") if has else "",
        "detail": s(a.get("detail"), 400) if has else "",
    }


_SOURCE_LABEL = {"work": "at work", "freelance": "freelance", "project": "own project", "course": "course"}


def _named_in_job(row, bank: dict[str, dict]) -> list[dict]:
    """Bank skills this job asks for, by its own words or the scorer's missing list: a job without a requirements
    report still gets what the user said before their resume was written."""
    if row is None:
        return []
    text = f"{row['title'] or ''}\n{row['description'] or ''}"
    norm, found = _norm(text), skills.extract(text)
    try:
        missing = {skill_key(str(x)) for x in json.loads(row["missing"] or "[]")}
    except (TypeError, ValueError):
        missing = set()
    return [{"kind": "skill", "text": a["label"], "terms": [a["label"]]} for k, a in bank.items()
            if a.get("kind") == "skill" and int(a.get("has") or 0) and (k in missing or _has_term(norm, a["label"], found))]


def facts_text(confirmations: dict | None) -> str:
    """The same answers as plain lines, for the letter and the email."""
    c = confirmations or {}
    return "\n".join([f"- {x['skill']}" + (f": {x['context']}" if x.get("context") else "") for x in c.get("confirmed_skills") or []]
                     + [f"- {x['label']}: {x['answer']}" for x in c.get("experience_notes") or []])


def confirmations_from_bank(doc: dict | None, bank_rows, row=None) -> dict | None:
    """The user's "yes" answers that fit this job, as tailoring confirmations (writer._format_confirmations).
    "Used a little" stays in Skills; work and freelance go into Experience bullets, own projects into Projects.
    None when nothing applies."""
    bank = bank_index(bank_rows)
    skills_out: list[dict] = []
    notes: list[dict] = []
    asked = list((doc or {}).get("requirements") or [])
    known = {k for r in asked for k in req_keys(r)}
    asked += [r for r in _named_in_job(row, bank) if known.isdisjoint(req_keys(r))]
    for r in asked:
        if r.get("status") == "found":
            continue
        a = next((bank[k] for k in req_keys(r) if k in bank), None)
        if not a or not int(a.get("has") or 0):
            continue
        src, place, level, detail = (str(a.get(k) or "").strip() for k in ("source", "place", "level", "detail"))
        context = "; ".join(x for x in (
            " ".join(x for x in (_SOURCE_LABEL.get(src, ""), f"({place})" if place else "") if x),
            {"basic": "used a little", "regular": "uses it regularly", "expert": "expert"}.get(level, ""),
            detail,
        ) if x)
        if r.get("kind") == "skill":
            # no place told = only the Skills list: a line under the wrong job would be made up
            placement = ("skills_only" if level == "basic" or src == "course" or not (src or place)
                         else "project" if src == "project" else "experience")
            label = (r.get("terms") or [r.get("text")])[0]
            skills_out.append({"skill": label, "placement": placement, "target": place, "context": context})
        else:
            notes.append({"label": r.get("text") or "Confirmed", "answer": context or "Yes, confirmed by the candidate"})
    if not skills_out and not notes:
        return None
    return {"confirmed_skills": skills_out, "experience_notes": notes}
