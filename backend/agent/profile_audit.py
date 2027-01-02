"""Portal profile audit: how findable a LinkedIn / Naukri / Instahyre / Foundit profile is in recruiter searches.

The user opens their own profile, the extension reads the fields from that tab (the user can correct them), and
this module compares them with what live job posts for the user's role ask for (agent/market.py over the shared
job pool). The score needs no AI and is free. Every suggestion is built only from facts in the user's resume:
skills the resume shows, the stated experience, the target role. `rewrite()` adds an AI headline and summary, and
anything in it that the resume doesn't support (a skill or a number) is dropped before it reaches the user.

The checks follow PROFILE-RULES.md (repo root): a recruiter must first FIND the profile (role and skills in the
indexed fields), then CLICK it (the headline), SHORTLIST it (a summary to scan) and TRUST it (numbers, skills shown
in real work, no buzzwords). Each check carries its gate so the UI can group or order by it.
"""
from __future__ import annotations

import re

from . import market
from . import skills as S
from .interview import MAX_RESUME_CHARS, _clip
from .profile_check import _BUZZ
from .resume_check import NUMBER
from .social import _as_written, _role

PORTALS = ("linkedin", "naukri", "instahyre", "foundit")
PORTAL_NAMES = {"linkedin": "LinkedIn", "naukri": "Naukri", "instahyre": "Instahyre", "foundit": "Foundit"}
# Character limits of each portal's fields (approximate; portals change them now and then).
HEADLINE_LIMIT = {"linkedin": 220, "naukri": 250, "instahyre": 200, "foundit": 250}
SUMMARY_LIMIT = {"linkedin": 2600, "naukri": 1000, "instahyre": 1000, "foundit": 1000}
MIN_SUMMARY = {"linkedin": 300, "naukri": 150, "instahyre": 150, "foundit": 150}
MIN_SKILLS = {"linkedin": 5, "naukri": 8, "instahyre": 8, "foundit": 8}
KEY_SKILLS = 10     # skills suggested for the portal's skills list
HEADLINE_SKILLS = 3
YEARS_RX = re.compile(r"\d{1,2}(?:\.\d)?\s*\+?\s*(?:yrs?|years?)\b", re.I)


# ------------------------------------------------------------------ the user's facts
def _years(cfg: dict, resume: str) -> float | None:
    y = (cfg.get("profile") or {}).get("experience_years")
    if isinstance(y, (int, float)) and y >= 0:
        return float(y)
    return S.resume_years(resume)


def _years_label(y: float | None) -> str:
    if y is None or y < 1:
        return ""
    return f"{y:g} Yrs" if y == int(y) else f"{y:.1f} Yrs"


def _demand(conn, cfg: dict, resume: str, years: float | None) -> tuple[list[dict], int]:
    """What live posts for the user's role ask for: [{"skill", "pct"}], and how many posts that is (0 = no data)."""
    s = cfg.get("search") or {}
    role_text = ", ".join(s.get("keywords") or [])
    if conn is None or not role_text.strip():
        return [], 0
    have = S.extract(resume)
    mkt = market.market(conn, market.role_terms([role_text, *(s.get("keywords") or [])]),
                        market.core_skills(have, role_text), years, s)
    if not mkt["enough"]:
        return [], mkt["n"]
    return [{"skill": d["skill"], "pct": d["pct"]} for d in mkt["demand"]], mkt["n"]


# Said on every resume and searched by nobody.
_SOFT = re.compile(r"\b(communicat\w*|team\s?(work\w*|player)|hard\s?work\w*|time management|problem[- ]solving|quick learner|"
                   r"fast learner|punctual\w*|honest\w*|leadership|adaptab\w*|positive attitude|interpersonal|self[- ]motivat\w*|"
                   r"english|hindi|gujarati|marathi|tamil|telugu|kannada|malayalam|bengali|punjabi|urdu)\b", re.I)


def with_resume_skills(cfg: dict, structured: dict | None) -> dict:
    """The search with the resume's own Skills section added. Our word list knows software only: without this a nurse or
    an accountant has "no skills"."""
    items = [str(i).strip(" .;:") for g in (structured or {}).get("skills") or [] if isinstance(g, dict) for i in g.get("items") or []]
    s = cfg.get("search") or {}
    return {**cfg, "search": {**s, "skills": [*(s.get("skills") or []), *items]}}


def _own_skills(cfg: dict, resume: str) -> list[dict]:
    """Skills we have no word for, as the resume writes them."""
    out: dict[str, dict] = {}
    for s in (cfg.get("search") or {}).get("skills") or []:
        s = str(s).strip()
        if not 2 <= len(s) <= 40 or len(s.split()) > 5 or _SOFT.search(s) or S.extract(s):
            continue
        if w := _as_written(s, resume):
            out.setdefault(w.lower(), {"skill": w, "as_written": w, "pct": None})
    return list(out.values())


def _has(k: dict, text: str, found: set[str] | None = None) -> bool:
    return k["skill"] in (S.extract(text) if found is None else found) or _as_written(k["as_written"], text) is not None


def key_skills(cfg: dict, resume: str, demand: list[dict], limit: int = KEY_SKILLS) -> list[dict]:
    """The resume's skills, most asked-for first, spelled as the resume spells them. Only skills the resume shows."""
    have = S.extract(resume)
    pct = {d["skill"]: d["pct"] for d in demand}
    listed = [k for s in (cfg.get("search") or {}).get("skills") or [] for k in S.extract(s)]
    order = {k: i for i, k in enumerate(listed)}
    role = S.extract(" ".join((cfg.get("search") or {}).get("keywords") or []))  # "React developer" -> React first
    ranked = sorted(have, key=lambda k: (k not in role, -pct.get(k, 0), order.get(k, 99), k))
    known = [{"skill": k, "as_written": _as_written(k, resume) or k, "pct": pct.get(k)} for k in ranked]
    own = _own_skills(cfg, resume)
    software = bool(role) or len(have) >= 3  # else Excel would stand before "ICU care"
    return (known + own if software else own + known)[:limit]


def variants(skill: str, profile_text: str) -> list[str]:
    """Other spellings recruiters type in exact-match searches ("ReactJS", "React.js"), not already on the profile."""
    low = profile_text.lower()
    out = []
    for a in (S.SKILLS.get(skill, ("", []))[1]):
        if len(a) < 4 or a == skill.lower() or a in S._NEEDS_CONTEXT or re.search(r"\d", a):
            continue
        if re.search(rf"(?<![a-z0-9]){re.escape(a)}(?![a-z0-9])", low):
            continue
        out.append(a)
    return out[:2]


# ------------------------------------------------------------------ the audit
# PROFILE-RULES.md gate of each check: found -> clicked -> shortlisted -> trusted.
GATE = {"headline_role": "found", "title_variants": "found", "skills_match": "found", "skills_count": "found",
        "location": "found", "headline_front": "clicked", "headline_skills": "clicked", "headline_years": "clicked",
        "headline_proof": "clicked", "notice": "clicked", "summary": "shortlisted", "impact": "trusted",
        "skills_backed": "trusted", "buzzwords": "trusted"}
GATE_ORDER = ("found", "clicked", "shortlisted", "trusted")

def _check(cid: str, group: str, label: str, got: float, out_of: int, fix: str = "") -> dict:
    return {"id": cid, "group": group, "label": label, "points": round(got, 1), "max": out_of,
            "ok": got >= out_of - 0.01, "fix": "" if got >= out_of - 0.01 else fix}


def free_headline(cfg: dict, resume: str, ks: list[dict], years: float | None, portal: str,
                  notice: str | None = None) -> str:
    parts = [_role(cfg, resume)]
    top = [k["as_written"] for k in ks if not _has(k, parts[0])][:HEADLINE_SKILLS]  # "React developer" already says React
    if top:
        parts.append(", ".join(top))
    if yl := _years_label(years):
        parts.append(yl)
    if notice and re.search(r"immediate", notice, re.I):
        parts.append("Immediate joiner")
    out = " | ".join(parts)
    return out[: HEADLINE_LIMIT[portal]]


def _keywords(cfg: dict) -> list[str]:
    return [k.strip() for k in (cfg.get("search") or {}).get("keywords") or [] if k.strip()]


def _names_role(text: str, cfg: dict) -> bool:
    low, kws = text.lower(), _keywords(cfg)
    return any(re.search(rf"(?<![a-z0-9]){re.escape(w)}(?![a-z0-9])", low) for w in [*(k.lower() for k in kws), *market.role_terms(kws)])


def _says_work(text: str, cfg: dict, ks: list[dict]) -> bool:
    return _names_role(text, cfg) or sum(_has(k, text) for k in ks) >= 2


# ------------------------------------------------------------------ what the extension puts on the profile
PLAN_SKILLS = 15  # in the order they are asked for; on LinkedIn the extension adds a few at a time, each is a Save of its own
NOTICE = ((15, "15 Days or less"), (30, "1 Month"), (60, "2 Months"), (90, "3 Months"), (10_000, "More than 3 Months"))


def plan(conn, cfg: dict, resume: str, profile: dict, notice_days: float | None = None) -> dict:
    """What to change on this profile, and the words for it (extension/profile.js). A part that is already right says ok and
    isn't touched; ok None = that part wasn't seen yet. Only facts from the resume and the Apply profile."""
    portal = profile["portal"]
    years = _years(cfg, resume)
    demand, _ = _demand(conn, cfg, resume, years)
    want = key_skills(cfg, resume, demand, PLAN_SKILLS)
    ks = want[:KEY_SKILLS]
    role = _role(cfg, resume) if _keywords(cfg) else ""
    if role == role.lower() or role[1:] == role[1:].lower():  # "Staff nurse" -> "Staff Nurse"
        role = " ".join(w[:1].upper() + w[1:] for w in role.split())
    rest = [k for k in ks if not _has(k, role)]
    y = _years_label(years).replace(" Yrs", " year" if years == 1 else " years")
    text = " | ".join(x for x in (role, ", ".join(k["as_written"] for k in rest[:HEADLINE_SKILLS]), y) if x)[: HEADLINE_LIMIT[portal]]
    head, about, listed = profile.get("headline"), profile.get("summary"), profile.get("skills")
    have = "\n".join(listed or [])
    notice = next((w for d, w in NOTICE if notice_days <= d), None) if isinstance(notice_days, (int, float)) else None
    said = re.sub(r"\s+", " ", profile.get("notice_period") or "").lower()
    return {
        "headline": {"text": text, "ok": None if head is None else not role or (_names_role(head, cfg) and (not rest or any(_has(k, head) for k in rest)))},
        "about": {"ok": None if about is None else len(about.strip()) >= MIN_SUMMARY[portal] and _says_work(about, cfg, ks)},
        "skills": {"want": [k["as_written"] for k in want], "add": [k["as_written"] for k in want if not _has(k, have)]},
        "notice": {"text": notice, "ok": not notice or bool(re.search(rf"(?<!than ){re.escape(notice.lower())}|serving", said))},
    }


def audit(conn, cfg: dict, resume: str, profile: dict) -> dict:
    """Score 0-100 with a breakdown, the skills gap and free suggestions. `profile` fields that are None were not
    read from the page; their checks are left out rather than failed."""
    portal = profile.get("portal") if profile.get("portal") in PORTALS else "linkedin"
    headline = (profile.get("headline") or "").strip()
    summary = (profile.get("summary") or "").strip()
    skills_list = [s.strip() for s in profile.get("skills") or [] if s and s.strip()]
    experience = (profile.get("experience_text") or "").strip()
    notice, location = profile.get("notice_period"), profile.get("location")
    whole = "\n".join([headline, summary, ", ".join(skills_list), experience])

    years = _years(cfg, resume)
    demand, sample = _demand(conn, cfg, resume, years)
    ks = key_skills(cfg, resume, demand)
    keywords = [k.strip() for k in (cfg.get("search") or {}).get("keywords") or [] if k.strip()]
    checks: list[dict] = []

    # Headline (35): role first, core stack, experience.
    low = headline.lower()
    role_words = market.role_terms(keywords)
    hits = [m.start() for w in [*(k.lower() for k in keywords), *role_words]
            for m in [re.search(rf"(?<![a-z0-9]){re.escape(w)}(?![a-z0-9])", low)] if m]
    role = _role(cfg, resume)
    if keywords:
        checks.append(_check("headline_role", "headline", "Target role in the headline", 12 if hits else 0, 12,
                             f'Put your target role in the headline, e.g. "{role}".'))
        checks.append(_check("headline_front", "headline", "Role comes first", 5 if hits and min(hits) <= 40 else 0, 5,
                             "Start the headline with the role: recruiters and search results show only the first words."))
    in_head = [k for k in ks[:5] if _has(k, headline)]
    checks.append(_check("headline_skills", "headline", "Core skills in the headline",
                         min(len(in_head), 2) * 6, 12,
                         "Add your 2-3 most asked-for skills: " + ", ".join(k["as_written"] for k in ks[:3]) + "."
                         if ks else "Add your core skills."))
    if years is not None and years >= 1:
        checks.append(_check("headline_years", "headline", "Experience in the headline",
                             6 if YEARS_RX.search(headline) else 0, 6, f'Add "{_years_label(years)}".'))
    # One proof in the headline ("Cut load time 40%"): asked only when the resume has a number to use.
    if headline and NUMBER.search(resume):
        rest = YEARS_RX.sub("", headline)
        checks.append(_check("headline_proof", "headline", "One result in the headline", 3 if NUMBER.search(rest) else 0, 3,
                             "End the headline with one real result from your resume, e.g. a % or number of users."))
    # Recruiters search different names for the same job: the other roles in the user's search, on the profile.
    if len(keywords) >= 2:
        named = [k for k in keywords if re.search(rf"(?<![a-z0-9]){re.escape(k.lower())}(?![a-z0-9])", whole.lower())]
        checks.append(_check("title_variants", "headline", "Other names for your role", 4 if len(named) >= 2 else 0, 4,
                             "Mention one more name recruiters use for your role in the summary, e.g. "
                             f'"{next((k for k in keywords if k not in named), keywords[1])}".'))

    # Skills (35): the asked-for skills the user really has, as recruiters search for them.
    listed_text = whole if portal == "linkedin" or not skills_list else ", ".join(skills_list) + "\n" + headline
    on_profile = {k["skill"] for k in ks if _has(k, listed_text)}
    weighted = [k for k in ks if k["pct"]] or ks
    total = sum(k["pct"] or 1 for k in weighted)
    got = sum(k["pct"] or 1 for k in weighted if k["skill"] in on_profile)
    missing = [k for k in ks if k["skill"] not in on_profile]
    where = "Skills section" if portal == "linkedin" else "Key skills"
    checks.append(_check("skills_match", "skills", "Your in-demand skills are on the profile",
                         30 * got / total if total else 0, 30,
                         f"Add to {where}: " + ", ".join(k["as_written"] for k in missing[:6]) + "." if missing else ""))
    if profile.get("skills") is not None:
        checks.append(_check("skills_count", "skills", f"At least {MIN_SKILLS[portal]} skills listed",
                             5 if len(skills_list) >= MIN_SKILLS[portal] else 5 * len(skills_list) / MIN_SKILLS[portal], 5,
                             f"List at least {MIN_SKILLS[portal]} skills you really use (from your resume)."))

    # Skills shown in real work, not only listed (trusted): checked when the experience text was read.
    if experience or summary:
        listed_top = [k for k in ks[:6] if k["skill"] in on_profile]
        used = {k["skill"] for k in ks if _has(k, f"{experience}\n{summary}")}
        if listed_top:
            backed = [k for k in listed_top if k["skill"] in used]
            checks.append(_check("skills_backed", "skills", "Top skills shown in your work",
                                 5 * len(backed) / len(listed_top), 5,
                                 "Say where you used " + ", ".join(k["as_written"] for k in listed_top if k not in backed)[:120]
                                 + " in your summary or experience."))

    # Completeness (30).
    about = 12 * min(1, len(summary) / MIN_SUMMARY[portal])
    if summary and not _says_work(summary, cfg, ks):
        about = min(about, 4)  # long, but neither the work nor a skill is in it
    checks.append(_check("summary", "details", "Summary / About filled in", about, 12,
                         f"Write a summary of at least {MIN_SUMMARY[portal]} characters that names your role and skills "
                         "(see the suggestion below)."))
    checks.append(_check("impact", "details", "Measurable results (numbers)",
                         8 if NUMBER.search(f"{summary}\n{experience}") else 0, 8,
                         "Add 1-2 results with numbers from your resume (%, users, time saved)."))
    buzz = sorted({m.lower() for m in _BUZZ.findall(f"{headline}\n{summary}")})
    if headline or summary:
        checks.append(_check("buzzwords", "details", "No empty buzzwords", 0 if buzz else 2, 2,
                             f"Replace {', '.join(repr(b) for b in buzz[:3])} with something you did."))
    if portal != "linkedin" and notice is not None:
        checks.append(_check("notice", "details", "Notice period set", 6 if notice.strip() else 0, 6,
                             "Set your notice period: recruiters filter by it."))
    if location is not None:
        checks.append(_check("location", "details", "Location set", 4 if location.strip() else 0, 4,
                             "Set your current city: recruiters filter by location."))

    for c in checks:
        c["gate"] = GATE.get(c["id"], "trusted")
    checks.sort(key=lambda c: GATE_ORDER.index(c["gate"]))  # stable: keeps the order within a gate
    got_all = sum(c["points"] for c in checks)
    max_all = sum(c["max"] for c in checks)
    score = round(100 * got_all / max_all) if max_all else 0
    var = [{"skill": k["as_written"], "also": v} for k in ks[:4] if k["skill"] in on_profile
           for v in [variants(k["skill"], whole)] if v]
    not_in_resume = [d["skill"] for d in demand if d["skill"] not in S.extract(resume) and d["pct"] >= 15][:5]
    return {
        "portal": portal,
        "score": score,
        "label": "Strong" if score >= 85 else "Good" if score >= 70 else "Needs work" if score >= 50 else "Weak",
        "checks": checks,
        "market": {"posts": sample, "based_on_market": bool(demand)},
        "missing_skills": [{"skill": k["as_written"], "pct": k["pct"]} for k in missing],
        "variants": var,
        "learn_next": not_in_resume,  # asked for, but not in the resume: never suggested for the profile
        "suggested": {
            "headline": free_headline(cfg, resume, ks, years, portal, notice),
            "skills": [k["as_written"] for k in ks],
            "headline_limit": HEADLINE_LIMIT[portal],
            "summary_limit": SUMMARY_LIMIT[portal],
        },
    }


# ------------------------------------------------------------------ AI headline + summary, checked
REWRITE_SCHEMA = {
    "type": "object",
    "properties": {"headline": {"type": "string"}, "summary": {"type": "string"}},
    "required": ["headline", "summary"],
    "additionalProperties": False,
}
_NUM_TOKEN = re.compile(r"\d+(?:[.,]\d+)?")


def _numbers(text: str) -> set[str]:
    return {n.replace(",", "") for n in _NUM_TOKEN.findall(text or "")}


def unsupported(text: str, resume: str, allowed_numbers: set[str]) -> list[str]:
    """Skills and numbers in `text` that the resume doesn't have."""
    bad = sorted(S.extract(text) - S.extract(resume))
    bad += sorted(_numbers(text) - _numbers(resume) - allowed_numbers)
    return bad


def check_rewrite(raw: dict, resume: str, fallback_headline: str, portal: str, years: float | None) -> dict:
    """Keep only what the resume supports. A headline with anything unsupported is replaced by the free one;
    summary sentences with unsupported skills or numbers are dropped."""
    allowed = _numbers(_years_label(years)) | ({str(int(years))} if years else set())
    headline = re.sub(r"\s+", " ", str(raw.get("headline") or "")).strip()
    removed: list[str] = []
    if not headline or unsupported(headline, resume, allowed):
        if headline:
            removed.append(headline)
        headline = fallback_headline
    kept = []
    for para in str(raw.get("summary") or "").strip().split("\n"):
        sentences = re.split(r"(?<=[.!?])\s+", para.strip()) if para.strip() else [""]
        good = []
        for s in sentences:
            if s and unsupported(s, resume, allowed):
                removed.append(s)
            else:
                good.append(s)
        kept.append(" ".join(good).strip())
    summary = re.sub(r"\n{3,}", "\n\n", "\n".join(kept)).strip()
    return {"headline": headline[: HEADLINE_LIMIT[portal]], "summary": summary[: SUMMARY_LIMIT[portal]],
            "removed": removed}


def rewrite(llm, model: str, conn, cfg: dict, resume: str, profile: dict) -> dict:
    """AI headline + summary for one portal, from the resume's facts only, checked by check_rewrite()."""
    result = audit(conn, cfg, resume, profile)
    portal = result["portal"]
    years = _years(cfg, resume)
    skills = ", ".join(result["suggested"]["skills"]) or "the skills in the resume"
    system = ("You rewrite job-portal profiles for job seekers in India so recruiters find them in keyword searches. "
              "Use ONLY facts from the candidate's resume. Never invent employers, tools, numbers, titles or results. "
              "Plain, confident first person; no buzzwords ('passionate', 'hardworking', 'team player', 'rockstar'); "
              "no 'responsible for'; name where each key skill was used; no emojis.")
    user = (f"Portal: {PORTAL_NAMES[portal]}\nTarget role: {_role(cfg, resume)}\n"
            f"Experience: {_years_label(years) or 'not stated'}\n"
            f"Skills to feature, most asked-for first (all are in the resume): {skills}\n\n"
            f"Write:\n- headline: at most {HEADLINE_LIMIT[portal]} characters. Role first, then 3-4 of the skills "
            f"above, then experience, then one real result with a number from the resume (only if it has one), "
            f"separated by ' | '.\n"
            f"- summary: {'120-220 words' if portal == 'linkedin' else '60-120 words'}, at most "
            f"{SUMMARY_LIMIT[portal]} characters. What I do, the stack, 2 real results with numbers from the resume "
            f"(only if the resume has them), and the roles I'm open to. Short paragraphs.\n\n"
            f"Current headline (for reference): {(profile.get('headline') or '')[:300]}\n\n"
            f"<resume>\n{_clip(resume, MAX_RESUME_CHARS)}\n</resume>")
    raw = llm.ask(model=model, system=system, user=user, effort="low", max_tokens=3000, schema=REWRITE_SCHEMA)
    if not isinstance(raw, dict):
        raise ValueError("Expected an object from the profile writer")
    return {**check_rewrite(raw, resume, result["suggested"]["headline"], portal, years), "portal": portal}
