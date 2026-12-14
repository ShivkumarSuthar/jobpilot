"""LinkedIn / Naukri profile checker (free tool page /linkedin-profile-checker).

The visitor pastes their headline, About (LinkedIn) or Profile Summary (Naukri) and skills, and may pick a target
role. Plain-Python checks, no AI: what recruiters search and skim (a role and skills in the headline, an opening
that says who you are, results with numbers, enough skills) plus, when a role is picked and the job pool has
enough posts for it, which skills recent Indian job posts for that role ask for that the profile never mentions.

Nothing is fetched from LinkedIn or Naukri: we only read what the visitor pastes.

Scored by PROFILE-RULES.md (repo root): each check has a weight and a gate (found -> clicked -> shortlisted ->
trusted), so being findable counts more than polish; the score is the weighted share passed.
"""
from __future__ import annotations

import re
from typing import Any

from . import seo_jobs, skills as S
from .resume_check import NUMBER

PLATFORMS = ("linkedin", "naukri")
LINKEDIN_HEADLINE_MAX = 220     # LinkedIn's own limits
LINKEDIN_ABOUT_MAX = 2600
TOP_ROLE_SKILLS = 10            # compare against the role's 10 most asked-for skills
ROLE_SKILLS_OK = 0.6            # ... and pass when the profile mentions at least 60% of them

# A headline that names a job, not just a status ("Student at X", "Looking for opportunities").
_ROLE_WORD = re.compile(
    r"(?<![a-z])(developer|engineer|analyst|designer|manager|scientist|architect|consultant|specialist|executive|"
    r"lead|programmer|tester|sdet|devops|sre|administrator|admin|accountant|recruiter|marketer|writer|associate|"
    r"officer|coordinator|strategist|intern|full[- ]?stack|front[- ]?end|back[- ]?end)(?![a-z])", re.I)
_JOB_HUNT = re.compile(r"looking for (a )?(job|work|opportunit|role|position|openings?)|seeking (a )?(job|opportunit|role|"
                       r"position)|open to work|job seeker|in search of|searching for (a )?(job|opportunit)|unemployed", re.I)
BUZZWORDS = ("hardworking", "hard working", "hard-working", "passionate", "team player", "go-getter", "self-motivated",
             "self motivated", "result-oriented", "result oriented", "results-driven", "results driven", "dynamic",
             "dedicated", "highly motivated", "detail-oriented", "detail oriented", "quick learner", "out of the box",
             "synergy", "goal-oriented", "goal oriented")
_BUZZ = re.compile(r"(?<![a-z])(" + "|".join(re.escape(b) for b in BUZZWORDS) + r")(?![a-z])", re.I)
_REACH = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|\b(reach (me|out)|contact me|connect with me|let'?s connect|dm me|"
                    r"message me|feel free to|get in touch|write to me)\b", re.I)


def _item(key: str, ok: bool, text: str, fix: str = "") -> dict[str, Any]:
    return {"id": key, "ok": ok, "text": text, "fix": "" if ok else fix}


def split_skills(text: str) -> list[str]:
    """The skills list as pasted: one per line or comma / bullet / pipe separated; duplicates once."""
    out: list[str] = []
    seen: set[str] = set()
    for part in re.split(r"[\n,;|•·]+", text or ""):
        s = re.sub(r"\s+", " ", part).strip(" -*\t")
        if 1 < len(s) <= 60 and s.lower() not in seen:
            seen.add(s.lower())
            out.append(s)
    return out


def role_skills(conn, role_slug: str) -> dict[str, Any] | None:
    """The role's most asked-for skills across India from the job-market snapshot, or None without enough posts."""
    role = seo_jobs.ROLE_BY_SLUG.get(role_slug or "")
    if not role:
        return None
    page = seo_jobs.snapshot(conn)["pages"].get(("india", role.slug))
    if not page or not page["skills"]:
        return None  # the snapshot only lists skills with SKILL_MIN_SAMPLE readable posts behind them
    return {"role": {"slug": role.slug, "name": role.name}, "sample": page["skills_sample"],
            "skills": page["skills"][:TOP_ROLE_SKILLS], "window_days": seo_jobs.WINDOW_DAYS}


# (gate, weight) per check, from PROFILE-RULES.md.
WEIGHTS = {
    "headline_role": ("found", 12), "role_skills": ("found", 15), "skills_count": ("found", 8),
    "headline_front": ("clicked", 5), "headline_skills": ("clicked", 10), "headline_length": ("clicked", 4),
    "headline_no_hunt": ("clicked", 3), "headline_proof": ("clicked", 3),
    "about_opening": ("shortlisted", 8), "about_length": ("shortlisted", 7), "reach": ("shortlisted", 2),
    "about_numbers": ("trusted", 10), "about_skills": ("trusted", 6), "buzzwords": ("trusted", 4),
}
GATES = ("found", "clicked", "shortlisted", "trusted")
_YEARS = re.compile(r"\d{1,2}(?:\.\d)?\s*\+?\s*(?:yrs?|years?)\b", re.I)


def report(platform: str, headline: str, about: str, skills_text: str, market: dict[str, Any] | None) -> dict[str, Any]:
    naukri = platform == "naukri"
    about_name = "Profile Summary" if naukri else "About section"
    headline = re.sub(r"\s+", " ", headline or "").strip()
    about = (about or "").strip()
    listed = split_skills(skills_text)
    hl_skills = S.extract(headline)
    about_skills = S.extract(about)
    opening = about[:220]  # roughly what shows before "see more"
    numbers = NUMBER.findall(about)
    buzz = sorted({m.group(1).lower() for m in _BUZZ.finditer(f"{headline}\n{about}")})

    items = [
        _item("headline_role", bool(_ROLE_WORD.search(headline)),
              "Headline names the job you do or want",
              "Start with a job title recruiters search for, e.g. \"Data Analyst | SQL, Power BI, Excel\", "
              "not only \"Student at XYZ\"."),
        _item("headline_front", bool(_ROLE_WORD.search(headline[:40])),
              "The job title comes first",
              "Start the headline with your job title: search results show only the first few words."),
        _item("headline_proof", bool(NUMBER.search(_YEARS.sub("", headline))),
              "Headline ends with one result",
              "End the headline with one real result, e.g. \"Cut report time 40%\" or \"Apps used by 50k users\"."),
        _item("headline_skills", len(hl_skills) >= 2,
              f"Headline mentions {len(hl_skills)} skill{'' if len(hl_skills) == 1 else 's'}",
              "Add 2-4 of your main skills to the headline: recruiters search by skill and the headline counts most."),
        _item("headline_length", 50 <= len(headline) <= (LINKEDIN_HEADLINE_MAX if not naukri else 250),
              f"Headline is {len(headline)} characters",
              "Write a fuller headline (at least 50 characters): role, top skills and one result or focus."
              if len(headline) < 50 else
              f"Shorten the headline: LinkedIn allows {LINKEDIN_HEADLINE_MAX} characters." if not naukri else
              "Shorten the headline to one clear line: role, top skills and one result."),
        _item("headline_no_hunt", not _JOB_HUNT.search(headline),
              "Headline is about what you offer, not that you're job hunting",
              "Drop \"looking for opportunities\" from the headline and use the space for your role and skills"
              + ("" if naukri else " (LinkedIn's Open to Work setting tells recruiters instead).")),
        _item("about_length",
              (250 <= len(about) <= 1000) if naukri else (500 <= len(about) <= LINKEDIN_ABOUT_MAX),
              f"{about_name} is {len(about)} characters",
              (f"Write a fuller {about_name}: 3-5 lines on your role, skills and best results."
               if len(about) < (250 if naukri else 500) else
               f"Cut the {about_name} down to the essentials (under about 1,000 characters)." if naukri else
               f"Shorten the About section: LinkedIn allows {LINKEDIN_ABOUT_MAX} characters.")),
        _item("about_opening", bool(_ROLE_WORD.search(opening) or S.extract(opening)),
              "The first lines say who you are and what you work on",
              "Open with your role and main skills: only the first 2-3 lines show before \"see more\"."
              if not naukri else "Open with your role, years of experience and main skills: recruiters skim the first line."),
        _item("about_numbers", len(numbers) >= 2,
              f"{about_name} has {len(numbers)} number{'' if len(numbers) == 1 else 's'} showing results",
              "Add 2-3 results with numbers: users, %, time saved, revenue, projects shipped, team size."),
        _item("about_skills", len(about_skills) >= 4,
              f"{about_name} mentions {len(about_skills)} skill{'' if len(about_skills) == 1 else 's'}",
              f"Name the tools and skills you use in the {about_name} (at least 4): recruiters search this text too."),
        _item("buzzwords", len(buzz) <= 1,
              f"{len(buzz)} overused word{'' if len(buzz) == 1 else 's'}" + (f" ({', '.join(buzz[:5])})" if buzz else ""),
              "Replace words like \"hardworking\" or \"passionate\" with something you did: a project, a result, a number."),
        _item("skills_count", len(listed) >= (8 if naukri else 10),
              f"{len(listed)} skill{'' if len(listed) == 1 else 's'} listed",
              "List at least 8 key skills, most important first: Naukri search matches them." if naukri else
              "List at least 10 skills, your strongest first: LinkedIn matches recruiter searches against them."),
    ]
    if not naukri:
        items.append(_item("reach", bool(_REACH.search(about)), "About section tells people how to reach you",
                           "End with one line on how to reach you, e.g. your email or \"Happy to connect about data roles\"."))

    role = None
    if market:
        have = {s.lower() for s in listed} | {s.lower() for s in S.extract(f"{headline}\n{about}\n{skills_text}")}
        rows = [{**s, "have": s["skill"].lower() in have} for s in market["skills"]]
        got = sum(r["have"] for r in rows)
        role = {**market, "skills": rows, "have": got, "missing": len(rows) - got}
        items.append(_item("role_skills", got >= ROLE_SKILLS_OK * len(rows),
                           f"Mentions {got} of the {len(rows)} skills {market['role']['name']} posts ask for most",
                           "Add the missing skills you really have to your skills list and About section."))

    for i in items:
        i["gate"], i["weight"] = WEIGHTS.get(i["id"], ("trusted", 3))
    items.sort(key=lambda i: GATES.index(i["gate"]))  # stable: keeps the order within a gate
    passed = sum(i["ok"] for i in items)
    score = round(100 * sum(i["weight"] for i in items if i["ok"]) / sum(i["weight"] for i in items))
    return {"platform": "naukri" if naukri else "linkedin", "items": items, "passed": passed, "total": len(items),
            "score": score, "role": role,
            "label": "Strong" if score >= 85 else "Good" if score >= 70 else "Needs work" if score >= 50 else "Weak"}
