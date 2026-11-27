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
