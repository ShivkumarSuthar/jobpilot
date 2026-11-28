"""Interview preparation prompts. No AI runs here (cost: zero).

We build ready-made prompts with the job and the candidate's resume inside; the user pastes them into
Gemini / ChatGPT / Claude themselves. The prompts tell the assistant to use only facts from the resume
and to present predicted questions as predictions, never as the company's real questions.
"""
from __future__ import annotations

import re

from .people import display_company

MAX_JOB_CHARS = 6000
MAX_RESUME_CHARS = 9000
ROUNDS = {
    "mixed": "a mixed round: technical questions on the skills in the job post, questions about my resume, "
             "and HR / behavioural questions",
    "technical": "a technical round on the skills, tools and responsibilities in the job post, "
                 "including at least one design / problem-solving question suited to the seniority",
    "hr": "an HR / behavioural round (motivation, teamwork, conflict, failure, strengths, salary "
          "expectations, why this company)",
}


def _clip(text: str, limit: int) -> str:
    text = re.sub(r"\n{3,}", "\n\n", (text or "").strip())
    return text if len(text) <= limit else text[:limit].rsplit(" ", 1)[0] + "\n[shortened]"


def _job_block(row) -> str:
    parts = [f"Title: {row['title']}", f"Company: {display_company(row['company'])}"]
    if row["location"]:
        parts.append(f"Location: {row['location']}")
    if row["salary"]:
        parts.append(f"Salary: {row['salary']}")
    parts.append(f"Job post link: {row['url']}" if row["url"] else "")
    parts.append(f"\nDescription:\n{_clip(row['description'], MAX_JOB_CHARS) or '(no description available)'}")
    return "<job>\n" + "\n".join(p for p in parts if p) + "\n</job>"


def _resume_block(resume: str) -> str:
    return f"<my_resume>\n{_clip(resume, MAX_RESUME_CHARS)}\n</my_resume>"


def prep_prompt(row, resume: str) -> str:
    title = row["title"]
    return f"""You are an experienced interviewer and career coach for {title} roles. I have an interview for the job below. Prepare me using ONLY the job post and my resume.

{_job_block(row)}

{_resume_block(resume)}

Give me:

1. LIKELY QUESTIONS (15 in total): 6 technical questions on the skills and responsibilities in the job post, 5 about my own resume and projects, 4 HR / behavioural questions. For each question:
   - The question.
   - Why it is likely: quote the line from the job post or my resume it comes from, or write "common for this role".
   - What the interviewer is checking.
   - An answer outline in STAR form (Situation, Task, Action, Result) using only facts from my resume. If my resume has no matching fact, say so and suggest how to answer honestly.

2. MY WEAK SPOTS: skills the job asks for that my resume does not show. For each: how to answer honestly if asked, and what to revise in 1-2 days (specific topics).

3. FIVE GOOD QUESTIONS I can ask the interviewer for this role.

4. COMPANY RESEARCH CHECKLIST: what to look up about {display_company(row['company'])} before the interview.

Rules:
- Never invent experience, numbers, employers or skills I don't have.
- These are predictions based on the job post. Do not present them as questions this company is known to ask.
- Use clear headings and numbered lists."""


def mock_prompt(row, resume: str, round_type: str = "mixed", questions: int = 8) -> str:
    round_desc = ROUNDS.get(round_type, ROUNDS["mixed"])
    company = display_company(row["company"])
    return f"""Let's do a realistic mock interview. You are the interviewer at {company} for the job below. This is {round_desc}.

{_job_block(row)}

{_resume_block(resume)}

How the interview works:
- Ask exactly ONE question at a time, then stop and wait for my answer. Never answer for me.
- {questions} questions in total, starting easy and getting harder. Base them on the job post and my resume. Like a real interviewer, you may ask one short follow-up on an answer.
- After each of my answers, give short feedback before the next question:
  Score: x/10
  Good: what worked
  Missing: what a strong answer would add
  Better answer: max 120 words, using only facts from my resume (if the needed fact isn't in my resume, say what I would need instead of inventing it)
- If I type "skip", move to the next question. If I type "end", stop and give the final report.
- After the last question, give a FINAL REPORT: overall score out of 10, my 3 strengths, my top 3 areas to improve, and what to practise before the real interview.

Start now: introduce yourself in one line as the interviewer and ask question 1."""


def experiences_prompt(row) -> str:
    company = display_company(row["company"])
    return f"""Search the web for real interview experiences that candidates have shared for the "{row['title']}" role (or very similar roles) at {company}. Look at sources such as Glassdoor, AmbitionBox, LeetCode Discuss, GeeksforGeeks, Reddit and Blind.

Report:
1. The interview process: rounds, their order, and roughly how long it took.
2. Questions candidates reported, grouped by round.
3. Difficulty and tips candidates gave.

Rules:
- Only include what you actually found. Give a source link for every item, and the date of the report if shown.
- Prefer reports from the last 2 years.
- If you can't find reports for this company and role, say so clearly. Do not guess or invent questions."""


def prompts(row, resume: str | None, round_type: str, questions: int) -> dict:
    return {
        "has_resume": bool(resume),
        "prep": prep_prompt(row, resume) if resume else None,
        "mock": mock_prompt(row, resume, round_type, questions) if resume else None,
        "experiences": experiences_prompt(row),
    }


# ================================================================== native in-app AI interview coach & mock simulator
_STR = {"type": "string"}
_INT = {"type": "integer"}
_BOOL = {"type": "boolean"}
_STRS = {"type": "array", "items": _STR}


def _obj(**props) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


PREP_PACK_SCHEMA = _obj(
    questions={
        "type": "array",
        "items": _obj(
            category=_STR,
            question=_STR,
            why_likely=_STR,
            what_they_test=_STR,
            star_outline=_STR,
        ),
    },
    weak_spots={
        "type": "array",
        "items": _obj(topic=_STR, honest_angle=_STR, study_plan=_STR),
    },
    questions_to_ask=_STRS,
    research_checklist=_STRS,
)

MOCK_STEP_SCHEMA = _obj(
    has_feedback=_BOOL,
    score=_INT,
    good=_STR,
    missing=_STR,
    better_answer=_STR,
    next_question=_STR,
    finished=_BOOL,
    overall_score=_INT,
    summary=_STR,
    strengths=_STRS,
    improvements=_STRS,
    practice_plan=_STR,
)


def generate_prep_pack(llm, model: str, row, resume: str) -> dict:
    """Generate a structured, job-tailored interview prep pack in-app."""
    company = display_company(row["company"])
    system = (
        f"You are an experienced interviewer and career coach for {row['title']} roles. "
        "Base everything strictly on the job post and the candidate's real resume. "
        "Never invent experience, numbers, employers, or skills not in the resume. "
        "Present predicted questions clearly as likely predictions, not guaranteed company questions."
    )
    user = (
        f"{_job_block(row)}\n\n{_resume_block(resume)}\n\n"
        "Generate:\n"
        "- 9 likely questions (3 technical, 3 resume/projects, 3 behavioral). "
        "Set category to 'technical', 'resume', or 'behavioral'. For each: the question, why_likely, "
        "what_they_test, and star_outline grounded strictly in facts from the resume (or what honest gap to mention).\n"
        "- 3-4 weak_spots: skills the job asks for that the resume lacks, with honest_angle and a 1-2 day study_plan.\n"
        "- 5 thoughtful questions_to_ask the interviewer.\n"
        f"- 4 research_checklist items to check about {company} before the interview."
    )
    raw = llm.ask(model=model, system=system, user=user, effort="medium", max_tokens=8000, schema=PREP_PACK_SCHEMA)
    if not isinstance(raw, dict):
        raise ValueError("Expected object from interview prep")
    qs = [
        {
            "category": str(q.get("category") or "technical").strip().lower()[:20],
            "question": str(q.get("question") or "").strip()[:600],
            "why_likely": str(q.get("why_likely") or "").strip()[:500],
            "what_they_test": str(q.get("what_they_test") or "").strip()[:400],
            "star_outline": str(q.get("star_outline") or "").strip()[:1200],
        }
        for q in (raw.get("questions") or [])[:15]
        if isinstance(q, dict) and str(q.get("question") or "").strip()
    ]
    weak = [
        {
            "topic": str(w.get("topic") or "").strip()[:200],
            "honest_angle": str(w.get("honest_angle") or "").strip()[:500],
            "study_plan": str(w.get("study_plan") or "").strip()[:500],
        }
        for w in (raw.get("weak_spots") or [])[:8]
        if isinstance(w, dict) and str(w.get("topic") or "").strip()
    ]
    return {
        "questions": qs,
        "weak_spots": weak,
        "questions_to_ask": [str(x).strip()[:400] for x in (raw.get("questions_to_ask") or [])[:8] if str(x).strip()],
        "research_checklist": [str(x).strip()[:400] for x in (raw.get("research_checklist") or [])[:8] if str(x).strip()],
    }


def run_mock_step(
    llm,
    model: str,
    row,
    resume: str,
    *,
    round_type: str = "mixed",
    total_questions: int = 5,
    history: list[dict] | None = None,
    action: str = "start",
    user_answer: str = "",
) -> dict:
    """Advance an interactive mock interview by one step (start, answer, skip, or finish)."""
    company = display_company(row["company"])
    round_desc = ROUNDS.get(round_type, ROUNDS["mixed"])
    hist = (history or [])[-15:]
    answered = len(hist)
    done_now = action == "finish" or (action in ("answer", "skip") and answered + 1 >= total_questions)

    transcript_lines = []
    for idx, turn in enumerate(hist, 1):
        q = str(turn.get("question") or "").strip()
        a = str(turn.get("answer") or "").strip() or "(skipped)"
        transcript_lines.append(f"Q{idx}: {q}\nCandidate: {a}")
    transcript = "\n\n".join(transcript_lines) or "(No questions asked yet.)"

    system = (
        f"You are conducting a realistic live mock interview at {company} for the {row['title']} role ({round_desc}). "
        "Use ONLY facts from the candidate's resume when suggesting better answers — never invent projects, numbers, or employers."
    )

    if action == "start":
        instruction = (
            f"Ask Question 1 of {total_questions} (warm, clear opening question suited to this round). "
            "Set has_feedback=false, score=0, good='', missing='', better_answer='', "
            "finished=false, overall_score=0, summary='', strengths=[], improvements=[], practice_plan=''."
        )
    elif action in ("answer", "skip"):
        last_q = hist[-1].get("question", "") if hist else ""
        ans_text = "(Candidate skipped this question)" if action == "skip" else user_answer.strip()
        next_num = answered + 1
        eval_part = (
            f"Latest question (Q{answered}): {last_q}\n"
            f"Candidate's latest response: {ans_text}\n\n"
            "Evaluate the candidate's latest response with has_feedback=true, score (1-10, 0 if skipped), "
            "good (what worked), missing (what a strong answer adds), and better_answer (max 120 words using only true resume facts)."
        )
        if done_now:
            instruction = (
                f"{eval_part}\n\nThis was the final question. Set finished=true, next_question='', "
                "and provide overall_score (1-10), summary, 3 strengths, 3 improvements, and a concise practice_plan."
            )
        else:
            instruction = (
                f"{eval_part}\n\nNow ask Question {next_num} of {total_questions} (progressively deeper, not repeating prior questions). "
                "Set finished=false, overall_score=0, summary='', strengths=[], improvements=[], practice_plan=''."
            )
    else:
        instruction = (
            "The candidate ended the mock interview early. Set has_feedback=false, score=0, good='', missing='', better_answer='', "
            "next_question='', finished=true, and provide overall_score (1-10), summary, strengths, improvements, and practice_plan "
            "based on the transcript so far."
        )

    user = f"{_job_block(row)}\n\n{_resume_block(resume)}\n\n<transcript>\n{transcript}\n</transcript>\n\n{instruction}"
    raw = llm.ask(model=model, system=system, user=user, effort="medium", max_tokens=4000, schema=MOCK_STEP_SCHEMA)
    if not isinstance(raw, dict):
        raise ValueError("Expected object from mock interview")

    feedback = None
    if raw.get("has_feedback"):
        feedback = {
            "score": max(0, min(10, int(raw.get("score") or 0))),
            "good": str(raw.get("good") or "").strip()[:800],
            "missing": str(raw.get("missing") or "").strip()[:800],
            "better_answer": str(raw.get("better_answer") or "").strip()[:1200],
        }
    final_report = None
    if raw.get("finished"):
        final_report = {
            "overall_score": max(0, min(10, int(raw.get("overall_score") or 0))),
            "summary": str(raw.get("summary") or "").strip()[:1000],
            "strengths": [str(x).strip()[:300] for x in (raw.get("strengths") or [])[:5] if str(x).strip()],
            "improvements": [str(x).strip()[:300] for x in (raw.get("improvements") or [])[:5] if str(x).strip()],
            "practice_plan": str(raw.get("practice_plan") or "").strip()[:1000],
        }
    return {
        "feedback": feedback,
        "next_question": str(raw.get("next_question") or "").strip()[:800] or None,
        "finished": bool(raw.get("finished")),
        "final_report": final_report,
    }
