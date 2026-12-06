"""The job titles a user's portal searches use: what employers call this person's job on job boards.

Two parts, kept per user in table search_titles:
  ai       titles from one small AI call ("what do employers call this job?"), made once per profile: the
           `signature` (main roles, top skills, experience) says which profile they were made for, so a changed
           profile asks again. Covers every role, including ones the Portals page's built-in table doesn't know
           (Mechanical, Civil, Pharma...).
  removed  titles the user switched off on the Portals page, and
  added    titles the user typed in. Both kept, so the next visit (and the extension's match %) use the same list.
"""
from __future__ import annotations

import json
import re
from datetime import datetime

SYSTEM = ("You know the Indian job market and how employers title job posts on Naukri, LinkedIn, Indeed and company "
          "career pages. Answer with job titles only, as they appear on real posts.")

TASK = """A candidate wants jobs as: {roles}
Their main skills, strongest first: {skills}
Experience: {experience}

List the job titles employers use for posts this candidate fits, so a job-board search finds all of them:
- The same job under its other common names, and titles named after the candidate's own main skills or tools
  (for example "React Developer" for a frontend developer who knows React). Never a skill they don't list.
- Only jobs this candidate can do now. No other careers, no jobs a level above or below.
- No seniority or level words (Senior, Junior, Lead, Intern, Trainee, Fresher, I, II), no company names, no locations.
- 2 to 4 words each, written the way posts write them.
Give 6 to 10 titles, the most common first."""

SCHEMA = {
    "type": "object",
    "properties": {"titles": {"type": "array", "items": {"type": "string"}}},
    "required": ["titles"],
    "additionalProperties": False,
}

DAILY_LIMIT = 5  # AI calls per user per day; a profile normally needs one
# Level words at the start ("Senior React Developer") or a grade at the end ("Engineer II"). Only there: "Sales
# Associate" and "Lead Generation Executive" are titles of their own.
_LEVEL_START = re.compile(r"^(senior|sr|junior|jr|principal|intern|trainee|fresher|entry[- ]level|mid[- ]level|"
                          r"lead(?! generation))\.?\s+", re.I)
_LEVEL_END = re.compile(r"\s+(i{1,3}|iv|intern|trainee|\(?(fresher|senior|junior)\)?)$", re.I)


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def signature(cfg: dict) -> str:
    """What the AI titles depend on. Same signature: the saved titles still fit."""
    s = (cfg or {}).get("search") or {}
    roles = [str(x).strip().lower() for x in (s.get("keywords") or [])[:3] if str(x).strip()]
    skills = sorted(str(x).strip().lower() for x in (s.get("skills") or [])[:8] if str(x).strip())
    years = ((cfg or {}).get("profile") or {}).get("experience_years")
    band = "" if years in (None, "") else ("0-2" if years <= 2 else "3-5" if years <= 5 else "6-9" if years <= 9 else "10+")
    return json.dumps([roles, skills, band])


def clean_titles(raw) -> list[str]:
    out, seen = [], set()
    for t in raw if isinstance(raw, list) else []:
        t = re.sub(r"\s+", " ", str(t or "")).strip(" -–,/|")
        for _ in range(2):  # "Senior Lead Engineer"
            t = _LEVEL_END.sub("", _LEVEL_START.sub("", t)).strip(" -–,/|")
        if not (3 <= len(t) <= 40) or len(t.split()) > 5 or re.search(r"[@:;]|https?://", t):
            continue
        if t.lower() in seen:
            continue
        seen.add(t.lower())
        out.append(t)
    return out[:10]


def _clean_list(raw, limit: int = 30) -> list[str]:
    out, seen = [], set()
    for t in raw if isinstance(raw, list) else []:
        t = re.sub(r"\s+", " ", str(t or "")).strip()[:60]
        if t and t.lower() not in seen:
            seen.add(t.lower())
            out.append(t)
    return out[:limit]


def get(conn, user_id: int) -> dict:
    row = conn.execute("SELECT data FROM search_titles WHERE user_id = ?", (user_id,)).fetchone()
    try:
        data = json.loads(row["data"]) if row else {}
    except ValueError:
        data = {}
    return {"ai": data.get("ai") if isinstance(data.get("ai"), list) else None, "ai_for": data.get("ai_for") or "",
            "ai_at": data.get("ai_at") or "", "removed": _clean_list(data.get("removed"), 60),
            "added": _clean_list(data.get("added")), "auto_seen": _clean_list(data.get("auto_seen"), 100)}


def _put(conn, user_id: int, data: dict) -> None:
    conn.execute("INSERT INTO search_titles (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE "
                 "SET data = excluded.data, updated_at = excluded.updated_at", (user_id, json.dumps(data), _now()))
    conn.commit()


def save_choices(conn, user_id: int, removed, added) -> dict:
    data = get(conn, user_id)
    data["removed"] = _clean_list(removed, 60)
    data["added"] = _clean_list(added)
    _put(conn, user_id, data)
    return data


SKIP_AT = 3  # skipped this many jobs with a title, and none saved or applied: that title is switched off once


def auto_off(conn, user_id: int, titles: list[str]) -> list[str]:
    """Switch off titles whose jobs the user keeps skipping, once each: a title the user switches back on stays on
    (it's remembered in `auto_seen`). Returns the titles switched off now."""
    row = conn.execute("SELECT data FROM search_titles WHERE user_id = ?", (user_id,)).fetchone()
    try:
        raw = json.loads(row["data"]) if row else {}
    except ValueError:
        raw = {}
    seen = {str(x).lower() for x in raw.get("auto_seen") or []}
    new = [t for t in titles if t.lower() not in seen]
    if not new:
        return []
    data = get(conn, user_id)
    removed = data["removed"] + [t for t in new if t.lower() not in {x.lower() for x in data["removed"]}]
    data["removed"] = _clean_list(removed, 60)
    data["auto_seen"] = _clean_list(list(raw.get("auto_seen") or []) + new, 100)
    _put(conn, user_id, data)
    return new


def calls_today(conn, user_id: int) -> int:
    day = datetime.now().strftime("%Y-%m-%d")
    row = conn.execute("SELECT COUNT(*) FROM usage WHERE user_id = ? AND kind LIKE 'search_titles%' AND created_at >= ?",
                       (user_id, day)).fetchone()
    return int(row[0] or 0)


def ask_ai(llm, model: str, cfg: dict) -> list[str]:
    s = (cfg or {}).get("search") or {}
    roles = [str(x).strip() for x in (s.get("keywords") or [])[:3] if str(x).strip()]
    skills = [str(x).strip() for x in (s.get("skills") or [])[:12] if str(x).strip()]
    years = ((cfg or {}).get("profile") or {}).get("experience_years")
    out = llm.ask(model=model, system=SYSTEM, effort="low", max_tokens=1000, schema=SCHEMA,
                  user=TASK.format(roles=", ".join(roles) or "(not given)", skills=", ".join(skills) or "(not given)",
                                   experience=f"{years} years" if years not in (None, "") else "not given"))
    if not isinstance(out, dict):
        raise ValueError("Titles must be an object")
    return clean_titles(out.get("titles"))


def store_ai(conn, user_id: int, cfg: dict, titles: list[str]) -> dict:
    data = get(conn, user_id)
    data.update({"ai": titles, "ai_for": signature(cfg), "ai_at": _now()})
    _put(conn, user_id, data)
    return data
