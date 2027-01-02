""""Open to work" posts for LinkedIn and X, so recruiters come to you.

Free templates built only from facts the user wrote: their search roles/cities/experience, skills that appear
in BOTH their skills list and their resume text, and resume bullet points that contain a result number.
Nothing is invented. A prompt is also offered for a richer version in the user's own AI assistant.
Posting itself happens on LinkedIn / X (prefilled composer link); ApplyAlter never posts on anyone's behalf.
"""
from __future__ import annotations

import re

from . import skills as S
from .interview import MAX_RESUME_CHARS, _clip
from .resume_check import BULLET, NUMBER

LINKEDIN_LIMIT = 3000
X_LIMIT = 280


def _as_written(term: str, resume: str) -> str | None:
    """The term as the resume spells it ("TypeScript", not "typescript"), or None if it isn't there."""
    m = re.search(rf"(?<![A-Za-z0-9]){re.escape(term)}(?![A-Za-z0-9])", resume or "", re.I)
    return m.group(0) if m else None


def _skills_in_resume(cfg: dict, resume: str, n: int = 6) -> list[str]:
    out: list[str] = []
    for s in cfg.get("search", {}).get("skills", []):
        found = _as_written(s, resume)
        if found and found.lower() not in (x.lower() for x in out):
            out.append(found)
    return out[:n]


def _achievements(resume: str, n: int = 3) -> list[str]:
    bullets = [m.group(1).strip() for m in BULLET.finditer(resume or "")]
    picked = [b.rstrip(".") for b in bullets if NUMBER.search(b) and 25 <= len(b) <= 180]
    return picked[:n]


# Words that name a kind of software work but not a job: "Frontend" -> "Frontend developer".
_TECH_AREA = re.compile(r"\b(front[- ]?end|back[- ]?end|full[- ]?stack|web|software|mobile|native|app|mern|mean)\b", re.I)


def _is_only_tech(k: str) -> bool:
    """True when the words are a skill or an area ("React", "Python Django", "Frontend"), not a job ("Staff Nurse")."""
    left = _TECH_AREA.sub(" ", k)
    if left == k and not S.extract(k):
        return False
    return all(S.extract(w) for w in re.findall(r"[^\s,/&|]+", left)) or (left == k and k.lower() in {n.lower() for n in S.SKILLS})


def _role(cfg: dict, resume: str = "") -> str:
    kws = [k for k in cfg.get("search", {}).get("keywords", []) if k.strip()]
    if not kws:
        return "software developer"
    k = kws[0].strip()
    k = _as_written(k, resume) or (k[:1].upper() + k[1:])
    return f"{k} developer" if _is_only_tech(k) else k


def _years(cfg: dict) -> str:
    y = cfg.get("profile", {}).get("experience_years")
    return f"{y:g} years" if isinstance(y, (int, float)) and y > 0 else ""


def _places(cfg: dict) -> str:
    s = cfg.get("search", {})
    cities = [c for c in s.get("locations", []) if c.strip()][:3]
    if s.get("remote_ok"):
        cities.append("remote")
    if not cities:
        return ""
    return cities[0] if len(cities) == 1 else ", ".join(cities[:-1]) + " or " + cities[-1]


def _tag(word: str) -> str:
    w = re.sub(r"[^A-Za-z0-9]", "", word if re.search(r"[A-Z]", word) else word.title())
    return f"#{w}" if 2 <= len(w) <= 30 else ""


def posts(cfg: dict, resume: str, name: str = "") -> dict:
    role, years, places = _role(cfg, resume), _years(cfg), _places(cfg)
    skills = _skills_in_resume(cfg, resume)
    wins = _achievements(resume)

    article = "an" if role[:1].lower() in "aeiou" and not role.isupper() else "a"
    who = f"{article} {role}" + (f" with {years} of experience" if years else "")
    lines = [f"I'm looking for my next role as {who}."]
    if places:
        lines.append(f"Open to roles in {places}.")
    if skills:
        lines.append(f"\nWhat I work with: {', '.join(skills)}.")
    if wins:
        lines.append("\nA few things I've done:\n" + "\n".join(f"• {w}" for w in wins))
    lines.append("\nIf your team is hiring, or you know someone who is, I'd be grateful for a message or a referral. "
                 "Happy to share my resume.")
    tags = list(dict.fromkeys(t for t in ["#OpenToWork", "#Hiring", _tag(role.split()[0])] + [_tag(s) for s in skills[:3]] if t))
    linkedin = "\n".join(lines) + "\n\n" + " ".join(tags)

    short = f"Looking for my next role as {who}" + (f" ({places})" if places else "") + "."
    if skills:
        short += f" {', '.join(skills[:4])}."
    short += " Hiring or know someone who is? DMs open. #OpenToWork"
    if len(short) > X_LIMIT:
        short = short[:X_LIMIT - 1].rsplit(" ", 1)[0] + "…"

    missing = []
    if not skills:
        missing.append("Add your skills in Settings (only skills also written in your resume are used).")
    if not wins:
        missing.append("No resume points with results (numbers) were found. Add some: they make the post far stronger.")
    if not years:
        missing.append("Set your years of experience in Settings.")
    return {"linkedin": linkedin[:LINKEDIN_LIMIT], "x": short, "missing": missing}


def prompt(cfg: dict, resume: str) -> str:
    return f"""Write a LinkedIn "open to work" post for me, in the voice of a real person, not a marketer.
Target roles: {', '.join(cfg.get('search', {}).get('keywords', [])) or 'the roles in my resume'}. Where: {_places(cfg) or 'India'}.

Rules:
- Use ONLY facts from my resume below. Never invent numbers, companies, tools or results.
- 120-200 words. A strong first line (it shows before "see more"). Short paragraphs.
- 2-3 concrete achievements with their real numbers, what I'm looking for, and a clear ask (a message or a referral).
- 3-5 relevant hashtags at the end. No emojis overload (max 2).
Also give me a 260-character version for X.

<resume>
{_clip(resume, MAX_RESUME_CHARS)}
</resume>"""


_STR = {"type": "string"}
SOCIAL_SCHEMA = {
    "type": "object",
    "properties": {"linkedin": _STR, "x": _STR},
    "required": ["linkedin", "x"],
    "additionalProperties": False,
}


# ------------------------------------------------------------------ a post for one place, one audience, one reason
PLATFORMS = {
    "linkedin_post": ("a LinkedIn post", "120-200 words. The first line is a hook (it shows before 'see more'). Short "
                      "paragraphs. 2-3 real results with numbers from the resume, the roles and cities wanted, a clear "
                      "ask, then 3-5 relevant hashtags on the last line.", LINKEDIN_LIMIT),
    "linkedin_profile": ("a LinkedIn headline and About section", "Write 'Headline:' (at most 220 characters: role, "
                         "core skills, what the candidate is open to) and 'About:' (150-250 words, first person, "
                         "what they do, 2-3 results with numbers, the roles they want, how to reach them).", LINKEDIN_LIMIT),
    "x": ("a post on X (Twitter)", "At most 260 characters. Role, one standout result, what they want, #OpenToWork.", X_LIMIT),
    "whatsapp": ("a message for WhatsApp or a college/alumni group", "60-110 words, warm and plain, no hashtags, no "
                 "emoji overload. Who they are, what role they want, where, and one line asking for leads or a "
                 "referral.", 1500),
    "recruiter_dm": ("a short LinkedIn message to a recruiter", "At most 550 characters. Start 'Hi [Name],'. Role "
                     "wanted, the strongest 1-2 facts, notice period if given, and a polite ask to be considered.", 800),
    "other": ("a custom outreach post or message", "Adapt structure, length, and tone to fit the specified "
              "channel cleanly. Clear hook, 2-3 real resume results, and a specific call to action.", 2000),
}
AUDIENCES = {
    "recruiters": "recruiters and HR people who fill these roles",
    "hiring_managers": "engineering or team managers who hire for this role",
    "network": "the candidate's own network, alumni and ex-colleagues, who could refer them",
    "startups": "startup founders and early teams",
    "other": "relevant hiring contacts specified by the candidate",
}
GOALS = {
    "looking": "they are actively looking for their next role",
    "fresher": "they are a fresher looking for their first job or internship",
    "switching": "they are switching to a new role or field and want to show how their background fits",
    "layoff": "they were affected by a layoff; say it once, calmly and without blame, and move to what they offer",
    "referral": "they want referrals into specific companies or roles",
    "relocating": "they are moving to a new city and want roles there",
    "other": "the custom job-search goal described by the candidate",
}
BRIEF_SCHEMA = {
    "type": "object",
    "properties": {"post": _STR, "tips": {"type": "array", "items": _STR}},
    "required": ["post", "tips"],
    "additionalProperties": False,
}


def ai_post_for(
    llm,
    model: str,
    cfg: dict,
    resume: str,
    platform: str,
    audience: str,
    goal: str,
    note: str = "",
    *,
    platform_other: str = "",
    audience_other: str = "",
    goal_other: str = "",
) -> dict:
    """One post for one place, written for one audience and one reason, from the resume's facts only.
    Returns {"post", "tips", "platform"}."""
    if platform not in PLATFORMS or audience not in AUDIENCES or goal not in GOALS:
        raise ValueError("unknown option")
    what, rules, limit = PLATFORMS[platform]
    if platform == "other" and platform_other.strip():
        what = f"a post or message for: {platform_other.strip()[:120]}"
    aud_desc = audience_other.strip()[:120] if (audience == "other" and audience_other.strip()) else AUDIENCES[audience]
    goal_desc = goal_other.strip()[:160] if (goal == "other" and goal_other.strip()) else GOALS[goal]
    roles = ", ".join(cfg.get("search", {}).get("keywords", [])) or "the roles in the resume"
    system = ("You write authentic, human posts and messages for job seekers in India, in the candidate's own voice. "
              "Use ONLY facts from the candidate's resume and their note. Never invent numbers, employers, tools, "
              "titles or achievements. No buzzwords ('passionate', 'synergy', 'rockstar'); at most 2 emojis.")
    note_line = f"The candidate's note (use it if useful): {note.strip()[:200]}\n" if note.strip() else ""
    user = (f"Write {what}.\nWho should notice it: {aud_desc}.\nWhy now: {goal_desc}.\n"
            f"Target roles: {roles}\nPreferred locations: {_places(cfg) or 'India'}\n{note_line}"
            f"\nRules: {rules}\n\nAlso give 2-3 short tips for this exact post (when or how to post it, what to "
            f"do after), each one line.\n\n<resume>\n{_clip(resume, MAX_RESUME_CHARS)}\n</resume>")
    raw = llm.ask(model=model, system=system, user=user, effort="low", max_tokens=2000, schema=BRIEF_SCHEMA)
    if not isinstance(raw, dict):
        raise ValueError("Expected an object from the post writer")
    tips = [str(t).strip()[:200] for t in (raw.get("tips") or []) if str(t).strip()][:3]
    return {"post": str(raw.get("post") or "").strip()[:limit], "tips": tips, "platform": platform}


PROOF_SCHEMA = {
    "type": "object",
    "properties": {"post": _STR, "dm": _STR, "tips": {"type": "array", "items": _STR}},
    "required": ["post", "dm", "tips"],
    "additionalProperties": False,
}


def proof_options(resume: str) -> list[str]:
    """Resume bullets with a result number: the achievements a proof post can be built on."""
    return _achievements(resume, 6)


def _keep_supported(text: str, resume: str, allowed: set[str]) -> tuple[str, list[str]]:
    """Drop sentences naming a skill or number the resume doesn't have. Returns (kept text, removed sentences)."""
    from .profile_audit import unsupported  # profile_audit imports this module

    removed: list[str] = []
    paras = []
    for para in (text or "").split("\n"):
        good = []
        for s in re.split(r"(?<=[.!?])\s+", para.strip()) if para.strip() else [""]:
            if s and unsupported(s, resume, allowed):
                removed.append(s)
            else:
                good.append(s)
        paras.append(" ".join(good).strip())
    return re.sub(r"\n{3,}", "\n\n", "\n".join(paras)).strip(), removed


def ai_proof_post(llm, model: str, cfg: dict, resume: str, achievement: str, note: str = "",
                  platform: str = "linkedin_post") -> dict:
    """A technical proof post (problem -> what I built -> measurable result -> open to roles) about ONE real
    achievement, plus a short DM to a hiring manager. Anything the resume doesn't back up is removed."""
    from .profile_audit import _numbers, _years, _years_label

    roles = ", ".join(cfg.get("search", {}).get("keywords", [])) or _role(cfg, resume)
    # A group chat is read on a phone between other messages: shorter, no hashtags.
    shape = ("a WhatsApp or college group message, 50-90 words in short paragraphs, no hashtags" if platform == "whatsapp"
             else "LinkedIn post, 120-200 words")
    system = ("You write credible technical posts for engineers in India, in the candidate's own voice. Engineering "
              "managers ignore 'looking for a job' posts; they read concrete work. Use ONLY facts from the resume and "
              "the chosen achievement. Never invent tools, numbers, employers, users or results. No buzzwords, no "
              "emojis, no hashtags except up to 3 at the very end.")
    user = (f"Achievement to write about (from the resume): {achievement.strip()[:400]}\n"
            f"Target roles: {roles}\nPreferred locations: {_places(cfg) or 'India'}\n"
            + (f"Candidate's note: {note.strip()[:200]}\n" if note.strip() else "")
            + f"\nWrite:\n- post: {shape}. Line 1: the problem in one plain sentence. Then what I "
              "built and how (the real stack from the resume), the measurable result, one thing I learned, and a last "
              "line saying I'm open to the target roles.\n- dm: a LinkedIn message to a hiring manager, under 300 "
              "characters, mentioning this result and asking for 10 minutes.\n- tips: 2 one-line tips for posting it."
              f"\n\n<resume>\n{_clip(resume, MAX_RESUME_CHARS)}\n</resume>")
    raw = llm.ask(model=model, system=system, user=user, effort="low", max_tokens=1800, schema=PROOF_SCHEMA)
    if not isinstance(raw, dict):
        raise ValueError("Expected an object from the proof post writer")
    allowed = _numbers(_years_label(_years(cfg, resume)))
    post, r1 = _keep_supported(str(raw.get("post") or ""), resume, allowed)
    dm, r2 = _keep_supported(str(raw.get("dm") or ""), resume, allowed)
    tips = [str(t).strip()[:200] for t in (raw.get("tips") or []) if str(t).strip()][:3]
    return {"post": post[:LINKEDIN_LIMIT], "dm": dm[:300], "tips": tips, "removed": r1 + r2}


def ai_posts(llm, model: str, cfg: dict, resume: str) -> dict:
    """Write tailored LinkedIn and X open-to-work posts in-app using only real resume facts."""
    roles = ", ".join(cfg.get("search", {}).get("keywords", [])) or "the roles in the resume"
    places = _places(cfg) or "India"
    system = (
        "You write authentic, human LinkedIn and X 'open to work' posts for job seekers. "
        "Use ONLY facts from the candidate's resume. Never invent numbers, employers, tools, or achievements. "
        "No corporate buzzwords or emoji overload (max 2 emojis)."
    )
    user = (
        f"Target roles: {roles}\nPreferred locations: {places}\n\n"
        "Write:\n"
        "- linkedin: 120-200 words, a compelling hook on the first line, 2-3 real achievements with numbers from the resume, "
        "what the candidate is looking for, a clear call for messages/referrals, and 3-5 relevant hashtags.\n"
        "- x: under 260 characters, crisp summary + #OpenToWork.\n\n"
        f"<resume>\n{_clip(resume, MAX_RESUME_CHARS)}\n</resume>"
    )
    raw = llm.ask(model=model, system=system, user=user, effort="low", max_tokens=2000, schema=SOCIAL_SCHEMA)
    if not isinstance(raw, dict):
        raise ValueError("Expected object from social post writer")
    li = str(raw.get("linkedin") or "").strip()[:LINKEDIN_LIMIT]
    x = str(raw.get("x") or "").strip()[:X_LIMIT]
    return {"linkedin": li, "x": x}
