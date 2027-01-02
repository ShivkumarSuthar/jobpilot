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
    "relevant_experience_years": ("Relevant experience (years)", "number", 5),
    "notice_period_days": ("Notice period (days)", "number", 4),
    "current_ctc_lpa": ("Current CTC (LPA)", "number", 6),
    "current_fixed_lpa": ("Current fixed salary (LPA)", "number", 6),
    "expected_ctc_lpa": ("Expected CTC (LPA)", "number", 6),
    "relocate": ("Willing to relocate", "choice", 3),
    "degree": ("Highest degree", "text", 100),
    "college": ("College / university", "text", 150),
    "graduation_year": ("Graduation year", "number", 4),
    "graduation_month": ("Graduation month", "number", 2),
    # yes / no questions most forms ask: answered once here, filled on every form
    "work_authorized": ("Authorized to work in India", "choice", 3),
    "needs_sponsorship": ("Need visa sponsorship", "choice", 3),
    "office_ok": ("OK to work from office / hybrid", "choice", 3),
    "shifts_ok": ("OK with night / rotational shifts", "choice", 3),
    "has_laptop": ("Have your own laptop", "choice", 3),
    "bond_ok": ("OK with a service bond", "choice", 3),
}
CHOICES = {k: ("", "yes", "no") for k, (_, kind, _) in FIELDS.items() if kind == "choice"}
# Years per skill ("How many years of React experience?"), kept next to FIELDS as [{skill, years}].
SKILL_YEARS_MAX, SKILL_NAME_MAX = 30, 40
# What most application forms ask for: the panel nudges the user to fill these first.
ESSENTIAL = ("first_name", "last_name", "email", "phone", "city", "experience_years", "notice_period_days")
NUMBER_RANGES = {"experience_years": (0, 60), "relevant_experience_years": (0, 60), "current_fixed_lpa": (0, 1000), "notice_period_days": (0, 365), "current_ctc_lpa": (0, 1000),
                 "expected_ctc_lpa": (0, 1000), "graduation_year": (1950, 2100),
                 "graduation_month": (1, 12)}

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
RESUME_EMAIL_RE = re.compile(r"[A-Za-z0-9][\w.+-]*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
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
    # A part can't be more than its whole: a swapped pair would put a wrong salary on every form.
    for part, whole in (("current_fixed_lpa", "current_ctc_lpa"), ("relevant_experience_years", "experience_years")):
        if out[part] != "" and out[whole] != "" and out[part] > out[whole]:
            raise ApplyError(f"{FIELDS[part][0]} can't be more than {FIELDS[whole][0]}.")
    out["skill_years"] = _clean_skill_years(data.get("skill_years"))
    return out


def _clean_skill_years(raw) -> list[dict]:
    out, seen = [], set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        skill = re.sub(r"\s+", " ", str(item.get("skill") or "")).strip()
        if not skill:
            continue
        if len(skill) > SKILL_NAME_MAX:
            raise ApplyError(f"Skill name \"{skill[:20]}...\" is too long.")
        try:
            years = float(str(item.get("years")).strip())
        except ValueError:
            raise ApplyError(f"Years for {skill} must be a number.") from None
        if not 0 <= years <= 40:
            raise ApplyError(f"Years for {skill} must be between 0 and 40.")
        if skill.lower() in seen:
            continue
        seen.add(skill.lower())
        out.append({"skill": skill, "years": int(years) if years == int(years) else round(years, 1)})
    if len(out) > SKILL_YEARS_MAX:
        raise ApplyError(f"Keep it to {SKILL_YEARS_MAX} skills.")
    return out


def get(conn, user_id: int) -> dict:
    row = conn.execute("SELECT data FROM apply_profiles WHERE user_id = ?", (user_id,)).fetchone()
    saved = {}
    if row:
        try:
            saved = json.loads(row["data"]) or {}
        except ValueError:
            saved = {}
    out = {k: saved.get(k, "") for k in FIELDS}
    out["skill_years"] = saved.get("skill_years") if isinstance(saved.get("skill_years"), list) else []
    return out


def save(conn, user_id: int, data: dict) -> dict:
    profile = clean(data)
    conn.execute("INSERT INTO apply_profiles (user_id, data, updated_at) VALUES (?, ?, ?) "
                 "ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
                 (user_id, json.dumps(profile), _now()))
    conn.commit()
    return profile


def missing(profile: dict) -> list[str]:
    return [k for k in ESSENTIAL if profile.get(k) in ("", None)]


INDIAN_STATE_RE = re.compile(
    r"andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|"
    r"kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|orissa|punjab|rajasthan|sikkim|"
    r"tamil ?nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|(new )?delhi|delhi ncr|chandigarh|puducherry|"
    r"jammu (and|&) kashmir|ladakh", re.I)


def suggest(name: str, email: str, cfg: dict, resume: str, structured: dict | None = None) -> dict:
    """Starting values from what ApplyAlter already knows. Only fills; the user confirms before it's saved."""
    out: dict = {k: "" for k in FIELDS}
    s_name = (structured.get("name") or "").strip() if isinstance(structured, dict) else ""
    raw_name = (s_name if s_name else (name or "")).strip()
    parts = raw_name.split()
    if parts:
        out["first_name"] = parts[0]
        out["last_name"] = " ".join(parts[1:])
    text = resume or ""
    head = text[:1500]  # contact details sit at the top of a resume
    # The resume's address before the login's: companies already have the resume, and people log in with a spare one.
    m = RESUME_EMAIL_RE.search(head)
    out["email"] = m.group(0) if m else (email or "").strip()
    m = PHONE_RE.search(head)
    if m and len(re.sub(r"\D", "", m.group(1))) >= 10:
        out["phone"] = re.sub(r"\s+", " ", m.group(1)).strip()

    s_contact = (structured.get("contact") or {}) if isinstance(structured, dict) else {}
    if not out["phone"] and s_contact.get("phone"):
        out["phone"] = str(s_contact["phone"]).strip()
    if not out["email"] and s_contact.get("email"):
        out["email"] = str(s_contact["email"]).strip()

    candidate_links: list[str] = []
    if isinstance(s_contact.get("links"), list):
        candidate_links.extend(str(u).strip() for u in s_contact["links"] if str(u).strip())
    for link in LINK_RE.findall(head):
        candidate_links.append("https://" + link.rstrip(".,)"))
    for url in candidate_links:
        low = url.lower()
        if "linkedin.com" in low and not out["linkedin"]:
            out["linkedin"] = url if low.startswith(("http://", "https://")) else f"https://{url}"
        elif "github.com" in low and not out["github"]:
            out["github"] = url if low.startswith(("http://", "https://")) else f"https://{url}"
        elif not out["portfolio"] and not any(d in low for d in ("linkedin.com", "github.com", "gmail.com", "yahoo.com", "outlook.com")):
            out["portfolio"] = url if low.startswith(("http://", "https://")) else f"https://{url}"

    profile = (cfg or {}).get("profile") or {}
    if profile.get("experience_years") not in (None, ""):
        out["experience_years"] = profile["experience_years"]

    cities = [c for c in ((cfg or {}).get("search") or {}).get("locations") or [] if c and c.lower() != "remote"]
    loc_parts = [p.strip() for p in str(s_contact.get("location") or "").split(",") if p.strip()]
    if cities:
        out["city"] = cities[0]
    elif loc_parts:
        out["city"] = loc_parts[0]
    if loc_parts and loc_parts[0].lower() == out["city"].lower():  # else it is the state of some other city
        if len(loc_parts) >= 3:
            out["state"] = loc_parts[1]
            out["country"] = loc_parts[2]
        elif len(loc_parts) == 2:  # "Pune, Maharashtra" or "Dubai, UAE"
            out["state" if INDIAN_STATE_RE.fullmatch(loc_parts[1]) else "country"] = loc_parts[1]
    if not out["country"]:
        out["country"] = "India"

    wh = work_history(structured)
    if wh["experience"]:
        latest = wh["experience"][0]
        if latest.get("title"):
            out["current_title"] = latest["title"]
        if latest.get("company"):
            out["current_company"] = latest["company"]
    elif isinstance(structured, dict) and (structured.get("headline") or "").strip():
        out["current_title"] = str(structured["headline"]).strip()

    picked_edu = next(
        (e for e in wh["education"] if e.get("level") and (e.get("end_year") or e.get("school"))),
        None,
    ) or next((e for e in wh["education"] if e.get("level")), None)
    if not picked_edu and isinstance(structured, dict):
        # Scan all parsed education rows in case old scrambled PDF text pushed the real degree past work_history()'s cap.
        for e in structured.get("education") or []:
            if not isinstance(e, dict):
                continue
            deg = str(e.get("degree") or "").strip()
            if deg and any(re.search(pat, deg, re.I) for pat, _ in _LEVELS):
                yr = [int(y) for y in re.findall(r"(?:19|20)\d{2}", str(e.get("year") or ""))]
                picked_edu = {
                    "degree": deg,
                    "school": str(e.get("school") or "").strip(),
                    "end_year": yr[-1] if yr else None,
                }
                break
    if not picked_edu and wh["education"]:
        picked_edu = next((e for e in wh["education"] if e.get("end_year")), None) or wh["education"][0]
    if picked_edu:
        if picked_edu.get("degree"):
            out["degree"] = picked_edu["degree"]
        if picked_edu.get("school"):
            out["college"] = picked_edu["school"]
        if picked_edu.get("end_year"):
            out["graduation_year"] = picked_edu["end_year"]

    skills = list(((cfg or {}).get("search") or {}).get("skills") or [])
    if isinstance(structured, dict):
        for g in structured.get("skills") or []:
            if isinstance(g, dict):
                skills += [str(x) for x in g.get("items") or []]
    out["skill_years"] = skill_years_from_resume(structured, skills, out["experience_years"])
    return out


# ------------------------------------------------------------------ work history and education for repeat sections
def _year_month(s: str) -> tuple[int | None, int | None]:
    """(year, month) of a resume date; month None when only the year is written."""
    s = (s or "").strip().lower()
    y = re.search(r"(19|20)\d{2}", s)
    if not y:
        return None, None
    m = re.search(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)", s)
    if m:
        return int(y.group(0)), _MONTHS[m.group(1)]
    n = re.search(r"(?<!\d)(0?[1-9]|1[0-2])\s*[/.-]\s*(19|20)\d{2}|(19|20)\d{2}\s*[/.-]\s*(0?[1-9]|1[0-2])(?!\d)", s)
    return int(y.group(0)), int(n.group(1) or n.group(4)) if n else None


_LEVELS = [(r"\bph\.?\s?d\b|\bdoctor", "Doctorate"), (r"\bm\.?\s?tech\b|\bm\.?\s?e\b|\bm\.?\s?sc\b|\bmca\b|\bmba\b|\bm\.?\s?com\b|\bmaster\b|\bm\.?a\b|\bpgdm\b|post ?grad", "Master"),
           (r"\bb\.?\s?tech\b|\bb\.?\s?e\b|\bb\.?\s?sc\b|\bbca\b|\bbba\b|\bb\.?\s?com\b|\bbachelor\b|\bb\.?a\b|\bgraduat", "Bachelor"),
           (r"\bdiploma\b|\bpolytechnic\b", "Diploma"), (r"\b12th\b|\bhsc\b|higher secondary|intermediate", "High School"),
           (r"\b10th\b|\bssc\b|\bsecondary\b|\bmatric", "High School")]


def work_history(structured: dict | None) -> dict:
    """Jobs and education from a structured resume, in the shape form sections ask for (Workday's "Add work
    experience" and "Add education"): month and year apart, "currently work here", the degree's level."""
    if not isinstance(structured, dict):
        return {"experience": [], "education": [], "skills": []}
    exp = []
    for e in (structured.get("experience") or [])[:6]:
        if not isinstance(e, dict) or not (e.get("title") or e.get("company")):
            continue
        sy, sm = _year_month(str(e.get("start") or ""))
        end = str(e.get("end") or "").strip()
        current = not end or bool(re.search(r"present|current|now|till date|ongoing|today", end, re.I))
        ey, em = (None, None) if current else _year_month(end)
        bullets = [str(b).strip() for b in e.get("bullets") or [] if str(b).strip()]
        exp.append({"title": str(e.get("title") or "").strip(), "company": str(e.get("company") or "").strip(),
                    "location": str(e.get("location") or "").strip(), "start_year": sy, "start_month": sm,
                    "end_year": ey, "end_month": em, "current": current, "description": "\n".join(bullets)[:2000]})
    edu = []
    for e in (structured.get("education") or [])[:4]:
        if not isinstance(e, dict) or not (e.get("degree") or e.get("school")):
            continue
        degree = str(e.get("degree") or "").strip()
        years = [int(y) for y in re.findall(r"(?:19|20)\d{2}", str(e.get("year") or ""))]
        field = ""
        m = re.search(r"\b(?:in|of)\s+([A-Za-z&,. ]{3,60})$", degree) or re.search(r"\(([A-Za-z&,. ]{3,60})\)", degree)
        if m:
            field = m.group(1).strip(" .,")
        level = next((name for pat, name in _LEVELS if re.search(pat, degree, re.I)), "")
        edu.append({"school": str(e.get("school") or "").strip(), "degree": degree, "level": level, "field": field,
                    "start_year": years[0] if len(years) > 1 else None, "end_year": years[-1] if years else None})
    skills = []  # Workday's "Type to add skills" box, one at a time
    for g in structured.get("skills") or []:
        for x in (g.get("items") or []) if isinstance(g, dict) else []:
            name = str(x).strip()
            if name and len(name) <= 60 and name.lower() not in {k.lower() for k in skills}:
                skills.append(name)
    return {"experience": exp, "education": edu, "skills": skills[:15]}


# ------------------------------------------------------------------ years per skill, from the resume's jobs
_MONTHS = {m: i for i, m in enumerate(("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"), 1)}


def _month_index(s: str, now: datetime) -> int | None:
    """A resume date as a month count ("Jan 2021", "01/2021", "2021-01", "2021", "Present")."""
    s = (s or "").strip().lower()
    if not s:
        return None
    if re.search(r"present|current|now|till date|ongoing|today", s):
        return now.year * 12 + now.month - 1
    y = re.search(r"(19|20)\d{2}", s)
    if not y:
        return None
    year = int(y.group(0))
    m = re.search(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)", s)
    if m:
        return year * 12 + _MONTHS[m.group(1)] - 1
    n = re.search(r"(?<!\d)(0?[1-9]|1[0-2])\s*[/.-]\s*(19|20)\d{2}|(19|20)\d{2}\s*[/.-]\s*(0?[1-9]|1[0-2])(?!\d)", s)
    if n:
        month = int(n.group(1) or n.group(4))
        return year * 12 + month - 1
    return year * 12  # a year alone: January


def _skill_in(skill: str, text: str) -> bool:
    k = re.sub(r"[^a-z0-9+#]+", " ", skill.lower()).strip()
    k = re.sub(r"\s*(js)$", "", k).strip() if k.endswith("js") and len(k) > 3 else k
    if not k:
        return False
    t = " " + re.sub(r"[^a-z0-9+#]+", " ", text.lower()) + " "
    return any(f" {v} " in t for v in {k, k + "js", k + " js"})


def skill_years_from_resume(structured: dict | None, skills: list[str], total=None, limit: int = 12) -> list[dict]:
    """Years per skill: the time of each job whose title or bullets name the skill, overlaps counted once,
    rounded to half years and never above the total experience. Only skills the resume shows in a job."""
    if not isinstance(structured, dict):
        return []
    now = datetime.now()
    jobs = []
    for e in structured.get("experience") or []:
        if not isinstance(e, dict):
            continue
        a, b = _month_index(str(e.get("start") or ""), now), _month_index(str(e.get("end") or "") or "present", now)
        if a is None or b is None or b < a:
            continue
        text = " ".join([str(e.get("title") or "")] + [str(x) for x in e.get("bullets") or []])
        jobs.append((a, b + 1, text))
    out, seen = [], set()
    for skill in skills:
        name = str(skill or "").strip()
        if not name or len(name) > SKILL_NAME_MAX or name.lower() in seen:
            continue
        seen.add(name.lower())
        spans = sorted((a, b) for a, b, text in jobs if _skill_in(name, text))
        months, end = 0, None
        for a, b in spans:  # merge overlapping jobs
            if end is not None and a < end:
                a = end
            if b > a:
                months += b - a
                end = b if end is None else max(end, b)
        if months <= 0:
            continue
        years = round(months / 12 * 2) / 2
        if isinstance(total, (int, float)) and total:
            years = min(years, float(total))
        years = max(years, 0.5)
        out.append({"skill": name, "years": int(years) if years == int(years) else years})
        if len(out) >= limit:
            break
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


def original_file(conn, uid: int) -> tuple[bytes, str] | None:
    """The resume file the user uploaded, as (bytes, "docx" | "pdf"), or None (pasted text, builder only)."""
    import base64

    row = conn.execute("SELECT resume_file_b64, resume_file_mime FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
    if not row or not row["resume_file_b64"]:
        return None
    kind = original_kind(row["resume_file_mime"])
    if not kind:
        return None
    try:
        return base64.b64decode(row["resume_file_b64"].encode("ascii")), kind
    except ValueError:
        return None


def original_kind(mime: str | None) -> str | None:
    from .docx_fill import DOCX_MIME

    m = (mime or "").lower()
    return "docx" if m == DOCX_MIME else "pdf" if m == "application/pdf" else None


def original_resume_pdf(r: dict, original: tuple[bytes, str], one_page: bool = True) -> tuple[bytes, int, bool, dict]:
    """"Mera design": (PDF, pages, fitted, report) of a tailored resume in the user's own uploaded design.
    Word: their file with the tailored words written in (docx_fill), printed by LibreOffice; it keeps its own
    spacing, so one_page can't tighten it. PDF: their look read from the file (pdf_style) and drawn by pdf.py."""
    from . import docx_fill, pdf_style

    data, kind = original
    if kind == "docx":
        filled, report = docx_fill.fill(data, r)
        out = docx_fill.to_pdf(filled)
        pages = docx_fill.pdf_pages(out)
        return out, pages, pages == 1, report
    style = pdf_style.read(data)
    out, pages, fitted = pdf.resume_pdf_info(r, "original", None, one_page, style=style)
    return out, pages, fitted, {"replaced": ["everything"], "kept": [], "style": style.get("summary", "")}


def build_file(kind: str, snapshot: dict, original=None) -> bytes:
    """The PDF for an application, from its saved snapshot (so a download later gives the same file).
    original: a function giving the user's uploaded file, used when the snapshot's template is "original"."""
    r = snapshot if kind == "tailored" else snapshot.get("structured")
    if snapshot.get("template") == "original" and isinstance(r, dict) and original is not None:
        src = original() if callable(original) else original
        if src:
            try:
                return original_resume_pdf(r, src, snapshot.get("one_page", True) is not False)[0]
            except Exception:  # noqa: BLE001 - an application must still get a resume: fall back to Classic
                import logging

                logging.getLogger(__name__).exception("own-design resume failed; sending Classic instead")
        snapshot = {**snapshot, "template": "classic"}
    if kind == "tailored":
        return pdf.resume_pdf(snapshot, snapshot.get("template", "classic"), snapshot.get("font"), snapshot.get("one_page", True) is not False)
    if isinstance(snapshot.get("structured"), dict):
        return pdf.resume_pdf(snapshot["structured"], snapshot.get("template", "classic"), snapshot.get("font"), snapshot.get("one_page", True) is not False)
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
                from_memory: int = 0, by_ai: int = 0, left_empty: int | None = None) -> None:
    """What the extension managed to fill. Counts only go up: a multi-step form reports after every step."""
    values = {"fields_filled": max(0, min(int(fields), 500)), "resume_attached": int(bool(attached)),
              "cover_letter_attached": int(bool(cover_letter)), "from_memory": max(0, min(int(from_memory), 500)),
              "by_ai": max(0, min(int(by_ai), 500))}
    # CASE: Postgres has GREATEST, but this keeps the counts only going up in one plain statement.
    sets = ", ".join(f"{c} = CASE WHEN {c} > ? THEN {c} ELSE ? END" for c in values)
    params = [v for n in values.values() for v in (n, n)]
    conn.execute(f"UPDATE applications SET {sets} WHERE id = ? AND user_id = ?", (*params, app_id, user_id))
    if left_empty is not None:  # what is still empty now (the latest step), not the most ever
        conn.execute("UPDATE applications SET left_empty = ? WHERE id = ? AND user_id = ?",
                     (max(0, min(int(left_empty), 500)), app_id, user_id))
    conn.commit()


def fill_stats(conn, days: int = 30) -> dict:
    """Autofill per application system over the last `days` days: how much of each form it filled, how often the
    resume went in, how often the form was sent. Shows where autofill needs work."""
    since = datetime.fromtimestamp(datetime.now().timestamp() - days * 86400).isoformat(timespec="seconds")
    rows = conn.execute("SELECT site, fields_filled, from_memory, by_ai, left_empty, resume_attached, submitted_at "
                        "FROM applications WHERE filled_at >= ?", (since,)).fetchall()
    by: dict[str, dict] = {}
    for r in rows:
        name = ats_of(r["site"])
        s = by.setdefault(name, {"ats": name, "forms": 0, "filled": 0, "left": 0, "from_memory": 0, "by_ai": 0,
                                 "resume": 0, "submitted": 0, "nothing": 0})
        filled = r["fields_filled"] + r["from_memory"] + r["by_ai"]
        s["forms"] += 1
        s["filled"] += filled
        s["left"] += r["left_empty"]
        s["from_memory"] += r["from_memory"]
        s["by_ai"] += r["by_ai"]
        s["resume"] += 1 if r["resume_attached"] else 0
        s["submitted"] += 1 if r["submitted_at"] else 0
        s["nothing"] += 1 if filled == 0 and not r["resume_attached"] else 0
    items = []
    for s in by.values():
        total = s["filled"] + s["left"]
        items.append({**s, "fill_rate": round(100 * s["filled"] / total) if total else None,
                      "resume_rate": round(100 * s["resume"] / s["forms"]),
                      "submit_rate": round(100 * s["submitted"] / s["forms"])})
    items.sort(key=lambda x: (-x["forms"], x["ats"]))
    filled = sum(x["filled"] for x in items)
    left = sum(x["left"] for x in items)
    return {"days": days, "forms": len(rows), "fill_rate": round(100 * filled / (filled + left)) if filled + left else None,
            "items": items}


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
SENSITIVE = re.compile(r"\b(gender|sex|race|ethnic\w*|veteran|disab\w*|caste|(?<!job )(?<!role )(?<!position )(?<!product )(?<!skill )(?<!functional )category|religio\w*|birth|dob|age|marital|"
                       r"pronoun\w*|sexual\w*|nationality|passport|aadhaa?r|pan( card| number)?|ssn|social security|"
                       r"password|signature|i (hereby )?(certify|confirm|agree|declare|consent|acknowledge)|by typing|terms|privacy policy|"
                       r"criminal|convict\w*|medical|health condition)\b", re.I)
# Answers that are identity numbers or contact details: never kept as a "saved answer".
_IDENTIFIER = re.compile(r"\b\d{4}\s?\d{4}\s?\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b|[^@\s]+@[^@\s]+\.\w+|\+?\d[\d\s-]{9,}\d")
_STOP = {"the", "a", "an", "you", "your", "do", "are", "is", "of", "to", "in", "for", "and", "or", "have", "what",
         "please", "if", "any", "with", "this", "on", "at", "be", "we", "our", "us", "can", "will", "would", "how"}
QUESTION_MAX, ANSWER_MAX = 300, 4000
KINDS = ("text", "textarea", "select", "radio", "checkbox")


def question_key(q: str) -> str:
    """A question as matching sees it: lower case, no punctuation, "required" marks or extra spaces."""
    q = unicodedata.normalize("NFKC", q or "")
    q = re.sub(r"\bU\.S\.(A\.)?|\bUSA?\b", "usa", q).lower()  # the country, not the word "us" (which matching skips)
    q = re.sub(r"\((required|optional)\)|\brequired\b|[*✱]", " ", q)
    q = re.sub(r"[^\w\s]", " ", q)
    return re.sub(r"\s+", " ", q).strip()[:QUESTION_MAX]


def _words(key: str) -> set[str]:
    return {w for w in key.split() if w not in _STOP and len(w) > 1}


# Words a rewording may add or drop without changing what is asked. Any other extra word changes the subject:
# "years of React experience" must not get the answer to "years of React Native experience".
_FILLER = {"kindly", "mention", "enter", "provide", "specify", "state", "share", "tell", "us", "me", "number", "no",
           "total", "approx", "approximately", "exact", "currently", "current", "many", "much", "long", "yrs", "years",
           "year", "time", "describe", "briefly", "brief", "own", "really", "here", "below", "field", "answer",
           "my", "it", "there", "which", "that", "these", "those", "has", "had", "does", "did", "was", "were", "been",
           "able", "willing", "ok", "okay", "fine", "comfortable", "days", "months", "lpa", "inr",
           "lakhs", "lakh", "rupees", "per", "annum"}


# Work permission, visa or "do you live near this office": right for one job's place only. Without the place in the
# question ("the country where this job is located") the answer for a job in Germany would go to one in the US.
_PLACE_BOUND = re.compile(r"\b(authori[sz](ed|ation)|eligib\w+|permitted|right|permit)\b.{0,30}\bwork\b|\bwork (authori[sz]ation|permit|visa)\b|"
                          r"\bspons[eo]r|\bvisa\b|\b(this|the|our|job'?s?) (location|office|city|country)\b|\blocation (specified|listed)\b", re.I)
_NAMED_PLACE = re.compile(r"\b(US|USA|UK|UAE|EU)\b|\bU\.[SK]\.|\b(?:in|within|to)\s+(?:the\s+)?(?!Country|Location|Office|City|Job|Work|Company)[A-Z][a-z]+")


def one_place_only(question: str) -> bool:
    return bool(_PLACE_BOUND.search(question) and not _NAMED_PLACE.search(question))


def similar(a_key: str, b_key: str) -> float:
    if a_key == b_key:
        return 1.0
    a, b = _words(a_key), _words(b_key)
    if not (a - _FILLER) or not (b - _FILLER) or (a ^ b) - _FILLER:
        return 0.0
    return 0.9  # the same question, reworded only with filler words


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
        if len(key) < 4 or not a or SENSITIVE.search(q) or _IDENTIFIER.search(a) or one_place_only(q):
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
        if SENSITIVE.search(text) or one_place_only(text):  # the second also for answers saved before this rule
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
