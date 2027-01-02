"""Resume market score: how a resume compares with what real, recent job posts ask of someone like this person.

The "market" is ApplyAlter's shared job pool (thousands of current posts from company career pages, Google Jobs
and job boards). For a role (e.g. MERN developer), an experience level (e.g. 4 years) and cities, we take the
matching posts, read which skills they ask for and how often, and score the resume in five parts:

  skills   35  coverage of the skills these posts ask for, weighted by how often they're asked for
  level    25  what's expected at this experience (a 4-year resume shouldn't read like a fresher's)
  impact   15  results with numbers
  ats      10  readable by applicant-tracking software (contact, sections, length)
  profile  15  summary, projects, links, clear titles with dates

Everything here is plain Python on stored data: free and instant. Honesty rules:
  * the sample size is always shown; filters widen when data is thin, and say so;
  * under MIN_SAMPLE posts, the skills part isn't scored ("not enough data") rather than guessed;
  * a missing skill is suggested as "add it if you have it, otherwise worth learning", never to fake it.
"""
from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from collections import Counter, OrderedDict
from datetime import datetime, timedelta

from . import resume_check, skills as S
from .prefilter import expand_cities, location_ok
from .sources import Job

MIN_SAMPLE = 15          # below this, the skills part isn't scored
GOOD_SAMPLE = 30         # below this, filters are widened
POOL_DAYS = 60           # only posts seen recently count as "the market"
SNIPPET_SOURCES = {"adzuna", "careerjet"}   # short descriptions: skills can't be read reliably
SHOW_SKILLS = 20
MIN_PCT = 8              # skills asked for by fewer posts than this are noise
TAG_PER_REQUEST = 500    # at most this many unread posts are read while a user waits for a score

WEIGHTS = {"skills": 35, "level": 25, "impact": 15, "ats": 10, "profile": 15}

# Skills too common or too generic to define a role (still shown in demand, but not used to pick the role's jobs).
GENERIC = {"Git", "HTML", "CSS", "SQL", "Excel", "Agile", "REST APIs", "Jira", "Postman", "Linux", "Unit testing",
           "Data structures & algorithms", "Design patterns", "Figma", "Statistics", "Security"}
ROLE_STOP = {"developer", "engineer", "dev", "senior", "junior", "sr", "jr", "lead", "stack", "full", "the", "and", "with",
             "years", "year", "of", "experience", "in", "a", "an", "software", "programmer", "specialist"}


# ------------------------------------------------------------------ the pool: read each post's skills once
def tag_pool(conn, batch: int = 500, limit: int | None = None) -> int:
    """Extract skills and experience for pool posts not read yet (new or changed). Returns how many.
    Called after every fetch (so posts are read as they arrive) and, capped by `limit`, before a score."""
    done = 0
    while limit is None or done < limit:
        rows = conn.execute("SELECT job_key, title, description FROM job_pool WHERE tagged = 0 LIMIT ?", (batch,)).fetchall()
        if not rows:
            return done
        updates = []
        for r in rows:
            exp = S.job_experience(r["title"], r["description"])
            updates.append((json.dumps(sorted(S.extract(f"{r['title']}\n{r['description']}"))),
                            exp[0] if exp else None, exp[1] if exp else None, r["job_key"]))
        conn.executemany("UPDATE job_pool SET skills = ?, exp_min = ?, exp_max = ?, tagged = 1 WHERE job_key = ?", updates)
        conn.commit()
        _pool["checked"] = 0.0  # new posts: the next score checks the pool again instead of waiting a minute
        done += len(rows)


# ------------------------------------------------------------------ the pool, kept in memory
# Every score used to read every recent pool post from the database and parse its skills again (thousands of rows,
# hundreds of ms). The pool is the same for everyone and changes only when a fetch adds or refreshes posts, so each
# process keeps one parsed copy and re-reads it when the pool's size or newest post changes (or after POOL_TTL).
# It holds job posts only, never anyone's resume.
POOL_TTL = 600  # seconds: also catches edits that don't change the size or the newest date
POOL_CHECK = 60  # seconds between "did the pool change?" queries (that count alone took ~17 ms on 20k posts)
_pool_lock = threading.Lock()
_pool: dict = {"key": None, "at": 0.0, "checked": 0.0, "floor": None, "rows": []}


def _refresh_pool(conn, since: str) -> None:
    """Re-read the pool copy if the pool changed. One small query when it didn't."""
    floor = since[:10]  # a day's margin is loaded; `since` itself is applied in _pool_rows
    now = time.time()
    if _pool["floor"] == floor and now - _pool["checked"] < POOL_CHECK and now - _pool["at"] < POOL_TTL:
        return
    v = conn.execute("SELECT COUNT(*) AS n, MAX(fetched_at) AS last FROM job_pool WHERE tagged = 1 AND fetched_at >= ?",
                     (floor,)).fetchone()
    key = (v["n"], v["last"], floor)
    if _pool["key"] != key or time.time() - _pool["at"] > POOL_TTL:
        with _pool_lock:
            if _pool["key"] != key or time.time() - _pool["at"] > POOL_TTL:
                rows = conn.execute(
                    f"""SELECT title, company, location, remote, skills, exp_min, exp_max, fetched_at FROM job_pool
                        WHERE tagged = 1 AND fetched_at >= ? AND source NOT IN ({','.join('?' * len(SNIPPET_SOURCES))})""",
                    (floor, *SNIPPET_SOURCES)).fetchall()
                _pool.update(key=key, at=time.time(), floor=floor, rows=[
                    ({k: r[k] for k in ("title", "company", "location", "remote", "exp_min", "exp_max", "fetched_at")},
                     frozenset(json.loads(r["skills"] or "[]"))) for r in rows])
    _pool.update(checked=now, floor=floor)


def _pool_rows(conn, since: str) -> list[tuple[dict, frozenset]]:
    """Tagged, readable pool posts seen since `since`, as (post, skills). Shared: callers must not change them."""
    _refresh_pool(conn, since)
    return [(r, js) for r, js in _pool["rows"] if (r["fetched_at"] or "") >= since]


def pool_version() -> tuple | None:
    """Changes whenever the in-memory pool is re-read: part of a saved score's key."""
    return _pool["key"]


def clear_caches() -> None:
    """Tests: each test empties the database, so nothing read from an earlier one may be reused."""
    _pool.update(key=None, at=0.0, checked=0.0, floor=None, rows=[])
    _scores.clear()


# ------------------------------------------------------------------ who is this person, market-wise
def role_terms(texts: list[str]) -> list[str]:
    words: list[str] = []
    for t in texts:
        for w in re.findall(r"[a-z][a-z0-9.+#-]*", (t or "").lower()):
            if w not in ROLE_STOP and len(w) >= 2 and w not in words:
                words.append(w)
    return words[:12]


def core_skills(resume_skills: set[str], role_text: str) -> set[str]:
    """Skills that define the target role. What the role names wins ("Java Spring" -> Java, Spring Boot; "MERN" ->
    its four), so someone moving from MERN to Java is compared with Java jobs. Only when the role names no skill
    ("Frontend developer") do the resume's own skills decide."""
    implied = {s for s in S.extract(role_text) if s not in GENERIC}
    return implied or {s for s in resume_skills if s not in GENERIC}


def band(years: float | None) -> str:
    if years is None or years < 1.5:
        return "fresher"
    return "mid" if years < 5 else "senior"


# ------------------------------------------------------------------ the market for this person
def _title_pattern(terms: list[str]) -> re.Pattern | None:
    """One regex for all the role's words (a separate search per word per post was most of a score's time)."""
    if not terms:
        return None
    return re.compile(rf"(?<![a-z0-9])(?:{'|'.join(re.escape(w) for w in terms)})(?![a-z0-9])")


def _title_match(title: str, terms: list[str]) -> bool:
    pat = _title_pattern(terms)
    return bool(pat and pat.search((title or "").lower()))


PER_COMPANY = 3  # a company posting 40 similar openings must not decide what "the market" asks for


def _one_voice_per_company(sample: list) -> list:
    seen_titles: set[tuple[str, str]] = set()
    per_company: Counter = Counter()
    out = []
    for r, js in sample:
        company = re.sub(r"[^a-z0-9]", "", (r["company"] or "").lower())
        title = re.sub(r"[^a-z0-9]", "", re.sub(r"\(.*?\)|-.*$", "", (r["title"] or "").lower()))
        if (company, title) in seen_titles or (company and per_company[company] >= PER_COMPANY):
            continue
        seen_titles.add((company, title))
        per_company[company] += 1
        out.append((r, js))
    return out


def market(conn, terms: list[str], core: set[str], years: float | None, search: dict,
           now: datetime | None = None) -> dict:
    """Matching recent posts and what they ask for. Widens filters step by step when there are too few."""
    tag_pool(conn, limit=TAG_PER_REQUEST)  # normally nothing left: posts are read when fetched
    since = ((now or datetime.now()) - timedelta(days=POOL_DAYS)).isoformat(timespec="seconds")
    rows = _pool_rows(conn, since)

    # Title words for the role: what the user typed, plus the names of the role's skills ("MERN" -> react, node...).
    terms = list(dict.fromkeys([*terms, *(re.sub(r"\.js$", "", s.lower()) for s in core)]))
    pat = _title_pattern(terms)
    relevant = []
    for r, js in rows:
        overlap = len(js & core)
        if overlap >= 3 or (pat and (overlap >= 1 or not core) and pat.search((r["title"] or "").lower())):
            relevant.append((r, js))

    places: dict[tuple, bool] = {}  # many posts share a location: check each one once

    def in_place(r) -> bool:
        k = (r["location"] or "", bool(r["remote"]), r["title"] or "")
        if k not in places:
            places[k] = location_ok(Job("pool", "", r["title"] or "", "", r["location"] or "", "", "",
                                        remote=bool(r["remote"])), search)
        return places[k]

    def at_level(r) -> bool:
        if years is None:
            return True
        return r["exp_min"] is not None and r["exp_min"] <= years + 1 and (r["exp_max"] or 99) >= years - 0.5

    steps = [("your role, experience and cities", True, True), ("your role and experience, any location", True, False),
             ("your role in your cities, any experience", False, True), ("your role, anywhere, any experience", False, False)]
    if years is None:
        steps = [s for s in steps if not s[1]]
    sample, used = [], steps[-1]
    for step in steps:
        _, by_level, by_place = step
        sample = [(r, js) for r, js in relevant if (not by_level or at_level(r)) and (not by_place or in_place(r))]
        used = step
        if len(sample) >= GOOD_SAMPLE:
            break

    sample = _one_voice_per_company(sample)
    n = len(sample)
    counts = Counter(s for _, js in sample for s in js)
    demand = [{"skill": s, "pct": round(100 * c / n), "category": S.category(s)}
              for s, c in counts.most_common() if n and 100 * c / n >= MIN_PCT][:SHOW_SKILLS] if n else []

    # Same skills, city by city (only cities with enough posts of their own).
    by_city = []
    top = [d["skill"] for d in demand[:6]]
    for city in (search.get("locations") or [])[:4]:
        names = expand_cities([city])
        sub = [js for r, js in sample if any(c in (r["location"] or "").lower() for c in names)]
        if len(sub) >= MIN_SAMPLE:
            by_city.append({"city": city, "n": len(sub),
                            "pct": {s: round(100 * sum(s in js for js in sub) / len(sub)) for s in top}})
    return {"n": n, "filters": used[0], "by_level": used[1], "by_place": used[2], "demand": demand,
            "by_city": by_city, "enough": n >= MIN_SAMPLE, "sample": sample}


# ------------------------------------------------------------------ scoring
LEVEL_SIGNALS = {
    "fresher": [
        ("projects", r"^\s*(academic |personal |key )?projects?\b", "A Projects section",
         "Add 2-3 projects with what you built, the tech, and a link (GitHub or live)."),
        ("internship", r"\bintern(ship)?\b", "Internship or real-world work",
         "Any internship, freelance or college project for a real user counts. Add it."),
        ("links", r"github\.com/|gitlab\.com/|portfolio|vercel\.app|netlify\.app", "A GitHub or portfolio link",
         "Recruiters check freshers' code. Link your GitHub or a portfolio."),
        ("extra", r"hackathon|open[- ]source|certif|competition|leetcode|codechef|codeforces|kaggle", "Hackathons, open source or certifications",
         "Show initiative outside class: hackathons, open-source PRs, coding profiles or certifications."),
        ("results", r"\d+\s?(%|users|downloads|stars|members|students)", "Results in your projects",
         "Give each project a number: users, stars, speed, accuracy."),
    ],
    "mid": [
        ("ownership", r"\b(owned|led|drove|spearheaded|took ownership|end[- ]to[- ]end|independently|single[- ]handedly)\b",
         "Ownership", "Show features you owned end to end: 'Owned the checkout module from design to release'."),
        ("scale", r"\d[\d,.]*\s?(k|m|lakh|million|crore)?\+?\s?(users|customers|requests|transactions|orders|daily|monthly|rps|qps)",
         "Scale", "Say how big: users, requests a day, data volume."),
        ("performance", r"optimi[sz]|performance|latency|load time|faster|reduced .{0,30}(time|cost|size)",
         "Performance or efficiency wins", "Add a point where you made something faster or cheaper, with the number."),
        ("quality", r"\btest(s|ing)?\b|ci/cd|code review|monitoring|on[- ]call|reliab",
         "Engineering quality", "Mention tests, CI/CD, code reviews or production monitoring you did."),
        ("collab", r"cross[- ]functional|stakeholder|product manager|designers?|clients?|collaborat",
         "Working across teams", "Show you worked with product, design or clients, not only alone."),
    ],
    "senior": [
        ("leadership", r"\b(led a team|led \d+|team of \d+|mentor(ed|ing)?|managed|guided)\b", "Leading or mentoring",
         "Show people you led or mentored: 'Mentored 3 juniors', 'Led a team of 5'."),
        ("architecture", r"architect|system design|designed the|scalab|distributed|migration|re-?architect",
         "Architecture and design decisions", "Describe a system you designed or a big migration you drove, and why."),
        ("scale", r"\d[\d,.]*\s?(k|m|lakh|million|crore)\+?\s?(users|customers|requests|transactions|orders|rps|qps)|high[- ]traffic",
         "Large scale", "Senior roles look for scale: millions of users or requests, big data volumes."),
        ("business", r"revenue|cost|conversion|retention|saved|\bsla\b|uptime|churn",
         "Business impact", "Tie work to business results: revenue, cost saved, conversion, uptime."),
        ("process", r"hiring|interview(ed|s)|roadmap|best practices|standards|process|okr",
         "Shaping the team's way of working", "Mention hiring, roadmaps, standards or processes you set up."),
    ],
}


def _pts(ok: float, weight: float) -> float:
    return round(max(0.0, min(1.0, ok)) * weight, 1)


def score(resume: str, years: float | None, mkt: dict) -> dict:
    text = resume or ""
    low = text.lower()
    have = S.extract(text)
    checks = resume_check.checks(text)
    items = {i["id"]: i for i in checks["items"]}
    actions: list[dict] = []

    # skills (35)
    skills_pts = None
    weighted = [d for d in mkt["demand"] if d["pct"] >= 10]
    if mkt["enough"] and weighted:
        total_w = sum(d["pct"] for d in weighted)
        got = sum(d["pct"] for d in weighted if d["skill"] in have)
        skills_pts = _pts(got / total_w, WEIGHTS["skills"])
        for d in weighted:
            if d["skill"] not in have and d["pct"] >= 25 and len([a for a in actions if a["kind"] == "skill"]) < 5:
                actions.append({
                    "kind": "skill", "key": d["skill"], "gain": round(WEIGHTS["skills"] * d["pct"] / total_w, 1),
                    "title": f"{d['skill']}: {d['pct']}% of these jobs ask for it",
                    "detail": f"If you've used {d['skill']}, add it to your skills and show where (a project or job point). "
                              f"If not, it's one of the most useful things to learn next for these roles.",
                })

    # level (25)
    lvl = band(years)
    signals = LEVEL_SIGNALS[lvl]
    found = [sig for sig in signals if re.search(sig[1], low, re.M)]
    level_pts = _pts(len(found) / len(signals), WEIGHTS["level"])
    for sig in signals:
        if sig not in found:
            actions.append({"kind": "level", "key": sig[0], "gain": round(WEIGHTS["level"] / len(signals), 1),
                            "title": f"{sig[2]}: expected at your level, not visible", "detail": sig[3]})

    # impact (15)
    nums = re.search(r"(\d+)% of bullet points", items["numbers"]["text"])
    share = int(nums.group(1)) / 100 if nums else 0
    weak = 0 if items["weak_starts"]["ok"] else 1
    impact_pts = _pts(min(share / 0.5, 1) - 0.2 * weak, WEIGHTS["impact"])
    if share < 0.5:
        actions.append({"kind": "impact", "key": "numbers", "gain": round(WEIGHTS["impact"] * (0.5 - share) / 0.5, 1),
                        "title": f"Only {round(share * 100)}% of your points show a result with a number",
                        "detail": items["numbers"]["fix"]})
    if weak:
        actions.append({"kind": "impact", "key": "weak_starts", "gain": round(WEIGHTS["impact"] * 0.2, 1), "title": items["weak_starts"]["text"],
                        "detail": items["weak_starts"]["fix"]})

    # ats (10)
    ats_ids = ["email", "phone", "sections", "length", "first_person"]
    ats_ok = [i for i in ats_ids if items[i]["ok"]]
    ats_pts = _pts(len(ats_ok) / len(ats_ids), WEIGHTS["ats"])
    for i in ats_ids:
        if not items[i]["ok"]:
            actions.append({"kind": "ats", "key": i, "gain": round(WEIGHTS["ats"] / len(ats_ids), 1), "title": items[i]["text"],
                            "detail": items[i]["fix"]})

    # profile (15)
    prof = [
        ("summary", bool(re.search(r"^\s*(summary|profile|about( me)?|professional summary|objective)\b", low, re.M))
         or any(len(ln) > 160 for ln in text.splitlines()[:12]), "A short summary at the top",
         "2-3 lines at the top: your role, years, main stack and one standout result."),
        ("projects", bool(re.search(r"^\s*(\w+ )?projects?\b", low, re.M)), "A Projects section",
         "Add your best 2-3 projects (work or personal) with tech and results."),
        ("linkedin", "linkedin.com/in/" in low, "LinkedIn link", items["linkedin"]["fix"]),
        ("github", items["github"]["ok"], "GitHub or portfolio link", items["github"]["fix"]),
        ("titles", bool(S._SPAN.search(text)), "Job titles with dates",
         "Write each job as 'Title, Company (Mon YYYY - Mon YYYY)' so the experience is clear."),
    ]
    prof_ok = [p for p in prof if p[1]]
    profile_pts = _pts(len(prof_ok) / len(prof), WEIGHTS["profile"])
    for p in prof:
        if not p[1]:
            actions.append({"kind": "profile", "key": p[0], "gain": round(WEIGHTS["profile"] / len(prof), 1),
                            "title": f"{p[2]}: missing", "detail": p[3]})

    parts = {"skills": skills_pts, "level": level_pts, "impact": impact_pts, "ats": ats_pts, "profile": profile_pts}
    scored = {k: v for k, v in parts.items() if v is not None}
    max_pts = sum(WEIGHTS[k] for k in scored)
    total = round(100 * sum(scored.values()) / max_pts) if max_pts else 0

    # jobs this resume fits today: covers >= 60% of a post's main skills
    top = {d["skill"] for d in mkt["demand"]}
    fit = 0
    for _, js in mkt["sample"]:
        need = js & top
        if len(need) >= 3 and len(need & have) / len(need) >= 0.6:
            fit += 1

    actions.sort(key=lambda a: -a["gain"])
    return {
        "total": total, "parts": parts, "weights": WEIGHTS, "band": lvl, "years": years,
        "skills_you_have": sorted(have),
        "market": {"n": mkt["n"], "filters": mkt["filters"], "enough": mkt["enough"], "by_city": mkt["by_city"],
                   "demand": [{**d, "have": d["skill"] in have} for d in mkt["demand"]]},
        "fit": {"jobs": fit, "of": mkt["n"]},
        "level_found": [s[2] for s in found],
        "actions": actions[:10],
    }


# A signed-in user's score, kept per process while nothing it depends on changes: the same resume, search and
# experience against the same pool give the same answer, so opening the dashboard again doesn't redo the work.
# Only for the user's own saved resume (never the public page's, which promises nothing is kept).
SCORE_TTL = 1800
_scores: OrderedDict[str, tuple[float, dict]] = OrderedDict()
_SCORES_MAX = 500


def evaluate_saved(conn, resume: str, cfg: dict) -> dict:
    tag_pool(conn, limit=TAG_PER_REQUEST)
    since = (datetime.now() - timedelta(days=POOL_DAYS)).isoformat(timespec="seconds")
    _refresh_pool(conn, since)  # refreshes the pool copy (and its version) when the pool changed
    k = hashlib.sha256(json.dumps([resume, cfg.get("search") or {}, (cfg.get("profile") or {}).get("experience_years"),
                                   pool_version(), since[:10]], sort_keys=True, default=str).encode()).hexdigest()
    hit = _scores.get(k)
    if hit and time.time() - hit[0] < SCORE_TTL:
        _scores.move_to_end(k)
        return json.loads(json.dumps(hit[1]))  # a copy: the caller may add to it
    out = evaluate(conn, resume, cfg)
    _scores[k] = (time.time(), out)
    while len(_scores) > _SCORES_MAX:
        _scores.popitem(last=False)
    return json.loads(json.dumps(out))


def evaluate(conn, resume: str, cfg: dict, years: float | None = None, role_text: str = "") -> dict:
    """Full score for a resume. `years`: the user's stated experience; else read from the resume's dates."""
    s = cfg.get("search", {})
    role_text = role_text or ", ".join(s.get("keywords") or [])
    stated = cfg.get("profile", {}).get("experience_years")
    yrs = years if years is not None else (float(stated) if stated not in (None, "") else S.resume_years(resume))
    have = S.extract(resume)
    terms = role_terms([role_text] + list(s.get("keywords") or []))
    mkt = market(conn, terms, core_skills(have, role_text), yrs, s)
    out = score(resume, yrs, mkt)
    out["role"] = role_text
    out["years_source"] = "stated" if (years is not None or stated not in (None, "")) else ("resume dates" if yrs is not None else "unknown")
    return out
