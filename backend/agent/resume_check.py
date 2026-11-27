"""Base resume check. Tailoring can't rescue a weak master resume, so check the master first.

Two parts, both free:
  * checks()  plain-Python checks on the resume text (contact details, links, sections, numbers in bullets,
              length, first person). Instant, no AI, and only things text can actually show.
  * prompt()  a review prompt the user pastes into Gemini / ChatGPT / Claude, with their target roles and the
              skills real job posts asked for that the resume lacks (from their AI-scored jobs). The prompt
              forbids inventing numbers or experience: the assistant must ask instead.
"""
from __future__ import annotations

import re

from .interview import MAX_RESUME_CHARS, _clip

SECTIONS = {
    "experience": r"(work |professional )?experience|employment|work history",
    "skills": r"(technical )?skills|tech stack|technologies",
    "education": r"education|academics|qualifications?",
    "projects": r"projects?",
}
BULLET = re.compile(r"^\s*(?:[-•*▪●◦‣–]|\d+[.)])\s+(.+)$", re.M)
# A result-like number: 40%, 3x, ₹2L, $5k, 12 people... but not a year (2021) or a version (v18 / 3.11).
NUMBER = re.compile(r"\d+\s?%|\d+\s?[xX]\b|₹\s?\d|\$\s?\d|(?<![\w.])(?!(?:19|20)\d\d\b)\d+[kKmMlL+]?\b(?!\.\d)"
                    r"|\b\d+(?:\.\d+)?\s?(?:ms|s|secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?)\b")
WEAK_STARTS = re.compile(r"^(responsible for|worked on|helped|involved in|assisted|tasked with|duties included)\b", re.I)


def _item(key: str, ok: bool, text: str, fix: str = "") -> dict:
    return {"id": key, "ok": ok, "text": text, "fix": "" if ok else fix}


def checks(resume: str) -> dict:
    text = resume or ""
    low = text.lower()
    words = len(re.findall(r"\w+", text))
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    bullets = [m.group(1).strip() for m in BULLET.finditer(text)]
    if len(bullets) < 3:  # PDFs often lose bullet characters: fall back to sentence-like lines
        bullets = [ln for ln in lines if 40 <= len(ln) <= 300 and not ln.endswith(":")]
    with_numbers = [b for b in bullets if NUMBER.search(b)]
    weak = [b for b in bullets if WEAK_STARTS.search(b)]
    first_person = len(re.findall(r"\b(I|my|me)\b", text))
    found_sections = [k for k, rx in SECTIONS.items() if re.search(rf"^\s*({rx})\s*:?\s*$", low, re.M)]

    share = round(100 * len(with_numbers) / len(bullets)) if bullets else 0
    items = [
        _item("email", bool(re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", text)), "Email address",
              "Add your email at the top."),
        _item("phone", bool(re.search(r"(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}|\+\d[\d\s-]{8,}", text)), "Phone number",
              "Add a phone number recruiters can call (with +91)."),
        _item("linkedin", "linkedin.com/in/" in low, "LinkedIn profile link",
              "Add your LinkedIn URL (linkedin.com/in/...). Recruiters check it first."),
        _item("github", any(s in low for s in ("github.com/", "gitlab.com/", "portfolio", "behance.net", "dribbble.com")),
              "GitHub or portfolio link",
              "For tech roles, add GitHub or a portfolio so they can see your work."),
        _item("sections", len(found_sections) >= 3, f"Standard sections ({', '.join(found_sections) or 'none found'})",
              "Use plain headings like Experience, Skills, Projects, Education: ATS software looks for them."),
        _item("numbers", share >= 40, f"{share}% of bullet points have a number ({len(with_numbers)} of {len(bullets)})",
              "Add results with numbers (users, %, time saved, revenue, team size) to at least half your points."),
        _item("weak_starts", len(weak) <= 1, f"{len(weak)} points start with weak phrases like 'Responsible for'",
              "Start each point with a strong verb: Built, Led, Reduced, Shipped, Improved."),
        _item("length", 300 <= words <= 900, f"{words} words",
              "Aim for 1 page (about 400-700 words) under 5 years of experience, at most 2 pages after."
              if words > 900 else "It looks short: describe what you built and its impact."),
        _item("first_person", first_person <= 2, f"'I / my / me' used {first_person} times",
              "Drop 'I' and 'my': write 'Built X', not 'I built X'."),
    ]
    return {"items": items, "passed": sum(i["ok"] for i in items), "total": len(items),
            "examples": {"weak": weak[:3], "no_numbers": [b for b in bullets if b not in with_numbers][:3]}}


def prompt(resume: str, cfg: dict, missing_skills: list[str]) -> str:
    s = cfg.get("search", {})
    p = cfg.get("profile", {})
    roles = ", ".join(s.get("keywords", [])) or "the roles in my resume"
    cities = ", ".join(s.get("locations", [])) or "India"
    exp = p.get("experience_years")
    gaps = (", ".join(missing_skills[:10]) if missing_skills else "")
    demand = (f"\nSkills that real job posts I matched asked for, but my resume doesn't show: {gaps}.\n"
              "For each: if I may actually have it, ask me; never add it unless I confirm.\n") if gaps else ""
    return f"""You are a senior tech recruiter in India who has screened thousands of resumes and knows how ATS software reads them.
Review my resume for these target roles: {roles}. Location: {cities}.{f" Experience: {exp} years." if exp not in (None, "") else ""}
{demand}
Rules:
- Use ONLY facts written in my resume. Never invent numbers, tools, companies, titles or results.
- Where a number would help but isn't there, write [ASK: what number?] and ask me for it.
- Be direct and specific. No generic advice.

Give me:
1. A score out of 10 for: ATS readability, impact (results with numbers), relevance to the target roles, clarity. One line on why for each.
2. The 10 most important fixes, most important first, each with the exact line to change and the new wording.
3. Rewrite my weakest 5 bullet points (same facts, stronger verb and result; use [ASK] where a number is missing).
4. A 2-3 line summary at the top, written for the target roles.
5. Anything a recruiter in India would find missing or odd (gaps, notice period, unclear titles, too long or too short).
Then ask me the [ASK] questions one by one, and give me the final improved resume text after I answer.

<resume>
{_clip(resume, MAX_RESUME_CHARS)}
</resume>"""
