"""Public job-market pages (/jobs-in/<city>/<role>): what India's recent job posts in one role and city look like.

Built from the shared job pool (agent/jobpool.py), the same data the resume market score reads (agent/market.py).
Each page shows counts, the skills posts ask for, experience levels, hiring companies and links to the latest
original posts. Job descriptions are never republished: only facts we counted and a link out.

Honesty and quality rules (thin or stale pages hurt the whole site in search):
  * only posts seen by a search in the last WINDOW_DAYS count as "open";
  * a company's 40 copies of one opening count once (company + title), and at most PER_COMPANY of a company's
    posts shape the skill numbers (market._one_voice_per_company);
  * a page is indexable only with INDEX_MIN_JOBS openings from INDEX_MIN_COMPANIES companies; below that it
    still renders for visitors but is noindex and stays out of the sitemap; with no openings it is a 404;
  * skill percentages are shown only when SKILL_MIN_SAMPLE posts have readable descriptions.

Everything is computed in one pass over the pool and cached for CACHE_TTL, per database scope. Kept out of the
SEO bootstrap (which the middleware calls with a 1 s timeout): the sitemap reads sitemap_entries separately.
"""
from __future__ import annotations

import json
import math
import re
import threading
import time
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from . import db, skills as S
from .market import SNIPPET_SOURCES, _one_voice_per_company

WINDOW_DAYS = 30
INDEX_MIN_JOBS = 15
INDEX_MIN_COMPANIES = 5
SKILL_MIN_SAMPLE = 10
SHOW_SKILLS = 12
SHOW_COMPANIES = 12
SHOW_JOBS = 15
MIN_SKILL_PCT = 8
CACHE_TTL = 3 * 3600
RESUME_KEYWORDS_MIN_SKILLS = 5   # /resume-keywords/<role> is indexed only with this many skills (frontend MIN_SKILLS)


@dataclass(frozen=True)
class Role:
    slug: str
    name: str          # "React Developer"
    rx: re.Pattern


def _role(slug: str, name: str, pattern: str) -> Role:
    return Role(slug, name,
                re.compile(rf"(?<![a-z0-9])(?:{pattern})(?![a-z0-9])", re.I))


# A job can be in several roles ("Senior React Developer" is a React and a Frontend job). Patterns read the title only.
ROLES: tuple[Role, ...] = (
    _role("react-developer", "React Developer", r"react(?:\.?js)?(?! native)"),
    _role("angular-developer", "Angular Developer", r"angular(?:\.?js)?"),
    _role("node-developer", "Node.js Developer", r"node(?:\.?js)?"),
    _role("python-developer", "Python Developer", r"python|django|flask|fastapi"),
    _role("java-developer", "Java Developer", r"java(?!script)|spring boot|j2ee"),
    _role("dotnet-developer", ".NET Developer", r"\.net|dot ?net|c#|asp\.net"),
    _role("php-developer", "PHP Developer", r"php|laravel|wordpress"),
    _role("flutter-developer", "Flutter Developer", r"flutter"),
    _role("android-developer", "Android Developer", r"android"),
    _role("ios-developer", "iOS Developer", r"ios|swift"),
    _role("frontend-developer", "Frontend Developer", r"front[- ]?end|ui developer|ui engineer|react(?:\.?js)?(?! native)|angular|vue(?:\.?js)?"),
    _role("backend-developer", "Backend Developer", r"back[- ]?end|api developer|node(?:\.?js)?|golang|go developer"),
    _role("full-stack-developer", "Full Stack Developer", r"full[- ]?stack|mern|mean stack"),
    _role("mobile-app-developer", "Mobile App Developer", r"mobile|android|ios|flutter|react native|app developer"),
    _role("software-engineer", "Software Engineer", r"software (?:engineer|developer)|sde(?:[- ]?(?:1|2|3|i|ii|iii))?|programmer"),
    _role("data-analyst", "Data Analyst", r"data analyst|business intelligence|bi (?:analyst|developer)|power ?bi|tableau"),
    _role("data-scientist", "Data Scientist", r"data scien(?:tist|ce)"),
    _role("data-engineer", "Data Engineer", r"data engineer|etl developer|big data"),
    _role("ai-ml-engineer", "AI / ML Engineer", r"machine learning|ml engineer|ai engineer|ai/ml|ml/ai|deep learning|nlp|computer vision|llm|gen ?ai|generative ai"),
    _role("devops-engineer", "DevOps Engineer", r"devops|dev ops|sre|site reliability|platform engineer|cloud engineer|kubernetes"),
    _role("qa-engineer", "QA / Test Engineer", r"qa|quality assurance|test(?:ing)? engineer|sdet|tester|automation test(?:ing|er)?"),
    _role("ui-ux-designer", "UI/UX Designer", r"ui ?/ ?ux|ux|ui designer|product designer|visual designer"),
    _role("product-manager", "Product Manager", r"product manager|product owner|associate product manager|apm"),
    _role("business-analyst", "Business Analyst", r"business analyst"),
    _role("cyber-security", "Cyber Security", r"cyber ?security|security (?:analyst|engineer)|soc analyst|penetration|infosec"),
    _role("salesforce-developer", "Salesforce Developer", r"salesforce"),
    _role("sales-executive", "Sales / Business Development", r"sales|business development|bde|bdm|account executive|inside sales"),
    _role("digital-marketing", "Digital Marketing", r"digital marketing|seo|sem|performance marketing|social media|content writer|marketing"),
    _role("hr-recruiter", "HR / Recruiter", r"hr|human resources?|recruiter|talent acquisition|hrbp"),
    _role("accountant", "Accounts / Finance", r"accountant|accounts|finance (?:executive|analyst)|financial analyst|audit(?:or)?|tax"),
    _role("customer-support", "Customer Support", r"customer (?:support|service|success|care)|support (?:executive|associate)|call cent(?:er|re)|bpo"),
)
ROLE_BY_SLUG = {r.slug: r for r in ROLES}


@dataclass(frozen=True)
class City:
    slug: str
    name: str
    rx: re.Pattern | None   # None: a pseudo-city decided in _cities_of


def _city(slug: str, name: str, *names: str) -> City:
    return City(slug, name, re.compile(rf"(?<![a-z])(?:{'|'.join(re.escape(n) for n in names)})(?![a-z])", re.I))


CITIES: tuple[City, ...] = (
    City("india", "India", None),           # every India post (and India-friendly remote)
    _city("bangalore", "Bangalore", "bangalore", "bengaluru"),
    _city("hyderabad", "Hyderabad", "hyderabad", "secunderabad"),
    _city("pune", "Pune", "pune"),
    _city("chennai", "Chennai", "chennai", "madras"),
    _city("mumbai", "Mumbai", "mumbai", "bombay", "navi mumbai", "thane"),
    _city("delhi", "Delhi", "delhi", "new delhi", "delhi ncr"),
    _city("gurgaon", "Gurgaon", "gurgaon", "gurugram"),
    _city("noida", "Noida", "noida", "greater noida"),
    _city("kolkata", "Kolkata", "kolkata", "calcutta"),
    _city("ahmedabad", "Ahmedabad", "ahmedabad", "gandhinagar"),
    _city("jaipur", "Jaipur", "jaipur"),
    _city("kochi", "Kochi", "kochi", "cochin", "trivandrum", "thiruvananthapuram"),
    _city("chandigarh", "Chandigarh", "chandigarh", "mohali", "panchkula"),
    _city("indore", "Indore", "indore"),
    _city("coimbatore", "Coimbatore", "coimbatore"),
    City("remote", "Remote", None),         # remote posts open to people in India
)
CITY_BY_SLUG = {c.slug: c for c in CITIES}
_INDIA = re.compile(r"(?<![a-z])india(?![a-z])", re.I)
# Remote posts that people in India can take (same idea as prefilter._INDIA_OK).
_REMOTE_OK = re.compile(r"(?<![a-z])(india|apac|asia|worldwide|anywhere|global(ly)?)(?![a-z])", re.I)


def _cities_of(location: str, remote: bool) -> list[str]:
    loc = location or ""
    found = [c.slug for c in CITIES if c.rx is not None and c.rx.search(loc)]
    is_remote = remote or bool(re.search(r"(?<![a-z])remote(?![a-z])", loc, re.I))
    remote_ok = is_remote and (bool(_REMOTE_OK.search(loc)) or bool(found))
    if remote_ok:
        found.append("remote")
    if found or _INDIA.search(loc):
        found.append("india")
    return found


def roles_of(title: str) -> list[str]:
    return [r.slug for r in ROLES if r.rx.search(title or "")]


def _norm(s: str | None) -> str:
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def _level(exp_min: float | None) -> str:
    if exp_min is None:
        return "unknown"
    if exp_min <= 1:
        return "fresher"
    return "mid" if exp_min < 5 else "senior"


# ------------------------------------------------------------------ one pass over the pool
def _page(city: City, role: Role, rows: list[Any]) -> dict[str, Any]:
    # Openings: one per company + title, newest sighting first.
    rows = sorted(rows, key=lambda r: r["first_seen"] or "", reverse=True)
    openings: dict[tuple[str, str], Any] = {}
    for r in rows:
        openings.setdefault((_norm(r["company"]), _norm(r["title"])), r)
    uniq = list(openings.values())
    companies = Counter((r["company"] or "").strip() for r in uniq if (r["company"] or "").strip())

    # Skills: only posts with full descriptions, at most PER_COMPANY voices per company.
    readable = [(r, set(json.loads(r["skills"] or "[]"))) for r in uniq if r["source"] not in SNIPPET_SOURCES]
    voices = _one_voice_per_company([(r, js) for r, js in readable if js])
    n_sk = len(voices)
    skills: list[dict[str, Any]] = []
    if n_sk >= SKILL_MIN_SAMPLE:
        counts = Counter(s for _, js in voices for s in js)
        skills = [{"skill": s, "pct": round(100 * c / n_sk), "category": S.category(s)}
                  for s, c in counts.most_common() if 100 * c / n_sk >= MIN_SKILL_PCT][:SHOW_SKILLS]

    levels = Counter(_level(r["exp_min"]) for r in uniq)
    n = len(uniq)
    return {
        "city": {"slug": city.slug, "name": city.name},
        "role": {"slug": role.slug, "name": role.name},
        "openings": n,
        "companies": len(companies),
        "levels": {k: levels.get(k, 0) for k in ("fresher", "mid", "senior", "unknown")},
        "skills": skills,
        "skills_sample": n_sk,
        "top_companies": [{"name": c, "openings": k} for c, k in companies.most_common(SHOW_COMPANIES)],
        "latest": [
            {"title": r["title"], "company": r["company"] or "", "location": r["location"] or "",
             "url": r["url"] or "", "first_seen": r["first_seen"], "level": _level(r["exp_min"])}
            for r in uniq[:SHOW_JOBS] if (r["url"] or "").startswith(("http://", "https://"))
        ],
        "indexable": n >= INDEX_MIN_JOBS and len(companies) >= INDEX_MIN_COMPANIES,
    }


def build(conn, now: datetime | None = None) -> dict[str, Any]:
    now = now or datetime.now()
    since = (now - timedelta(days=WINDOW_DAYS)).isoformat(timespec="seconds")
    buckets: dict[tuple[str, str], list[Any]] = {}
    for r in conn.execute(
        """SELECT title, company, location, url, remote, skills, exp_min, source, first_seen
           FROM job_pool WHERE fetched_at >= ?""", (since,)):
        role_slugs = roles_of(r["title"])
        if not role_slugs:
            continue
        for c in _cities_of(r["location"], bool(r["remote"])):
            for rs in role_slugs:
                buckets.setdefault((c, rs), []).append(r)

    pages: dict[tuple[str, str], dict[str, Any]] = {}
    while buckets:
        key, rs = buckets.popitem()
        pages[key] = _page(CITY_BY_SLUG[key[0]], ROLE_BY_SLUG[key[1]], rs)
    return {"pages": pages, "updated_at": now.isoformat(timespec="seconds")}


_LOCK = threading.Lock()
_REBUILD_LOCK = threading.Lock()
_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_VERSION = 0


def snapshot(conn) -> dict[str, Any]:
    key = db.scope()
    with _LOCK:
        hit = _CACHE.get(key)
        if hit and time.monotonic() < hit[0]:
            return hit[1]
    # Single-flight: only one thread scans job_pool on a cache miss instead of every concurrent request.
    with _REBUILD_LOCK:
        with _LOCK:
            hit = _CACHE.get(key)
            if hit and time.monotonic() < hit[0]:
                return hit[1]
            ver = _VERSION
        data = build(conn)
        with _LOCK:
            if _VERSION == ver:
                _CACHE[key] = (time.monotonic() + CACHE_TTL, data)
        return data


def reset_cache() -> None:
    global _VERSION
    with _LOCK:
        _CACHE.clear()
        _VERSION += 1


# ------------------------------------------------------------------ what the public API serves
# Approximate city centers (lat, lon) for near-to-far job sorting on the logged-out preview and starter seed.
CITY_COORDS: dict[str, tuple[float, float]] = {
    "bangalore": (12.9716, 77.5946),
    "hyderabad": (17.3850, 78.4867),
    "pune": (18.5204, 73.8567),
    "chennai": (13.0827, 80.2707),
    "mumbai": (19.0760, 72.8777),
    "delhi": (28.6139, 77.2090),
    "gurgaon": (28.4595, 77.0266),
    "noida": (28.5355, 77.3910),
    "kolkata": (22.5726, 88.3639),
    "ahmedabad": (23.0225, 72.5714),
    "jaipur": (26.9124, 75.7873),
    "kochi": (9.9312, 76.2673),
    "chandigarh": (30.7333, 76.7794),
    "indore": (22.7196, 75.8577),
    "coimbatore": (11.0168, 76.9558),
}


def _distance_km(a: str, b: str) -> int | None:
    ca, cb = CITY_COORDS.get(a), CITY_COORDS.get(b)
    if not ca or not cb:
        return None
    if a == b:
        return 0
    lat1, lon1, lat2, lon2 = map(math.radians, (ca[0], ca[1], cb[0], cb[1]))
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return int(round(6371 * 2 * math.asin(min(1.0, math.sqrt(h)))))


def match_city_slug(raw_name: str | None) -> str | None:
    """Map a GeoIP city/region name (e.g. 'Bengaluru', 'Gurugram', 'New Delhi') to one of CITIES."""
    text = (raw_name or "").strip()
    if not text:
        return None
    low = text.lower()
    if low in CITY_BY_SLUG and low not in ("india", "remote"):
        return low
    for c in CITIES:
        if c.rx is not None and c.rx.search(text):
            return c.slug
    return None


def _cities_by_distance(anchor: str | None) -> list[str]:
    physical = [c.slug for c in CITIES if c.slug not in ("india", "remote")]
    if not anchor or anchor not in CITY_COORDS:
        return physical
    return sorted(physical, key=lambda s: (_distance_km(anchor, s) or 99999, s))


def _tier_key(item_city: str, anchor: str | None) -> tuple[int, int]:
    """Ranking order: 0 = same city, 1 = nearby cities (km asc), 2 = remote, 3 = rest of India."""
    if item_city == "remote":
        return (2, 0)
    if anchor and item_city == anchor:
        return (0, 0)
    if anchor and anchor in CITY_COORDS and item_city in CITY_COORDS:
        dist = _distance_km(anchor, item_city)
        if dist is not None and dist <= 450:
            return (1, dist)
        return (3, dist if dist is not None else 99999)
    return (3, 99999)


def jobs_preview(conn, role_slug: str | None = None, city_slug: str | None = None,
                 detected_city: str | None = None, limit: int = 3) -> dict[str, Any]:
    """Public live job preview for /signup: no login, no AI cost, NO apply URLs leaked.
    Orders openings near -> nearby (km) -> remote -> rest of India."""
    limit = max(1, min(limit, 6))
    snap = snapshot(conn)
    pages = snap["pages"]

    # Dynamic role chips: highest opening counts across India so no chip shows 0 jobs.
    role_counts = Counter()
    city_counts = Counter()
    for (cs, rs), p in pages.items():
        if cs == "india":
            role_counts[rs] += p["openings"]
        elif cs != "remote":
            city_counts[cs] += p["openings"]

    top_roles = [
        {"slug": rs, "name": ROLE_BY_SLUG[rs].name, "openings": n}
        for rs, n in role_counts.most_common(8) if rs in ROLE_BY_SLUG and n > 0
    ]
    eff_role = role_slug if role_slug in ROLE_BY_SLUG else (top_roles[0]["slug"] if top_roles else "frontend-developer")

    det_slug = match_city_slug(detected_city)
    eff_city = city_slug if city_slug in CITY_BY_SLUG else (det_slug or "india")
    anchor = eff_city if eff_city in CITY_COORDS else det_slug

    # City chips ordered nearest-first from the visitor's city (always include Remote + top active cities).
    ordered_physical = _cities_by_distance(anchor)
    top_city_slugs: list[str] = []
    if eff_city in CITY_COORDS:
        top_city_slugs.append(eff_city)
    for cs in ordered_physical:
        if cs not in top_city_slugs and city_counts[cs] > 0:
            top_city_slugs.append(cs)
        if len(top_city_slugs) >= 5:
            break
    if not top_city_slugs:
        top_city_slugs = [cs for cs, _ in city_counts.most_common(5)]
    top_cities = [
        {"slug": cs, "name": CITY_BY_SLUG[cs].name,
         "distance_km": _distance_km(anchor, cs) if anchor and cs in CITY_COORDS else None,
         "openings": city_counts[cs]}
        for cs in top_city_slugs if cs in CITY_BY_SLUG
    ]
    rem_page = pages.get(("remote", eff_role))
    top_cities.append({"slug": "remote", "name": "Remote", "distance_km": None,
                       "openings": rem_page["openings"] if rem_page else 0})

    # Collect unique openings across candidate buckets sorted near -> far.
    seen: set[tuple[str, str]] = set()
    candidates: list[dict[str, Any]] = []
    exact_page = pages.get((eff_city, eff_role))
    exact_count = exact_page["openings"] if exact_page else 0
    widened = False

    def _add_bucket(cs: str) -> None:
        p = pages.get((cs, eff_role))
        if not p:
            return
        for j in p["latest"]:
            key = (_norm(j["company"]), _norm(j["title"]))
            if key in seen:
                continue
            seen.add(key)
            tier, dist = _tier_key(cs, anchor)
            candidates.append({
                "title": j["title"],
                "company": j["company"],
                "location": j["location"] or CITY_BY_SLUG[cs].name,
                "city_slug": cs,
                "city_name": CITY_BY_SLUG[cs].name,
                "distance_km": dist if cs not in ("india", "remote") and anchor in CITY_COORDS else None,
                "nearby": tier == 0 or (tier == 1 and dist <= 120),
                "remote": cs == "remote",
                "level": j["level"],
                "first_seen": j["first_seen"],
                "_tier": tier,
                "_dist": dist,
            })

    if eff_city == "remote":
        _add_bucket("remote")
        if len(candidates) < limit:
            widened = True
            for cs in ordered_physical:
                _add_bucket(cs)
    elif eff_city == "india":
        for cs in ordered_physical:
            _add_bucket(cs)
        _add_bucket("remote")
    else:
        _add_bucket(eff_city)
        if exact_count < limit:
            widened = True
        # Always include nearby + remote + rest of India for tier-ordered fallback / depth.
        for cs in ordered_physical:
            if cs != eff_city:
                _add_bucket(cs)
        _add_bucket("remote")

    # Sort by tier asc, distance km asc, then newest first_seen (ISO descending, safe against bad dates).
    candidates.sort(key=lambda x: x.get("first_seen") or "", reverse=True)
    candidates.sort(key=lambda x: (x["_tier"], x["_dist"]))
    india_page = pages.get(("india", eff_role))
    # Widened to nearby cities + all of India: the real number is the all-India count (the candidates list keeps
    # only each city's latest few, so its length was not a count of openings).
    if exact_page and not widened:
        total = exact_page["openings"]
    elif india_page:
        total = max(india_page["openings"], len(candidates))
    else:
        total = len(candidates)
    companies = exact_page["companies"] if (exact_page and not widened) else len({j["company"].strip().lower() for j in candidates if j["company"]})
    skill_src = exact_page if (exact_page and exact_page["skills"]) else india_page
    skills = [s["skill"] for s in (skill_src["skills"][:5] if skill_src else [])]

    widened_label = ""
    if widened and eff_city in CITY_BY_SLUG and eff_city not in ("india", "remote"):
        widened_label = f"Showing {CITY_BY_SLUG[eff_city].name} + nearby & remote"
    elif eff_city == "india" and det_slug:
        widened_label = f"Ordered nearest to {CITY_BY_SLUG[det_slug].name}"

    out_jobs = [
        {k: v for k, v in j.items() if not k.startswith("_")}
        for j in candidates[:limit]
    ]
    return {
        "roles": top_roles,
        "cities": top_cities,
        "selected": {
            "role": eff_role,
            "role_name": ROLE_BY_SLUG[eff_role].name if eff_role in ROLE_BY_SLUG else eff_role,
            "city": eff_city,
            "city_name": CITY_BY_SLUG[eff_city].name if eff_city in CITY_BY_SLUG else eff_city,
            "detected_city": CITY_BY_SLUG[det_slug].name if det_slug else None,
            "detected_slug": det_slug,
            "widened": widened,
            "widened_label": widened_label,
        },
        "total": total,
        "companies": companies,
        "skills": skills,
        "jobs": out_jobs,
        "more_count": max(0, total - len(out_jobs)),
        "updated_at": snap["updated_at"],
    }


def seed_starter_jobs(conn, uid: int, role_slug: str | None, city_slug: str | None,
                      detected_city: str | None = None, limit: int = 18) -> int:
    """Seed real matching jobs from job_pool into a new user's jobs table (near -> far, zero AI cost).
    Skips anything already present so calling it twice is harmless."""
    from .sources import Job as SourceJob

    role = ROLE_BY_SLUG.get(role_slug or "")
    if not role:
        return 0
    anchor = city_slug if city_slug in CITY_COORDS else match_city_slug(detected_city)
    since = (datetime.now() - timedelta(days=WINDOW_DAYS)).isoformat(timespec="seconds")
    rows = conn.execute(
        # light columns only: descriptions (the big part) are read below for the ~18 picked rows
        """SELECT job_key, title, company, location, url, remote
           FROM job_pool WHERE fetched_at >= ? ORDER BY first_seen DESC LIMIT 1200""",
        (since,),
    ).fetchall()
    matched = []
    seen_ct: set[tuple[str, str]] = set()
    for r in rows:
        if not role.rx.search(r["title"] or ""):
            continue
        url = (r["url"] or "").strip()
        if not url.startswith(("http://", "https://")):
            continue
        ct = (_norm(r["company"]), _norm(r["title"]))
        if ct in seen_ct:
            continue
        cs_list = _cities_by_tier_input(r["location"], bool(r["remote"]))
        if not cs_list:
            continue
        best_tier = min(_tier_key(cs, anchor) for cs in cs_list)
        if city_slug == "remote" and "remote" in cs_list:
            best_tier = (0, 0)
        seen_ct.add(ct)
        matched.append((best_tier, r))
    matched.sort(key=lambda x: x[0])
    picked = [r["job_key"] for _, r in matched[:limit]]
    if not picked:
        return 0
    full = {r["job_key"]: r for r in conn.execute(
        f"""SELECT job_key, source, title, company, location, url, description, salary, posted, remote, skills,
                   first_seen FROM job_pool WHERE job_key IN ({",".join("?" * len(picked))})""",
        picked).fetchall()}

    # skill_matches = the USER's skills this post asks for (as every other search fills it), not the post's own
    # list: that showed "matches" the person never claimed and pushed these jobs up the scoring order.
    import copy

    from . import account
    from .config import blank_template_search
    from .prefilter import skill_matches

    # the starter template's skills (React...) aren't the person's: blank_template_search empties them
    my_cfg = blank_template_search(copy.deepcopy(account.context(conn, uid).cfg))
    my_skills = (my_cfg.get("search") or {}).get("skills") or []
    inserted = 0
    for key in picked:
        r = full.get(key)
        if r is None:
            continue
        job_obj = SourceJob(
            source=r["source"] or "pool",
            source_id=r["job_key"],
            title=r["title"] or "",
            company=r["company"] or "",
            location=r["location"] or "",
            url=r["url"] or "",
            description=(r["description"] or "")[:20000],
            salary=r["salary"] or "",
            posted=r["posted"] or (r["first_seen"] or "")[:10],
            remote=bool(r["remote"]),
        )
        before = conn.execute("SELECT 1 FROM jobs WHERE user_id = ? AND job_key = ?", (uid, job_obj.key)).fetchone()
        if not before:
            db.insert_job(conn, uid, job_obj, skill_matches(job_obj, my_skills) if my_skills else [])
            inserted += 1
    return inserted


def _cities_by_tier_input(location: str | None, remote: bool) -> list[str]:
    cs = _cities_of(location or "", remote)
    return [c for c in cs if c != "india"] or cs


def _summary(p: dict[str, Any]) -> dict[str, Any]:
    return {"city": p["city"], "role": p["role"], "openings": p["openings"], "companies": p["companies"],
            "indexable": p["indexable"]}


def index(conn) -> dict[str, Any]:
    """Every city with its roles (most openings first). Cities with no indexable page are still listed, marked."""
    snap = snapshot(conn)
    cities = []
    for c in CITIES:
        roles = sorted((_summary(p) for (cs, _), p in snap["pages"].items() if cs == c.slug),
                       key=lambda s: -s["openings"])
        if roles:
            cities.append({"slug": c.slug, "name": c.name, "roles": roles,
                           "indexable": any(r["indexable"] for r in roles)})
    return {"cities": cities, "updated_at": snap["updated_at"],
            "rules": {"window_days": WINDOW_DAYS, "index_min_jobs": INDEX_MIN_JOBS,
                      "index_min_companies": INDEX_MIN_COMPANIES}}


def city_page(conn, city_slug: str) -> dict[str, Any] | None:
    city = CITY_BY_SLUG.get(city_slug)
    if not city:
        return None
    snap = snapshot(conn)
    roles = sorted((_summary(p) for (cs, _), p in snap["pages"].items() if cs == city.slug), key=lambda s: -s["openings"])
    if not roles:
        return None
    pages = snap["pages"]
    return {"city": {"slug": city.slug, "name": city.name}, "roles": roles,
            "indexable": any(r["indexable"] for r in roles), "updated_at": snap["updated_at"],
            "other_cities": [{"slug": c.slug, "name": c.name} for c in CITIES
                             if c.slug != city.slug and any(cs == c.slug and p["indexable"] for (cs, _), p in pages.items())]}


def role_city_page(conn, city_slug: str, role_slug: str) -> dict[str, Any] | None:
    snap = snapshot(conn)
    page = snap["pages"].get((city_slug, role_slug))
    if not page:
        return None
    pages = snap["pages"]
    same_role = sorted((_summary(p) for (cs, rs), p in pages.items() if rs == role_slug and cs != city_slug and p["indexable"]),
                       key=lambda s: -s["openings"])[:12]
    same_city = sorted((_summary(p) for (cs, rs), p in pages.items() if cs == city_slug and rs != role_slug and p["indexable"]),
                       key=lambda s: -s["openings"])[:12]
    return {**page, "updated_at": snap["updated_at"], "window_days": WINDOW_DAYS,
            "same_role_other_cities": same_role, "same_city_other_roles": same_city}


def sitemap_entries(conn, base: str) -> list[dict[str, Any]]:
    """Indexable role pages, their city hubs and the /jobs-in index."""
    snap = snapshot(conn)
    stamp = snap["updated_at"]
    out: list[dict[str, Any]] = []
    hubs: set[str] = set()
    for (cs, rs), p in sorted(snap["pages"].items(), key=lambda kv: -kv[1]["openings"]):
        if not p["indexable"]:
            continue
        hubs.add(cs)
        out.append({"url": f"{base}/jobs-in/{cs}/{rs}", "lastModified": stamp, "changeFrequency": "daily",
                    "priority": 0.7, "slug": f"/jobs-in/{cs}/{rs}",
                    "title": f"{p['role']['name']} jobs in {p['city']['name']}"})
    # /resume-keywords/<role>: India-wide pages with enough skills (same rule as the page's MIN_SKILLS).
    kw = [(rs, p) for (cs, rs), p in snap["pages"].items()
          if cs == "india" and p["indexable"] and len(p.get("skills") or []) >= RESUME_KEYWORDS_MIN_SKILLS]
    if kw:
        out.append({"url": f"{base}/resume-keywords", "lastModified": stamp, "changeFrequency": "weekly",
                    "priority": 0.7, "slug": "/resume-keywords", "title": "Resume keywords by role"})
        for rs, p in sorted(kw, key=lambda kv: -kv[1]["openings"]):
            out.append({"url": f"{base}/resume-keywords/{rs}", "lastModified": stamp, "changeFrequency": "weekly",
                        "priority": 0.7, "slug": f"/resume-keywords/{rs}",
                        "title": f"{p['role']['name']} resume keywords"})
    if hubs:
        out.insert(0, {"url": f"{base}/jobs-in", "lastModified": stamp, "changeFrequency": "daily", "priority": 0.8,
                       "slug": "/jobs-in", "title": "Jobs by city and role"})
        for cs in sorted(hubs):
            out.insert(1, {"url": f"{base}/jobs-in/{cs}", "lastModified": stamp, "changeFrequency": "daily",
                           "priority": 0.75, "slug": f"/jobs-in/{cs}", "title": f"Jobs in {CITY_BY_SLUG[cs].name}"})
    return out
