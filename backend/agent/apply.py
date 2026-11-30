"""Apply faster: the data the extension fills into job application forms, and a record of each form it filled.

Free (no AI). The extension never submits a form: it fills it, attaches the resume the user picked, and the user
checks it and presses Submit on the page. Sensitive questions (gender, caste/category, disability, date of birth,
religion) are never stored here and never filled.

  Apply profile   FIELDS below, one JSON object per user (table apply_profiles). suggest() pre-fills it from the
                  account, the search settings and the resume text, for the user to confirm.
  Applications    one row per filled form (table applications): the resume that went in (its exact content),
                  the cover letter, the file name, the site, how many fields were filled (from the profile, from
                  saved answers, by AI), and when it was submitted.
  Saved answers   answers the user gave to other questions on forms ("Are you open to night shifts?"), filled again
                  when the same question comes up (table saved_answers; user can turn it off, edit and delete).
                  An answer that names the company is kept for that company only.
"""
from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime
from urllib.parse import urlparse

from . import pdf

# key: (label, kind, max length). kind: text | email | phone | url | number | choice
FIELDS: dict[str, tuple[str, str, int]] = {
    "first_name": ("First name", "text", 60),
    "last_name": ("Last name", "text", 60),
    "email": ("Email", "email", 120),
    "phone": ("Phone", "phone", 25),
    "city": ("Current city", "text", 80),
    "state": ("State", "text", 60),
    "postal_code": ("PIN / postal code", "postal", 12),
    "address_line": ("Address (street, area)", "text", 200),
    "country": ("Country", "text", 60),
    "linkedin": ("LinkedIn profile", "url", 200),
    "github": ("GitHub", "url", 200),
    "portfolio": ("Portfolio / website", "url", 200),
    "current_company": ("Current company", "text", 100),
    "current_title": ("Current job title", "text", 100),
    "experience_years": ("Total experience (years)", "number", 5),
    "notice_period_days": ("Notice period (days)", "number", 4),
    "current_ctc_lpa": ("Current CTC (LPA)", "number", 6),
    "expected_ctc_lpa": ("Expected CTC (LPA)", "number", 6),
    "relocate": ("Willing to relocate", "choice", 3),
    "degree": ("Highest degree", "text", 100),
    "college": ("College / university", "text", 150),
    "graduation_year": ("Graduation year", "number", 4),
}
CHOICES = {"relocate": ("", "yes", "no")}
# What most application forms ask for: the panel nudges the user to fill these first.
ESSENTIAL = ("first_name", "last_name", "email", "phone", "city", "experience_years", "notice_period_days")
NUMBER_RANGES = {"experience_years": (0, 60), "notice_period_days": (0, 365), "current_ctc_lpa": (0, 1000),
                 "expected_ctc_lpa": (0, 1000), "graduation_year": (1950, 2100)}

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"(?<![\w+])(\+?\d[\d\s().-]{8,16}\d)(?!\w)")
LINK_RE = re.compile(r"(?:https?://)?(?:www\.)?((?:linkedin\.com/in|github\.com)/[A-Za-z0-9_.%-]+)", re.I)


class ApplyError(ValueError):
    pass


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def clean(data: dict) -> dict:
    """Validate a profile from the browser. Unknown keys are dropped; bad values raise ApplyError."""
    out: dict = {}
    for key, (label, kind, max_len) in FIELDS.items():
        raw = data.get(key)
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            out[key] = ""
            continue
        if kind == "number":
            try:
                n = float(str(raw).strip())
            except ValueError:
                raise ApplyError(f"{label} must be a number.") from None
            lo, hi = NUMBER_RANGES[key]
            if not lo <= n <= hi:
                raise ApplyError(f"{label} must be between {lo} and {hi}.")
            out[key] = int(n) if n == int(n) else round(n, 1)
            continue
        value = str(raw).strip()
        if len(value) > max_len:
            raise ApplyError(f"{label} is too long.")
        if kind == "email" and not EMAIL_RE.match(value):
            raise ApplyError("Enter a valid email address.")
        if kind == "phone" and not re.fullmatch(r"\+?[\d\s().-]{7,20}", value):
            raise ApplyError("Enter a valid phone number.")
        if kind == "postal" and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 -]{2,10}", value):
            raise ApplyError("Enter a valid PIN / postal code.")
        if kind == "url":
            if not re.match(r"^https?://", value, re.I):
                value = "https://" + value
            if not urlparse(value).netloc or " " in value:
                raise ApplyError(f"{label} doesn't look like a link.")
        if kind == "choice" and value not in CHOICES[key]:
            raise ApplyError(f"{label}: choose yes or no.")
        out[key] = value
    return out


def get(conn, user_id: int) -> dict:
    row = conn.execute("SELECT data FROM apply_profiles WHERE user_id = ?", (user_id,)).fetchone()
    saved = {}
    if row:
        try:
            saved = json.loads(row["data"]) or {}
        except ValueError:
            saved = {}
    return {k: saved.get(k, "") for k in FIELDS}


def save(conn, user_id: int, data: dict) -> dict:
    profile = clean(data)
    conn.execute("INSERT INTO apply_profiles (user_id, data, updated_at) VALUES (?, ?, ?) "
                 "ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
                 (user_id, json.dumps(profile), _now()))
    conn.commit()
    return profile


def missing(profile: dict) -> list[str]:
    return [k for k in ESSENTIAL if profile.get(k) in ("", None)]


def suggest(name: str, email: str, cfg: dict, resume: str) -> dict:
    """Starting values from what ApplyAlter already knows. Only fills; the user confirms before it's saved."""
    out = {k: "" for k in FIELDS}
    parts = (name or "").strip().split()
    if parts:
        out["first_name"] = parts[0]
        out["last_name"] = " ".join(parts[1:])
    out["email"] = (email or "").strip()
    text = resume or ""
    head = text[:1500]  # contact details sit at the top of a resume
    m = PHONE_RE.search(head)
    if m and len(re.sub(r"\D", "", m.group(1))) >= 10:
        out["phone"] = re.sub(r"\s+", " ", m.group(1)).strip()
    for link in LINK_RE.findall(text):
        url = "https://" + link.rstrip(".,)")
        if "linkedin.com" in link.lower() and not out["linkedin"]:
            out["linkedin"] = url
        elif "github.com" in link.lower() and not out["github"]:
            out["github"] = url
    profile = (cfg or {}).get("profile") or {}
    if profile.get("experience_years") not in (None, ""):
        out["experience_years"] = profile["experience_years"]
    cities = [c for c in ((cfg or {}).get("search") or {}).get("locations") or [] if c and c.lower() != "remote"]
    if cities:
        out["city"] = cities[0]
    out["country"] = "India"
    return out


# ------------------------------------------------------------------ the resume that goes into a form
def _safe(s: str) -> str:
    """Letters and digits for a file name: accents dropped (Ānand -> Anand), everything else becomes _."""
    ascii_only = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", "_", ascii_only).strip("_")[:40]


def file_name(profile: dict, fallback_name: str, company: str | None) -> str:
    who = "_".join(x for x in (_safe(profile.get("first_name", "")), _safe(profile.get("last_name", ""))) if x)
    who = who or _safe(fallback_name) or "Resume"
    return f"{who}_Resume{'_' + _safe(company) if company and _safe(company) else ''}.pdf"


def build_file(kind: str, snapshot: dict) -> bytes:
    """The PDF for an application, from its saved snapshot (so a download later gives the same file)."""
    if kind == "tailored":
        return pdf.resume_pdf(snapshot, snapshot.get("template", "classic"))
    if isinstance(snapshot.get("structured"), dict):
        return pdf.resume_pdf(snapshot["structured"], snapshot.get("template", "classic"))
    return pdf.text_pdf(snapshot.get("name", ""), snapshot.get("text", ""))


def record(conn, user_id: int, job_id: int, kind: str, snapshot: dict, name: str, page_url: str,
           cover_letter: str | None = None) -> int:
    site = (urlparse(page_url).hostname or "")[:120] if page_url else ""
    cur = conn.execute(
        "INSERT INTO applications (user_id, job_id, resume_kind, resume_json, file_name, page_url, site, cover_letter, "
        "filled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (user_id, job_id, kind, json.dumps(snapshot), name, (page_url or "")[:1000], site, cover_letter, _now()))
    conn.commit()
    return cur.lastrowid


def report_fill(conn, user_id: int, app_id: int, fields: int, attached: bool, *, cover_letter: bool = False,
                from_memory: int = 0, by_ai: int = 0) -> None:
    """What the extension managed to fill. Counts only go up: a multi-step form reports after every step."""
    values = {"fields_filled": max(0, min(int(fields), 500)), "resume_attached": int(bool(attached)),
              "cover_letter_attached": int(bool(cover_letter)), "from_memory": max(0, min(int(from_memory), 500)),
              "by_ai": max(0, min(int(by_ai), 500))}
    # CASE: Postgres has GREATEST, but this keeps the counts only going up in one plain statement.
    sets = ", ".join(f"{c} = CASE WHEN {c} > ? THEN {c} ELSE ? END" for c in values)
    params = [v for n in values.values() for v in (n, n)]
    conn.execute(f"UPDATE applications SET {sets} WHERE id = ? AND user_id = ?", (*params, app_id, user_id))
    conn.commit()


def one(conn, user_id: int, job_id: int, app_id: int):
    return conn.execute("SELECT * FROM applications WHERE id = ? AND user_id = ? AND job_id = ?",
                        (app_id, user_id, job_id)).fetchone()


def set_submitted(conn, user_id: int, app_id: int, submitted: bool) -> None:
    conn.execute("UPDATE applications SET submitted_at = ? WHERE id = ? AND user_id = ?",
                 (_now() if submitted else None, app_id, user_id))
    conn.commit()


def listing(conn, user_id: int, job_id: int) -> list[dict]:
    rows = conn.execute(
        "SELECT id, resume_kind, file_name, page_url, site, fields_filled, resume_attached, cover_letter_attached, "
        "from_memory, by_ai, filled_at, submitted_at, cover_letter IS NOT NULL AS has_cover_letter "
        "FROM applications WHERE user_id = ? AND job_id = ? ORDER BY id DESC LIMIT 50", (user_id, job_id)).fetchall()
    return [{**dict(r), "ats": ats_of(r["site"]), "resume_attached": bool(r["resume_attached"]),
             "cover_letter_attached": bool(r["cover_letter_attached"]), "has_cover_letter": bool(r["has_cover_letter"])}
            for r in rows]


def cover_letter_name(resume_file_name: str) -> str:
    return resume_file_name.replace("_Resume", "_Cover_Letter", 1) if "_Resume" in resume_file_name else "Cover_Letter.pdf"


# ------------------------------------------------------------------ saved answers
# Questions never saved or answered: personal and protected details, consent and legal declarations.
SENSITIVE = re.compile(r"\b(gender|sex|race|ethnic\w*|veteran|disab\w*|caste|category|religio\w*|birth|dob|age|marital|"
                       r"pronoun\w*|sexual\w*|nationality|passport|aadhaa?r|pan( card| number)?|ssn|social security|"
                       r"password|signature|i (hereby )?(certify|confirm|agree|declare|consent)|terms|privacy policy|"
                       r"criminal|convict\w*|medical|health condition)\b", re.I)
# Answers that are identity numbers or contact details: never kept as a "saved answer".
_IDENTIFIER = re.compile(r"\b\d{4}\s?\d{4}\s?\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b|[^@\s]+@[^@\s]+\.\w+|\+?\d[\d\s-]{9,}\d")
_STOP = {"the", "a", "an", "you", "your", "do", "are", "is", "of", "to", "in", "for", "and", "or", "have", "what",
         "please", "if", "any", "with", "this", "on", "at", "be", "we", "our", "us", "can", "will", "would", "how"}
QUESTION_MAX, ANSWER_MAX = 300, 4000
KINDS = ("text", "textarea", "select", "radio", "checkbox")


def question_key(q: str) -> str:
    """A question as matching sees it: lower case, no punctuation, "required" marks or extra spaces."""
    q = unicodedata.normalize("NFKC", q or "").lower()
    q = re.sub(r"\((required|optional)\)|\brequired\b|[*✱]", " ", q)
    q = re.sub(r"[^\w\s]", " ", q)
    return re.sub(r"\s+", " ", q).strip()[:QUESTION_MAX]


def _words(key: str) -> set[str]:
    return {w for w in key.split() if w not in _STOP and len(w) > 1}


def similar(a_key: str, b_key: str) -> float:
    if a_key == b_key:
        return 1.0
    a, b = _words(a_key), _words(b_key)
    return len(a & b) / len(a | b) if a and b else 0.0


def remember_on(conn, user_id: int) -> bool:
    row = conn.execute("SELECT remember_answers FROM apply_profiles WHERE user_id = ?", (user_id,)).fetchone()
    return True if row is None else bool(row["remember_answers"])


def set_remember(conn, user_id: int, on: bool) -> None:
    conn.execute("INSERT INTO apply_profiles (user_id, data, updated_at, remember_answers) VALUES (?, '{}', ?, ?) "
                 "ON CONFLICT(user_id) DO UPDATE SET remember_answers = excluded.remember_answers",
                 (user_id, _now(), int(bool(on))))
    conn.commit()


def remember(conn, user_id: int, items: list[dict], company: str) -> int:
    """Save the answers the user gave on a form (sent when they submit it). Returns how many were saved."""
    company_l = (company or "").strip().lower()
    saved = 0
    now = _now()
    for it in items[:60]:
        q = re.sub(r"\s+", " ", str(it.get("question") or "")).strip()[:QUESTION_MAX]
        a = str(it.get("answer") or "").strip()[:ANSWER_MAX]
        kind = it.get("kind") if it.get("kind") in KINDS else "text"
        key = question_key(q)
        if len(key) < 4 or not a or SENSITIVE.search(q) or _IDENTIFIER.search(a):
            continue
        # An answer that names the company only fits that company ("Why do you want to join Acme?").
        scoped = company_l and len(company_l) >= 3 and (company_l in q.lower() or company_l in a.lower())
        conn.execute(
            "INSERT INTO saved_answers (user_id, question, question_key, answer, kind, company, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, question_key, company) DO UPDATE SET "
            "question = excluded.question, answer = excluded.answer, kind = excluded.kind, updated_at = excluded.updated_at",
            (user_id, q, key, a, kind, company_l if scoped else "", now, now))
        saved += 1
    conn.commit()
    return saved


def saved_answers(conn, user_id: int) -> list[dict]:
    rows = conn.execute("SELECT id, question, answer, kind, company, uses, updated_at FROM saved_answers "
                        "WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 500", (user_id,)).fetchall()
    return [dict(r) for r in rows]


def update_answer(conn, user_id: int, answer_id: int, answer: str) -> bool:
    a = (answer or "").strip()[:ANSWER_MAX]
    if not a:
        raise ApplyError("The answer can't be empty. Delete it instead.")
    cur = conn.execute("UPDATE saved_answers SET answer = ?, updated_at = ? WHERE id = ? AND user_id = ?",
                       (a, _now(), answer_id, user_id))
    conn.commit()
    return cur.rowcount > 0


def delete_answer(conn, user_id: int, answer_id: int | None = None) -> int:
    """Delete one saved answer, or all of them (answer_id None)."""
    if answer_id is None:
        cur = conn.execute("DELETE FROM saved_answers WHERE user_id = ?", (user_id,))
    else:
        cur = conn.execute("DELETE FROM saved_answers WHERE id = ? AND user_id = ?", (answer_id, user_id))
    conn.commit()
    return cur.rowcount


MATCH_AT = 0.8  # word overlap needed to reuse an answer for a differently worded question


def match(conn, user_id: int, questions: list[dict], company: str) -> list[dict]:
    """Answers for the questions on a form, from the user's saved answers. A choice question (select / radio)
    only gets an answer that is one of its options. Returns [{ref, answer, saved_id}]."""
    company_l = (company or "").strip().lower()
    rows = conn.execute("SELECT id, question_key, answer, kind, company FROM saved_answers WHERE user_id = ? "
                        "AND (company = '' OR company = ?)", (user_id, company_l)).fetchall()
    out, used = [], []
    for q in questions[:80]:
        text = str(q.get("question") or "")
        if SENSITIVE.search(text):
            continue
        key = question_key(text)
        if len(key) < 4:
            continue
        options = [str(o).strip() for o in (q.get("options") or []) if str(o).strip()]
        custom = bool(q.get("custom"))  # a custom dropdown (Workday...) whose options only show when opened
        best, best_score = None, 0.0
        for r in rows:
            score = similar(key, r["question_key"]) + (0.01 if r["company"] else 0)  # this company's answer first
            if score <= best_score or score < MATCH_AT:
                continue
            answer = r["answer"]
            if options:
                hit = next((o for o in options if o.lower() == answer.lower()), None)
                if not hit:
                    continue
                answer = hit
            elif q.get("kind") in ("select", "radio") and not custom:
                continue
            best, best_score = (r["id"], answer), score
        if best:
            out.append({"ref": q.get("ref"), "answer": best[1], "saved_id": best[0]})
            used.append(best[0])
    if used:
        conn.execute(f"UPDATE saved_answers SET uses = uses + 1 WHERE user_id = ? AND id IN ({','.join('?' * len(used))})",
                     (user_id, *used))
        conn.commit()
    return out



# ------------------------------------------------------------------ which application system a form was on
_ATS = [
    (r"myworkdayjobs\.com|workday\.com|wd\d+\.myworkday", "Workday"),
    (r"greenhouse\.io", "Greenhouse"),
    (r"lever\.co", "Lever"),
    (r"ashbyhq\.com", "Ashby"),
    (r"icims\.com", "iCIMS"),
    (r"taleo\.net", "Taleo"),
    (r"successfactors|sapsf\.|jobs\.sap\.com", "SuccessFactors"),
    (r"smartrecruiters\.com", "SmartRecruiters"),
    (r"recruitee\.com", "Recruitee"),
    (r"(^|\.)linkedin\.com", "LinkedIn Easy Apply"),
    (r"(^|\.)indeed\.(com|co\.in)", "Indeed"),
    (r"(^|\.)naukri\.com", "Naukri"),
    (r"zohorecruit|zoho\.(com|in)/recruit", "Zoho Recruit"),
    (r"keka\.com", "Keka"),
    (r"darwinbox", "Darwinbox"),
    (r"freshteam\.com", "Freshteam"),
]


def ats_of(site: str | None) -> str:
    """The application system behind a form's host name ("acme.wd3.myworkdayjobs.com" -> "Workday")."""
    host = (site or "").lower()
    for pattern, name in _ATS:
        if re.search(pattern, host):
            return name
    return "Company careers page" if host else "Unknown"
