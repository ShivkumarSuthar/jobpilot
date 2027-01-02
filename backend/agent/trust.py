"""Fake-hiring check: is there a real opening behind a job post?

Two kinds of fake hiring are looked for:
  * scam   - the "employer" is after money or personal data (fees, WhatsApp-only contact, ...)
  * ghost  - a real company, but probably nobody is being hired (evergreen posts, open for months, reposted)

Every label comes with the reasons that produced it. Nothing here can *prove* a post is real or fake,
so the wording in the UI is always "risk" / "possible", never a verdict.

Signals used (all free, no AI):
  * where the job came from (a company's own hiring system vs. a job board / aggregator)
  * the text of the post (fee requests, off-platform contact, "talent pool" wording, ...)
  * how long the shared job pool has seen it, and how often the same role appears (pool-wide)
  * reports from users
plus red flags the AI noticed while scoring (no extra AI call; see scorer.SCORE_SCHEMA).
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone

from . import memo

_FLAGS_MEMO = memo.new()   # text_flags, by post text
_AGENCY_MEMO = memo.new()  # agency_reason, by company + text

# Jobs from these come straight from the employer's own applicant-tracking system:
# only the company itself can publish there.
COMPANY_BOARDS = {"greenhouse", "lever", "ashby", "recruitee", "smartrecruiters", "workable"}
# Zoho Recruit is also sold to staffing agencies, so a post there doesn't prove who the employer is.
SHARED_BOARDS = {"zoho"}

# These APIs return only a snippet of the description, so "very little detail" says nothing about the post.
SNIPPET_SOURCES = {"adzuna", "jooble", "dataforseo", "careerjet", "alert"}

LEVELS = ("scam", "ghost", "caution", "unverified", "verified")  # worst first

OPEN_LONG_DAYS = 60       # still listed after this many days -> worth a caution (hard-to-fill roles exist)
GHOST_DAYS = 180          # ... after this many -> possible ghost job (perpetual "evergreen" opening)
MANY_LOCATIONS = 8        # same company + title listed in this many places -> possible ghost job
REPORTS_FOR_SCAM = 2      # scam reports from this many different users -> scam risk for everyone

_I = re.IGNORECASE
# "scam" needs clear evidence: the applicant is asked for money, ID/OTP, or the classic cheque trick.
# Weaker signs that real (often small) employers also show are only a "caution".
SCAM_PATTERNS: list[tuple[re.Pattern, str, str]] = [
    (re.compile(r"\b(registration|training|joining|onboarding|processing|application|security|kit|interview)"
                r"[\s-]+(fees?|charges?|deposit)\b", _I), "scam", "Asks the applicant to pay a fee"),
    (re.compile(r"\b(refundable|security)\s+deposit\b|\b(you|candidates?|applicants?)\s+(will\s+)?(need\s+to\s+|"
                r"must\s+|have\s+to\s+)?pay\s+(a|an|the|rs\.?|inr|₹|\$|\d|for|money|amount)\b", _I), "scam", "Asks the applicant to pay a fee"),
    (re.compile(r"\b(send|mail)\s+you\s+a\s+(check|cheque)\b|\b(buy|purchase)\b.{0,30}\bgift\s?cards?\b", _I),
     "scam", "Mentions sending you a cheque or buying gift cards (a common scam pattern)"),
    (re.compile(r"\b(send|share|submit|provide)\b.{0,40}\b(aadhaar|aadhar|pan\s+card|bank\s+(account\s+)?details|"
                r"otp)\b", _I), "scam", "Asks for ID, bank details or OTP up front"),
    (re.compile(r"\b(typing|copy[\s-]?paste|form[\s-]?filling|sms[\s-]?sending|ad[\s-]?posting|captcha)\s+"
                r"(job|work)\b", _I), "caution", "Typing / copy-paste / form-filling \"job\""),
    (re.compile(r"\b(daily|same[\s-]day)\s+(payment|payout)\b", _I), "caution", "Promises daily payment"),
    (re.compile(r"\bno\s+interview\b|\bwithout\s+(any\s+)?interview\b", _I), "caution", "Says there is no interview"),
    (re.compile(r"\b(contact|message|msg|apply|send|reach|ping|text|dm|call)\b[^.\n]{0,30}\b(on|via|through|at)\s+"
                r"(whats\s?app|telegram)\b|\b(whats\s?app|telegram)[ \t]*(no\.?|number|:)?[ \t]*\+?\d{5}", _I),
     "caution", "Gives WhatsApp / Telegram as a contact"),
]
# A fee sentence that is negated or about agencies is the opposite of a scam sign
# ("we will never ask you to pay", "we do not pay agency fees").
_NEGATED = re.compile(r"\b(no|not|never|without|free|don'?t|doesn'?t|won'?t|will\s+not)\b|n't\b", _I)
_AGENCY = re.compile(r"\b(agenc(y|ies)|recruiters?|third[\s-]party|placement)\b", _I)
PERSONAL_EMAIL = re.compile(r"[\w.+-]+@(gmail|yahoo|hotmail|outlook|rediffmail|ymail|proton)\.[a-z.]+", _I)

GHOST_PATTERNS: list[tuple[re.Pattern, str]] = [
    (re.compile(r"\btalent\s+(pool|community|network|pipeline)\b", _I), "Says it is for a \"talent pool\""),
    (re.compile(r"\bfuture\s+(opportunit|opening|role|position|vacanc)", _I), "Collects CVs for future openings"),
    (re.compile(r"\b(always|continuously|constantly)\s+(accepting|looking|hiring|recruiting)\b|\bevergreen\b|"
                r"\bgeneral\s+application\b|\bexpression\s+of\s+interest\b|\bspeculative\s+application\b|"
                r"\bno\s+(current\s+)?(open|specific)\s+(role|position|opening)s?\b", _I),
     "Evergreen / general application, not a specific opening"),
]
UNKNOWN_COMPANY = {"", "confidential", "unknown", "n/a", "na", "company", "hiring company", "private", "undisclosed"}

# ------------------------------------------------------------------ recruitment agencies / consultancies
# A job posted by a middleman (staffing firm, placement consultancy) for an unnamed client. Not a scam sign by
# itself, but users often want only the hiring company's own posts ("Direct companies only" filter).
# Deliberately strict: "Consulting" alone is NOT an agency (TCS, Deloitte, Accenture hire directly).
AGENCY_NAME = re.compile(
    r"\b(staffing|manpower|placements?|recruitment|recruiters|recruiting\s+(services|solutions)|"
    r"hr\s+(services|solutions|consultants?|consultancy)|executive\s+search|search\s+partners|talent\s+solutions|"
    r"workforce\s+solutions|job\s+consultants?|placement\s+consultants?|employment\s+(agency|services))\b", _I)
KNOWN_AGENCIES = {
    "teamlease", "randstad", "adecco", "manpowergroup", "quess", "quess corp", "kelly services", "michael page",
    "hays", "abc consultants", "ciel hr", "xpheno", "careernet", "antal", "robert half", "allegis", "teksystems",
    "aerotek", "collabera", "ma foi", "kforce", "insight global", "spectraforce", "artech", "diverse lynx",
    "mount talent", "taggd", "kelly", "people prime worldwide", "peopleprime", "talent500", "nlb services",
    "careerxperts", "hirepro", "mafoi", "gi group", "staffing 360", "phaidon international", "harvey nash",
}
AGENCY_TEXT = re.compile(
    r"\b(hiring|recruiting|looking)\s+(for|on\s+behalf\s+of)\s+(one\s+of\s+)?(our|a|an)\s+(esteemed\s+|reputed\s+|"
    r"leading\s+|valued\s+|prestigious\s+|top\s+|well[\s-]known\s+)*(clients?|mnc)\b|"
    r"\bon\s+behalf\s+of\s+(our|a|an)\s+(\w+\s+){0,2}clients?\b|"
    r"\bour\s+client\s+(is|,)\s|"
    r"\b(payroll\s+of\s+(our|a)\s+(\w+\s+)?(partner|vendor|agency))|\bthird[\s-]party\s+payroll\b|"
    r"\bwe\s+are\s+an?\s+(\w+\s+){0,2}(recruitment|staffing|placement|manpower)\s+(firm|agency|company|consultancy)\b",
    _I)


def agency_reason(company: str | None, description: str | None) -> str | None:
    """Why this looks like a recruitment agency's post, or None. Remembered per text (memo.py)."""
    return _AGENCY_MEMO.get((company, description), lambda: _agency_reason(company, description))


def _agency_reason(company: str | None, description: str | None) -> str | None:
    c = norm(company)
    if c in KNOWN_AGENCIES or any(c.startswith(a + " ") for a in KNOWN_AGENCIES):
        return "Posted by a recruitment / staffing agency"
    if AGENCY_NAME.search(company or ""):
        return "Posted by a recruitment / staffing agency"
    if AGENCY_TEXT.search(description or ""):
        return "Posted by an agency hiring for a client (the employer isn't named)"
    return None


def norm(s: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def _parse(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00").replace(" UTC", "+00:00"))
    except ValueError:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


_SENTENCE_END = re.compile(r"[.!?\n]")


def _sentence_around(text: str, start: int, end: int) -> str:
    """The match with up to 80 characters before and 60 after, but never past its own sentence: "No interview.
    Pay a registration fee" is still a fee request (the "No" belongs to the sentence before)."""
    before = text[max(0, start - 80):start]
    cut = max((m.end() for m in _SENTENCE_END.finditer(before)), default=0)
    after = text[end:end + 60]
    stop = _SENTENCE_END.search(after)
    return before[cut:] + text[start:end] + (after[:stop.start()] if stop else after)


def text_flags(title: str | None, company: str | None, description: str | None) -> dict[str, list[str]]:
    """{"scam": [...], "ghost": [...], "caution": [...]} reasons found in the post's own text. Remembered per text
    (memo.py); each caller gets its own lists."""
    found = _FLAGS_MEMO.get((title, company, description), lambda: _text_flags(title, company, description))
    return {k: list(v) for k, v in found.items()}


def _text_flags(title: str | None, company: str | None, description: str | None) -> dict[str, tuple[str, ...]]:
    text = f"{title or ''}\n{description or ''}"
    out: dict[str, list[str]] = {"scam": [], "ghost": [], "caution": []}
    for pat, kind, why in SCAM_PATTERNS:
        for m in pat.finditer(text):
            if kind == "scam":
                around = _sentence_around(text, m.start(), m.end())
                if _NEGATED.search(around) or _AGENCY.search(around):
                    continue
            if why not in out[kind]:
                out[kind].append(why)
            break
    m = PERSONAL_EMAIL.search(text)
    if m:
        out["caution"].append(f"Contact is a personal email address ({m.group(0).split('@')[1].lower()})")
    # A recruiter's own job ad talks about talent pools as part of the work.
    recruiting_role = re.search(r"\b(talent|recruit|sourc|hr\b|human\s+resources)", title or "", _I)
    out["ghost"] = list(dict.fromkeys(why for pat, why in GHOST_PATTERNS
                                      if pat.search(text) and not (recruiting_role and "talent pool" in why)))
    return {k: tuple(v) for k, v in out.items()}  # kept in the memo: never changed in place


# Sources that give only the listing (title, company, place), no job description.
TITLE_ONLY_SOURCES = {"dataforseo"}
EXCERPT_SOURCES = {"careerjet",  # a couple of sentences around the search word (~250 characters)
                   "alert"}      # a job-alert email: only our own note, until the extension reads the page


def too_little_to_score(row) -> bool:
    """An AI match score needs the job's description; from a title or an excerpt it would be a guess."""
    return row["source"] in TITLE_ONLY_SOURCES | EXCERPT_SOURCES and len((row["description"] or "").strip()) < 300


def is_scam_text(row) -> bool:
    """Cheap check used before AI scoring, so no AI money is spent on clear scams."""
    return bool(text_flags(row["title"], row["company"], row["description"])["scam"])


# ------------------------------------------------------------------ pool-wide context
def pool_context(conn, rows: list[dict]) -> dict:
    """Facts from the shared job pool for these jobs: when first seen, how many places the same role is posted."""
    if not rows:
        return {"first_seen": {}, "places": {}, "postings": {}}
    keys = [r["job_key"] for r in rows if r.get("job_key")]
    companies = sorted({r.get("company") or "" for r in rows if r.get("company")})
    wanted_cts = {(norm(r.get("company")), norm(r.get("title"))) for r in rows if r.get("company") and r.get("title")}
    first_seen: dict[str, str] = {}
    for i in range(0, len(keys), 500):
        chunk = keys[i:i + 500]
        q = f"SELECT job_key, first_seen FROM job_pool WHERE job_key IN ({','.join('?' * len(chunk))})"
        first_seen.update({k: v for k, v in conn.execute(q, chunk) if v})
    places: dict[tuple[str, str], set[str]] = {}
    postings: dict[tuple[str, str, str], set[str]] = {}
    if wanted_cts:
        # Only rows whose title (normalized like norm(), in SQL) is one of the wanted ones leave the database: a big
        # employer has thousands of pool postings, and reading them all into Python on every list load was the
        # costly part. The Python check below still decides, so the result is the same.
        titles = sorted({t for _, t in wanted_cts})
        title_marks = ",".join("?" * len(titles))
        for i in range(0, len(companies), 400):
            chunk = companies[i:i + 400]
            q = (f"SELECT job_key, company, title, location FROM job_pool "
                 f"WHERE company IN ({','.join('?' * len(chunk))}) "
                 f"AND trim(regexp_replace(lower(title), '[^a-z0-9]+', ' ', 'g')) IN ({title_marks})")
            for k, c, t, loc in conn.execute(q, [*chunk, *titles]):
                ct = (norm(c), norm(t))
                if ct not in wanted_cts:
                    continue
                nloc = norm(loc)
                places.setdefault(ct, set()).add(nloc)
                postings.setdefault((*ct, nloc), set()).add(k)
    return {"first_seen": first_seen, "places": places, "postings": postings}


def report_counts(conn, keys: list[str]) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for i in range(0, len(keys), 500):
        chunk = keys[i:i + 500]
        q = (f"SELECT job_key, reason, COUNT(DISTINCT user_id) FROM job_reports "
             f"WHERE job_key IN ({','.join('?' * len(chunk))}) GROUP BY job_key, reason")
        for k, reason, n in conn.execute(q, chunk):
            out.setdefault(k, {})[reason] = n
    return out


# ------------------------------------------------------------------ the assessment
def assess(job: dict, ctx: dict | None = None, reports: dict[str, int] | None = None,
           my_report: str | None = None, now: datetime | None = None) -> dict:
    """{"level": one of LEVELS, "reasons": [{"kind": "scam"|"ghost"|"caution"|"ok"|"info", "text": str}]}"""
    now = now or datetime.now(timezone.utc)
    ctx = ctx or {}
    reports = reports or {}
    reasons: list[dict] = []

    def add(kind: str, text: str):
        reasons.append({"kind": kind, "text": text})

    source = (job.get("source") or "").lower()
    company = job.get("company") or ""
    for kind, found in text_flags(job.get("title"), company, job.get("description")).items():
        for why in found:
            add(kind, why)

    # How long has this post been up? Our own first sighting is reliable for every source; the source's
    # date is used too, except Greenhouse whose date is "last updated", not "posted".
    ages = []
    fs = _parse(ctx.get("first_seen", {}).get(job.get("job_key")))
    if fs:
        ages.append((now - fs).days)
    if source != "greenhouse":
        p = _parse(job.get("posted"))
        if p:
            ages.append((now - p).days)
    age = max(ages) if ages else 0
    if age >= GHOST_DAYS:
        add("ghost", f"Still listed after {age} days (likely a permanent / evergreen opening)")
    elif age >= OPEN_LONG_DAYS:
        add("caution", f"Still listed after {age} days")

    ct = (norm(company), norm(job.get("title")))
    n_places = len(ctx.get("places", {}).get(ct, ()))
    if n_places >= MANY_LOCATIONS:
        add("caution", f"Same role is listed in {n_places} locations at once")
    # Reposts: the same role and place under different ids *from the same source*
    # (the same job seen on two different boards is not a repost).
    same = ctx.get("postings", {}).get((*ct, norm(job.get("location"))), ())
    n_posts = len({k for k in same if k.split(":", 1)[0] == source})
    if n_posts >= 2:
        add("ghost", f"Posted {n_posts} times for the same location (reposted)")

    if norm(company) in UNKNOWN_COMPANY:
        add("caution", "Company name is not given")
    desc_len = len((job.get("description") or "").strip())
    if 0 < desc_len < 300 and source not in SNIPPET_SOURCES:
        add("caution", "Very little detail about the role")

    for flag in _ai_flags(job.get("ai_flags")):
        add("caution", f"AI noticed: {flag}")

    n_scam = reports.get("scam", 0)
    n_ghost = reports.get("not_hiring", 0)
    n_closed = reports.get("closed", 0)
    if n_scam:
        add("scam" if n_scam >= REPORTS_FOR_SCAM else "caution", f"Reported as a scam by {_users(n_scam)}")
    if n_ghost:
        add("ghost", f"Reported as \"not really hiring\" by {_users(n_ghost)}")
    if n_closed:
        add("caution", f"Reported as closed by {_users(n_closed)}")

    agency = agency_reason(company, job.get("description"))
    if agency:
        add("info", agency)
    elif source in COMPANY_BOARDS:
        add("ok", "Posted on the company's own hiring system (only the company can post there)")

    kinds = {r["kind"] for r in reasons}
    if "scam" in kinds:
        level = "scam"
    elif "ghost" in kinds:
        level = "ghost"
    elif "caution" in kinds:
        level = "caution"
    elif source in COMPANY_BOARDS and not agency:
        level = "verified"
    else:
        level = "unverified"
    if source in SHARED_BOARDS and not agency:
        add("info", "Posted on a Zoho Recruit career site; recruitment agencies use it too")
    elif level != "verified" and source not in COMPANY_BOARDS:
        add("info", "From a job board / aggregator, so the employer is not verified")
    # Show the problems first.
    order = {"scam": 0, "ghost": 1, "caution": 2, "ok": 3, "info": 4}
    reasons.sort(key=lambda r: order[r["kind"]])
    return {"level": level, "reasons": reasons, "my_report": my_report, "agency": bool(agency)}


def _users(n: int) -> str:
    return "1 user" if n == 1 else f"{n} users"


def _ai_flags(raw) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, list):
        return [str(x) for x in raw if x]
    try:
        v = json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return []
    return [str(x) for x in v if x] if isinstance(v, list) else []


def annotate(conn, user_id: int, jobs: list[dict]) -> list[dict]:
    """Add a "trust" entry to each job dict (needs job_key, source, company, title, location, posted,
    description where available, ai_flags)."""
    if not jobs:
        return jobs
    ctx = pool_context(conn, jobs)
    keys = [j["job_key"] for j in jobs]
    reports = report_counts(conn, keys)
    mine = {}
    for i in range(0, len(keys), 500):
        chunk = keys[i:i + 500]
        q = (f"SELECT job_key, reason FROM job_reports WHERE user_id = ? "
             f"AND job_key IN ({','.join('?' * len(chunk))})")
        mine.update(dict(conn.execute(q, (user_id, *chunk))))
    now = datetime.now(timezone.utc)
    for j in jobs:
        j["trust"] = assess(j, ctx, reports.get(j["job_key"]), mine.get(j["job_key"]), now)
    return jobs


REPORT_REASONS = {"scam": "Scam / asks for money", "not_hiring": "Not really hiring", "closed": "Job is closed"}
