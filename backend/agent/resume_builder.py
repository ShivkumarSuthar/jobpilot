"""Master resume builder helpers: validation, plain-text sync, starter template, and heuristic text import.

All functions here run in pure Python (no AI calls, no external API keys).
"""
from __future__ import annotations

import re

from .writer import RESUME_SCHEMA, clean_resume

TEMPLATES = ("classic", "modern", "compact")

_EMAIL_RE = re.compile(r"[\w.+-]+@[\w.-]+\.[a-z]{2,}", re.I)
_PHONE_RE = re.compile(r"(\+?\d[\d\s()-]{8,}\d)")
_URL_RE = re.compile(
    r"(?<![@\w.-])(?:https?://)?(?:www\.)?(?:linkedin\.com/in/[\w-]+|github\.com/[\w.-]+|gitlab\.com/[\w.-]+|"
    r"behance\.net/[\w.-]+|dribbble\.com/[\w.-]+|"
    r"(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:dev|io|me|app|tech|in|com|org|net|co|ai|xyz|site|info)(?:/[\w./?%&=~-]*)?)",
    re.I,
)
_IGNORED_LINK_HOSTS = ("gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "proton.me", "protonmail.com")
_BULLET_RE = re.compile(r"^\s*(?:[-•*▪●◦‣–]|\d+[.)])\s+(.+)$")
_DATE_RANGE_RE = re.compile(
    r"((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{1,2}/\d{4}|(?:19|20)\d{2})"
    r"\s*(?:[-–—]|to)\s*"
    r"(Present|Current|Now|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{1,2}/\d{4}|(?:19|20)\d{2})",
    re.I,
)
_YEAR_RE = re.compile(r"\b((?:19|20)\d{2}(?:\s*[-–—]\s*(?:(?:19|20)\d{2}|Present|Current))?)\b", re.I)

_SECTION_ALIASES = {
    "summary": re.compile(r"^(summary|professional summary|profile|objective|about(?: me)?|career objective)\b[:\s]*$", re.I),
    "skills": re.compile(r"^(technical\s+)?(skills|core competencies|tech stack|technologies|tools)\b[:\s]*$", re.I),
    "experience": re.compile(r"^(work\s+|professional\s+)?(experience|employment|work history|internships?)\b[:\s]*$", re.I),
    "projects": re.compile(r"^(key\s+|personal\s+|academic\s+)?projects?\b[:\s]*$", re.I),
    "education": re.compile(r"^(education|academics?|academic background|qualifications?)\b[:\s]*$", re.I),
    "certifications": re.compile(r"^(certifications?|licenses?(?:\s*&\s*certifications?)?|courses|training)\b[:\s]*$", re.I),
    "other": re.compile(r"^(achievements?|awards?|honors?|languages?|interests?|publications?|extracurriculars?|volunteering)\b[:\s]*$", re.I),
}


def normalize_template(template: str | None) -> str:
    t = (template or "").strip().lower()
    if t == "skills":  # legacy template id kept compatible
        return "compact"
    return t if t in TEMPLATES else "classic"


def clean_builder_resume(data: dict) -> dict:
    """Validate and normalize structured builder JSON into the shared resume shape."""
    cleaned = clean_resume(data)
    if not cleaned.get("notes"):
        cleaned["notes"] = {"keywords_used": [], "not_claimed": [], "changes": ""}
    return cleaned


def resume_to_text(r: dict) -> str:
    """Serialize structured builder JSON to clean plain text so scoring, checks, and AI prompts stay in sync."""
    lines: list[str] = []
    name = (r.get("name") or "").strip()
    headline = (r.get("headline") or "").strip()
    if name:
        lines.append(name)
    if headline:
        lines.append(headline)

    c = r.get("contact") or {}
    contact_parts = [
        (c.get("email") or "").strip(),
        (c.get("phone") or "").strip(),
        (c.get("location") or "").strip(),
        *[(u or "").strip() for u in (c.get("links") or []) if (u or "").strip()],
    ]
    contact_parts = [p for p in contact_parts if p]
    if contact_parts:
        lines.append(" | ".join(contact_parts))

    def section(title: str) -> None:
        if lines:
            lines.append("")
        lines.append(title)

    summary = (r.get("summary") or "").strip()
    if summary:
        section("Summary")
        lines.append(summary)

    skills = [g for g in (r.get("skills") or []) if isinstance(g, dict) and g.get("items")]
    if skills:
        section("Skills")
        for g in skills:
            grp = (g.get("group") or "").strip()
            items = ", ".join(str(x).strip() for x in g.get("items") or [] if str(x).strip())
            if items:
                lines.append(f"{grp}: {items}" if grp else items)

    experience = [e for e in (r.get("experience") or []) if isinstance(e, dict)]
    if experience:
        section("Experience")
        for e in experience:
            role_parts = [p for p in ((e.get("title") or "").strip(), (e.get("company") or "").strip()) if p]
            meta_parts = [p for p in ((e.get("location") or "").strip(),
                                      " – ".join(p for p in ((e.get("start") or "").strip(), (e.get("end") or "").strip()) if p)) if p]
            header = " — ".join(role_parts)
            if meta_parts:
                header = f"{header} ({', '.join(meta_parts)})" if header else ", ".join(meta_parts)
            if header:
                lines.append(header)
            for b in e.get("bullets") or []:
                bt = str(b or "").strip()
                if bt:
                    lines.append(f"• {bt}")

    projects = [p for p in (r.get("projects") or []) if isinstance(p, dict)]
    if projects:
        section("Projects")
        for p in projects:
            pname = (p.get("name") or "").strip()
            plink = (p.get("link") or "").strip()
            tech = ", ".join(str(t).strip() for t in (p.get("tech") or []) if str(t).strip())
            top = f"{pname} — {plink}" if pname and plink else (pname or plink)
            if top:
                lines.append(top)
            if tech:
                lines.append(f"Tech: {tech}")
            for b in p.get("bullets") or []:
                bt = str(b or "").strip()
                if bt:
                    lines.append(f"• {bt}")

    education = [e for e in (r.get("education") or []) if isinstance(e, dict)]
    if education:
        section("Education")
        for e in education:
            deg = " — ".join(p for p in ((e.get("degree") or "").strip(), (e.get("school") or "").strip()) if p)
            yr = (e.get("year") or "").strip()
            line = f"{deg} ({yr})" if deg and yr else (deg or yr)
            if line:
                lines.append(line)
            if (e.get("details") or "").strip():
                lines.append((e.get("details") or "").strip())

    certs = [str(x).strip() for x in (r.get("certifications") or []) if str(x).strip()]
    if certs:
        section("Certifications")
        for cert in certs:
            lines.append(f"• {cert}")

    for sec in r.get("other_sections") or []:
        if isinstance(sec, dict) and (sec.get("title") or "").strip() and sec.get("items"):
            section((sec.get("title") or "").strip())
            for it in sec.get("items") or []:
                st = str(it or "").strip()
                if st:
                    lines.append(f"• {st}")

    return "\n".join(lines).strip()


def starter_resume(name: str = "", email: str = "", cfg: dict | None = None,
                   apply_profile: dict | None = None) -> dict:
    """Starter structured resume pre-filled from account, search settings, and apply profile."""
    cfg = cfg or {}
    ap = apply_profile or {}
    profile = cfg.get("profile") or {}
    search = cfg.get("search") or {}

    full_name = " ".join(x for x in (ap.get("first_name", ""), ap.get("last_name", "")) if x).strip()
    full_name = full_name or (profile.get("name") or "").strip() or (name or "").strip()
    headline = (ap.get("current_title") or "").strip()
    if not headline and search.get("keywords"):
        headline = str(search["keywords"][0]).strip().title()

    links = [str(ap.get(k) or "").strip() for k in ("linkedin", "github", "portfolio") if str(ap.get(k) or "").strip()]
    city = (ap.get("city") or "").strip()
    if not city and search.get("locations"):
        city = str(search["locations"][0]).strip()

    skills_list = [str(s).strip() for s in (search.get("skills") or []) if str(s).strip()]
    skills = [{"group": "Core Skills", "items": skills_list}] if skills_list else [{"group": "Core Skills", "items": []}]

    exp = []
    if ap.get("current_title") or ap.get("current_company"):
        exp.append({
            "title": str(ap.get("current_title") or ""),
            "company": str(ap.get("current_company") or ""),
            "location": city,
            "start": "",
            "end": "Present",
            "bullets": [],
        })

    edu = []
    if ap.get("degree") or ap.get("college"):
        edu.append({
            "degree": str(ap.get("degree") or ""),
            "school": str(ap.get("college") or ""),
            "year": str(ap.get("graduation_year") or ""),
            "details": "",
        })

    return clean_builder_resume({
        "name": full_name,
        "headline": headline,
        "contact": {
            "email": str(ap.get("email") or email or "").strip(),
            "phone": str(ap.get("phone") or "").strip(),
            "location": city,
            "links": links,
        },
        "summary": "",
        "skills": skills,
        "experience": exp,
        "projects": [],
        "education": edu,
        "certifications": [],
        "other_sections": [],
        "notes": {"keywords_used": [], "not_claimed": [], "changes": ""},
    })


def _strip_bullet(ln: str) -> str:
    m = _BULLET_RE.match(ln)
    return m.group(1).strip() if m else ln.strip()


def _classify_heading(line: str) -> tuple[str, str] | None:
    s = line.strip().rstrip(":").strip()
    if not s or len(s) > 48:
        return None
    for kind, rx in _SECTION_ALIASES.items():
        if rx.match(s):
            return kind, s
    return None


def _split_skills(raw: str) -> list[str]:
    """Split skill items on commas/pipes/bullets without breaking inside parentheses like AWS (EC2, S3, RDS, IAM)."""
    items: list[str] = []
    buf: list[str] = []
    depth = 0
    for ch in raw:
        if ch == "(":
            depth += 1
            buf.append(ch)
        elif ch == ")":
            depth = max(0, depth - 1)
            buf.append(ch)
        elif depth == 0 and ch in ",|•·":
            tok = "".join(buf).strip()
            if tok:
                items.append(tok)
            buf = []
        else:
            buf.append(ch)
    tok = "".join(buf).strip()
    if tok:
        items.append(tok)
    return items


# Places as they stand behind a company's name. Without them "FinPay Labs, Jaipur" was read as "FinPay" in "Labs, Jaipur", and that
# name goes into application forms and onto LinkedIn.
_PLACES = frozenset("""india|usa|us|uk|uae|united states|united kingdom|canada|singapore|germany|australia|dubai|london|new york|remote|work from home|wfh|hybrid
bangalore|bengaluru|hyderabad|secunderabad|pune|chennai|mumbai|navi mumbai|bombay|thane|delhi|new delhi|delhi ncr|ncr|gurgaon|gurugram|noida|greater noida
ghaziabad|faridabad|kolkata|calcutta|ahmedabad|gandhinagar|surat|vadodara|baroda|rajkot|jaipur|jodhpur|udaipur|kota|ajmer|bikaner|kochi|cochin|trivandrum
thiruvananthapuram|kozhikode|calicut|thrissur|chandigarh|mohali|panchkula|ludhiana|amritsar|jalandhar|indore|bhopal|gwalior|jabalpur|ujjain|coimbatore|madurai
trichy|tiruchirappalli|salem|vellore|mysore|mysuru|mangalore|mangaluru|hubli|belgaum|lucknow|kanpur|varanasi|agra|prayagraj|allahabad|meerut|patna|ranchi
jamshedpur|bhubaneswar|cuttack|rourkela|raipur|nagpur|nashik|nasik|aurangabad|kolhapur|solapur|visakhapatnam|vizag|vijayawada|guntur|tirupati|warangal|guwahati
dehradun|haridwar|roorkee|shimla|jammu|srinagar|goa|panaji|pondicherry|puducherry
karnataka|maharashtra|telangana|tamil nadu|tamilnadu|kerala|gujarat|rajasthan|haryana|punjab|uttar pradesh|up|madhya pradesh|mp|west bengal|bihar|jharkhand
odisha|chhattisgarh|andhra pradesh|assam|uttarakhand|himachal pradesh""".replace("\n", "|").split("|"))


def is_place(text: str) -> bool:
    """Only a place: "Pune", "Jaipur, India"."""
    parts = [p for p in re.split(r"\s*[,|/()]\s*", (text or "").strip().lower().rstrip(".")) if p]
    return bool(parts) and all(p in _PLACES for p in parts)


def _split_company_location(company: str) -> tuple[str, str]:
    """Split a trailing 'City, Country' (or '· City, State') off an experience company string."""
    s = (company or "").strip(" |·,-–—")
    if not s:
        return "", ""
    if "·" in s:
        left, right = s.rsplit("·", 1)
        if left.strip() and right.strip():
            return left.strip(" ,|—-"), right.strip(" ,|·—-")
    parts = [p.strip() for p in re.split(r"[,|]", s) if p.strip()]
    place: list[str] = []
    while len(parts) > 1 and is_place(parts[-1]):
        place.insert(0, parts.pop())
    if place:
        words = parts[-1].split() if len(parts) == 1 else []
        for n in (2, 1):  # "Dev Technosys Jaipur, India": the city stands right behind the name
            if len(words) > n and not any(is_place(p) and p.lower() not in ("india", "remote") for p in place) and is_place(" ".join(words[-n:])):
                place.insert(0, " ".join(words[-n:]))
                parts = [" ".join(words[:-n])]
                break
        return ", ".join(parts), ", ".join(place)
    # Prefer splitting right after a company legal suffix when present ("Dev Technosys Pvt Ltd Jaipur, India").
    m = re.match(
        r"^(?P<comp>.+?\b(?:Pvt\.?\s*Ltd\.?|Ltd\.?|Inc\.?|LLC|LLP|Corp\.?))\s+(?P<loc>[A-Z][A-Za-z., ]{2,45})$",
        s,
    )
    if not m:
        m = re.match(
            r"^(?P<comp>.+?)\s+(?P<loc>[A-Z][A-Za-z.]+,\s*[A-Z][A-Za-z.]+(?:\s+[A-Z][A-Za-z.]+)?)$",
            s,
        )
    if m and m.group("comp").strip() and "," not in m.group("comp"):
        return m.group("comp").strip(" ,|·—-"), m.group("loc").strip()
    return s, ""


_JOB_WORD = re.compile(r"\b(engineer|developer|programmer|designer|manager|analyst|consultant|architect|intern|trainee|executive|associate|lead|specialist|"
                       r"administrator|accountant|nurse|teacher|officer|assistant|coordinator|tester|scientist|recruiter|head|director)\b", re.I)


def _split_role_company(header: str) -> tuple[str, str]:
    for sep in (" — ", " - ", " | ", " at ", ", "):
        if sep in header:
            left, right = header.split(sep, 1)
            left, right = left.strip(), right.strip()
            if sep != " at " and _JOB_WORD.search(right) and not _JOB_WORD.search(left):  # the company stands first
                return right, left
            return left, right
    return header.strip(), ""


def parse_resume_text(text: str, *, fallback_name: str = "", fallback_email: str = "") -> dict:
    """Heuristic plain-text parser converting an uploaded resume into structured builder JSON (free, no AI)."""
    raw_lines = [ln.rstrip() for ln in (text or "").replace("\r", "").split("\n")]
    lines = [ln.strip() for ln in raw_lines if ln.strip()]
    head_text = "\n".join(lines[:8])

    email_m = _EMAIL_RE.search(head_text) or _EMAIL_RE.search(text or "")
    email = email_m.group(0) if email_m else fallback_email

    phone_m = _PHONE_RE.search(head_text)
    phone = ""
    if phone_m and len(re.sub(r"\D", "", phone_m.group(1))) >= 10:
        phone = re.sub(r"\s+", " ", phone_m.group(1)).strip()

    links: list[str] = []
    # Strip email addresses before scanning for URLs so "name@gmail.com" never becomes "https://gmail.com" or "https://name.dev".
    head_no_emails = _EMAIL_RE.sub(" ", head_text)
    for m in _URL_RE.finditer(head_no_emails):
        u = m.group(0).rstrip(".,)|")
        if "@" in u or u.lower() == email.lower():
            continue
        low_u = u.lower()
        if any(low_u.endswith(h) or f"://{h}" in low_u or f"www.{h}" in low_u for h in _IGNORED_LINK_HOSTS):
            continue
        if not low_u.startswith(("http://", "https://")):
            u = f"https://{u}"
        if u not in links:
            links.append(u)

    name = fallback_name.strip()
    headline = ""
    location = ""

    # Section splitting
    buckets: list[tuple[str, str, list[str]]] = []
    header_lines: list[str] = []
    cur_kind, cur_title, cur_lines = "", "", []

    for ln in lines:
        heading = _classify_heading(ln)
        if heading:
            if cur_kind:
                buckets.append((cur_kind, cur_title, cur_lines))
            cur_kind, cur_title = heading
            cur_lines = []
        elif not cur_kind:
            header_lines.append(ln)
        else:
            cur_lines.append(ln)
    if cur_kind:
        buckets.append((cur_kind, cur_title, cur_lines))

    # Extract name/headline/location from header_lines before first section
    for idx, hl in enumerate(header_lines[:6]):
        has_real_contact = bool(
            _EMAIL_RE.search(hl)
            or _PHONE_RE.search(hl)
            or "linkedin.com" in hl.lower()
            or "github.com" in hl.lower()
            or _URL_RE.search(_EMAIL_RE.sub(" ", hl))
        )
        if idx == 0 and not has_real_contact and "|" not in hl and len(hl) <= 60:
            name = hl
        elif idx == 1 and not has_real_contact and len(hl) <= 90 and not headline:
            headline = hl
        elif "|" in hl:
            for part in hl.split("|"):
                p = part.strip()
                if not p or _EMAIL_RE.search(p) or _PHONE_RE.search(p) or _URL_RE.search(_EMAIL_RE.sub(" ", p)):
                    continue
                if len(p) <= 45 and not location:
                    location = p
        elif idx >= 2 and not has_real_contact and not location and "," in hl and len(hl) <= 45:
            location = hl.strip()

    summary = ""
    skills: list[dict] = []
    experience: list[dict] = []
    projects: list[dict] = []
    education: list[dict] = []
    certifications: list[str] = []
    other_sections: list[dict] = []

    for kind, title, sec_lines in buckets:
        if kind == "summary":
            summary = " ".join(sec_lines)
        elif kind == "skills":
            for ln in sec_lines:
                clean_ln = _strip_bullet(ln)
                if ":" in clean_ln:
                    grp, rest = clean_ln.split(":", 1)
                    items = _split_skills(rest)
                    if items:
                        skills.append({"group": grp.strip()[:40], "items": items})
                else:
                    items = _split_skills(clean_ln)
                    if items:
                        skills.append({"group": "Skills" if not skills else f"Group {len(skills) + 1}", "items": items})
        elif kind == "experience":
            current: dict | None = None
            for i_ln, ln in enumerate(sec_lines):
                bm = _BULLET_RE.match(ln)
                if bm:
                    if current is None:
                        current = {"title": "Experience", "company": "", "location": "", "start": "", "end": "", "bullets": []}
                    current["bullets"].append(bm.group(1).strip())
                    continue
                dm = _DATE_RANGE_RE.search(ln)
                next_has_date = (i_ln + 1 < len(sec_lines)) and bool(_DATE_RANGE_RE.search(sec_lines[i_ln + 1]))
                looks_like_company_line = next_has_date and len(ln) <= 60 and not ln.rstrip().endswith(".")
                looks_like_header = (
                    (any(sep in ln for sep in (" — ", " - ", " | ")) and not ln.rstrip().endswith("."))
                    or looks_like_company_line
                )
                # Handle 2-line experience headers:
                # (a) line 1 = "Company", line 2 = "Role | Jan 2023 - Present"
                # (b) line 1 = "Role — Company", line 2 = "Jan 2023 - Present | City, Country"
                if dm and current is not None and not current["start"] and not current["bullets"]:
                    start, end = dm.group(1), dm.group(2)
                    rest = _DATE_RANGE_RE.sub("", ln).strip(" |·,-–—()")
                    if not current["company"]:
                        role, comp_raw = _split_role_company(rest)
                        company, place = _split_company_location(current["title"])
                        current["company"], current["location"] = company, place or current["location"]
                        current["title"] = role or current["title"]
                        if comp_raw and not current["location"]:
                            current["location"] = comp_raw
                    else:
                        if rest and not current["location"]:
                            current["location"] = rest
                    current["start"] = start
                    current["end"] = end
                    continue
                if dm or (current is None) or (looks_like_header and len(ln) <= 110 and current["bullets"]):
                    if current and (current["title"] or current["bullets"]):
                        experience.append(current)
                    start, end = (dm.group(1), dm.group(2)) if dm else ("", "")
                    rest = _DATE_RANGE_RE.sub("", ln).strip(" |·,-–—()")
                    role, comp_raw = _split_role_company(rest)
                    comp, loc = ("", comp_raw) if is_place(comp_raw) else _split_company_location(comp_raw)
                    current = {"title": role, "company": comp, "location": loc, "start": start, "end": end, "bullets": []}
                elif current is not None:
                    if not current["company"] and len(ln) <= 60 and not ln.rstrip().endswith("."):
                        comp, loc = _split_company_location(ln)
                        if current["location"] and not current["start"]:  # "Infosys, Pune", then the title
                            comp, current["title"] = current["title"], ln
                        current["company"] = comp
                        if loc and not current["location"]:
                            current["location"] = loc
                    else:
                        current["bullets"].append(ln)
            if current and (current["title"] or current["bullets"]):
                experience.append(current)
        elif kind == "projects":
            current_p: dict | None = None
            for ln in sec_lines:
                bm = _BULLET_RE.match(ln)
                if bm:
                    if current_p is None:
                        current_p = {"name": "Project", "link": "", "tech": [], "bullets": []}
                    current_p["bullets"].append(bm.group(1).strip())
                elif ln.lower().startswith(("tech:", "stack:", "technologies:")):
                    if current_p is None:
                        current_p = {"name": "Project", "link": "", "tech": [], "bullets": []}
                    tech_str = ln.split(":", 1)[1]
                    current_p["tech"] = [t.strip() for t in re.split(r"[,|]", tech_str) if t.strip()]
                elif current_p is None or (len(ln) <= 90 and current_p["bullets"]):
                    if current_p and (current_p["name"] or current_p["bullets"]):
                        projects.append(current_p)
                    um = _URL_RE.search(ln)
                    link = um.group(0) if um else ""
                    if link and not link.startswith(("http://", "https://")):
                        link = f"https://{link}"
                    pname = _URL_RE.sub("", ln).strip(" |·,-–—()")
                    current_p = {"name": pname or "Project", "link": link, "tech": [], "bullets": []}
                else:
                    current_p["bullets"].append(ln)
            if current_p and (current_p["name"] or current_p["bullets"]):
                projects.append(current_p)
        elif kind == "education":
            _deg_re = re.compile(
                r"\b(?:b\.?\s?tech|b\.?\s?e|m\.?\s?tech|m\.?\s?e|b\.?\s?sc|bsc|m\.?\s?sc|msc|bca|mca|bba|mba|"
                r"b\.?\s?com|m\.?\s?com|b\.?\s?des|m\.?\s?des|bachelor|master|diploma|ph\.?\s?d|phd)\b",
                re.I,
            )
            _sch_re = re.compile(r"\b(?:university|institute|college|school|iit|nit|iim|bits)\b", re.I)
            for ln in sec_lines:
                clean_ln = _strip_bullet(ln)
                ym = _YEAR_RE.search(clean_ln)
                yr = ym.group(1) if ym else ""
                rest = _YEAR_RE.sub("", clean_ln).strip(" |·,-–—")
                if rest.startswith("(") and rest.endswith(")") and rest.count("(") == 1:
                    rest = rest[1:-1].strip()
                low_ln = clean_ln.lower()
                has_deg = bool(_deg_re.search(clean_ln))
                has_sch = bool(_sch_re.search(clean_ln))
                # Handle stacked multi-line education:
                # (a) degree -> school -> year
                # (b) degree -> "school | year"
                if education and not rest and yr and not education[-1]["year"]:
                    education[-1]["year"] = yr
                elif education and not has_deg and has_sch and not education[-1]["school"]:
                    education[-1]["school"] = rest.strip(" |·,-–—")
                    if yr and not education[-1]["year"]:
                        education[-1]["year"] = yr
                elif education and not yr and (
                    any(k in low_ln for k in ("cgpa", "gpa", "%", "percentage", "grade", "honors"))
                    or (len(clean_ln) < 60 and not has_sch and not has_deg)
                ):
                    prev = education[-1]
                    prev["details"] = f"{prev['details']} · {clean_ln}".strip(" ·") if prev["details"] else clean_ln
                else:
                    deg, school = _split_role_company(rest)
                    education.append({"degree": deg, "school": school, "year": yr, "details": ""})
        elif kind == "certifications":
            for ln in sec_lines:
                c_ln = _strip_bullet(ln)
                if c_ln:
                    certifications.append(c_ln)
        elif kind == "other":
            items = [_strip_bullet(ln) for ln in sec_lines if _strip_bullet(ln)]
            if items:
                other_sections.append({"title": title, "items": items})

    return clean_builder_resume({
        "name": name,
        "headline": headline,
        "contact": {"email": email, "phone": phone, "location": location, "links": links[:6]},
        "summary": summary,
        "skills": skills,
        "experience": experience,
        "projects": projects,
        "education": education,
        "certifications": certifications,
        "other_sections": other_sections,
        "notes": {"keywords_used": [], "not_claimed": [], "changes": ""},
    })


def _norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "")).strip().lower()


def apply_fix_to_resume(resume: dict, *, kind: str, before: str, after: str) -> tuple[dict, bool]:
    """Apply an AI review suggestion directly into structured Builder JSON (summary or bullet).

    Returns (updated_resume, applied_bool).
    """
    r = clean_builder_resume(resume)
    after_clean = (after or "").strip()
    if not after_clean:
        return r, False

    if kind == "summary":
        r["summary"] = after_clean[:1500]
        return r, True

    target_norm = _norm_ws(before)
    for bucket in (r["experience"], r["projects"]):
        for entry in bucket:
            bullets = entry.get("bullets") or []
            for idx, b in enumerate(bullets):
                if b == before or (target_norm and _norm_ws(b) == target_norm):
                    bullets[idx] = after_clean[:600]
                    return r, True
    return r, False


def merge_apply_profile(resume: dict, apply_profile: dict, *, fallback_name: str = "",
                        fallback_email: str = "") -> dict:
    """Fill empty contact, headline, current role, and education fields from Apply profile without overwriting edits."""
    r = clean_builder_resume(resume)
    ap = apply_profile or {}

    full_name = " ".join(x for x in (ap.get("first_name", ""), ap.get("last_name", "")) if x).strip()
    if not r["name"] and (full_name or fallback_name):
        r["name"] = (full_name or fallback_name).strip()[:120]
    if not r["headline"] and ap.get("current_title"):
        r["headline"] = str(ap["current_title"]).strip()[:200]

    c = r["contact"]
    if not c["email"] and (ap.get("email") or fallback_email):
        c["email"] = str(ap.get("email") or fallback_email).strip()[:200]
    if not c["phone"] and ap.get("phone"):
        c["phone"] = str(ap["phone"]).strip()[:60]
    if not c["location"] and ap.get("city"):
        city = str(ap["city"]).strip()
        country = str(ap.get("country") or "").strip()
        c["location"] = f"{city}, {country}".strip(", ")[:120] if country else city[:120]

    existing_links = {lnk.lower().rstrip("/") for lnk in c["links"] if lnk}
    for k in ("linkedin", "github", "portfolio"):
        val = str(ap.get(k) or "").strip()
        if val and val.lower().rstrip("/") not in existing_links and len(c["links"]) < 8:
            c["links"].append(val)
            existing_links.add(val.lower().rstrip("/"))

    if not r["experience"] and (ap.get("current_title") or ap.get("current_company")):
        r["experience"].append({
            "title": str(ap.get("current_title") or "").strip(),
            "company": str(ap.get("current_company") or "").strip(),
            "location": str(ap.get("city") or "").strip(),
            "start": "",
            "end": "Present",
            "bullets": [],
        })

    if not r["education"] and (ap.get("degree") or ap.get("college")):
        r["education"].append({
            "degree": str(ap.get("degree") or "").strip(),
            "school": str(ap.get("college") or "").strip(),
            "year": str(ap.get("graduation_year") or "").strip(),
            "details": "",
        })

    return clean_builder_resume(r)


_BULLET_SCHEMA = {
    "type": "object",
    "properties": {
        "after": {"type": "string"},
        "ask_metric": {"type": "string"},
    },
    "required": ["after", "ask_metric"],
    "additionalProperties": False,
}

_SUMMARY_SCHEMA = {
    "type": "object",
    "properties": {"summary": {"type": "string"}},
    "required": ["summary"],
    "additionalProperties": False,
}


def ai_rewrite_bullet(llm, model: str, bullet: str, *, role: str = "", context: str = "") -> dict:
    """Strengthen one resume bullet using only true facts; suggest a metric question if numbers are missing."""
    system = (
        "You are an expert technical recruiter and ATS resume editor. Rewrite one resume bullet to start with a strong "
        "action verb, read crisply in 1-2 lines, and never use first-person pronouns. "
        "CRITICAL: Never invent numbers, percentages, tools, or outcomes not present in the original bullet. "
        "If adding a metric would make it stronger and none exists, keep 'after' truthful and put a short question in 'ask_metric' (else '')."
    )
    user = (
        (f"Target role/headline: {role}\n" if role else "")
        + (f"Role/project context: {context}\n" if context else "")
        + f"Original bullet:\n{bullet.strip()[:600]}"
    )
    out = llm.ask(model=model, system=system, user=user, effort="low", max_tokens=1000, schema=_BULLET_SCHEMA)
    if not isinstance(out, dict):
        raise ValueError("Expected object from bullet rewrite")
    return {
        "after": str(out.get("after") or "").strip()[:600] or bullet.strip()[:600],
        "ask_metric": str(out.get("ask_metric") or "").strip()[:250],
    }


def ai_write_summary(llm, model: str, resume: dict, cfg: dict | None = None) -> str:
    """Write a crisp 2-3 sentence summary strictly from the user's current builder resume facts."""
    cleaned = clean_builder_resume(resume)
    text = resume_to_text(cleaned)
    roles = ", ".join((cfg or {}).get("search", {}).get("keywords", []) or []) or cleaned.get("headline") or "the target role"
    system = (
        "You write concise 2-3 sentence professional resume summaries in third-person (no 'I' or 'my'). "
        "Use ONLY facts present in the candidate's resume below. Never invent years, companies, or skills."
    )
    user = f"Target role: {roles}\n\n<resume>\n{text[:12000]}\n</resume>"
    out = llm.ask(model=model, system=system, user=user, effort="low", max_tokens=800, schema=_SUMMARY_SCHEMA)
    if not isinstance(out, dict):
        raise ValueError("Expected object from summary writer")
    return str(out.get("summary") or "").strip()[:1500]


def ai_parse_resume(llm, model: str, text: str) -> dict:
    """Parse messy plain-text / multi-column PDF text into clean structured Resume Builder JSON."""
    system = (
        "Extract the candidate's resume into structured JSON. Preserve ALL real facts, companies, dates, titles, "
        "projects, degrees, links, and numbers verbatim or cleanly formatted. Never invent missing details; "
        "use empty strings or empty lists for absent fields, and empty strings/lists in notes."
    )
    user = f"<resume_text>\n{(text or '').strip()[:18000]}\n</resume_text>"
    raw = llm.ask(model=model, system=system, user=user, effort="medium", max_tokens=12000, schema=RESUME_SCHEMA)
    return clean_builder_resume(raw)


def merge_confirmations(resume: dict, confirmations: dict) -> tuple[dict, list[str]]:
    """Merge user-confirmed skills, projects, certifications, and metrics into Master Resume Builder JSON."""
    r = clean_builder_resume(resume)
    if not isinstance(confirmations, dict):
        return r, []
    changes: list[str] = []

    # 1. Skills (skip "learning"-only items; deduplicate case-insensitively across groups)
    existing_skills = {
        str(it).strip().lower()
        for g in r["skills"]
        for it in (g.get("items") or [])
        if str(it).strip()
    }
    to_add_skills: list[str] = []
    for item in confirmations.get("confirmed_skills") or []:
        if not isinstance(item, dict):
            continue
        sk = str(item.get("skill") or "").strip()[:80]
        pl = str(item.get("placement") or "experience").strip()
        if not sk or pl == "learning":
            continue
        if sk.lower() not in existing_skills:
            existing_skills.add(sk.lower())
            to_add_skills.append(sk)
    if to_add_skills:
        if r["skills"]:
            target_group = r["skills"][0]
            target_group["items"] = [*target_group.get("items", []), *to_add_skills][:60]
        else:
            r["skills"].append({"group": "Core Skills", "items": to_add_skills[:60]})
        changes.append(f"Added skills: {', '.join(to_add_skills)}")

    # 2. Projects (append to matching project or add a new project)
    for item in confirmations.get("project_updates") or []:
        if not isinstance(item, dict):
            continue
        ans = str(item.get("answer") or "").strip()[:500]
        if not ans:
            continue
        tgt = str(item.get("target_project") or "Project").strip()[:140]
        matched_proj = next(
            (p for p in r["projects"] if (p.get("name") or "").strip().lower() == tgt.lower()),
            None,
        )
        if matched_proj:
            if not any(_norm_ws(b) == _norm_ws(ans) for b in matched_proj.get("bullets") or []):
                matched_proj["bullets"] = [*matched_proj.get("bullets", []), ans][:60]
                changes.append(f"Updated project: {matched_proj['name']}")
        else:
            r["projects"].append({
                "name": tgt if tgt.lower() != "new project" else "Highlighted Project",
                "link": "",
                "tech": [],
                "bullets": [ans],
            })
            changes.append(f"Added project: {r['projects'][-1]['name']}")

    # 3. Certifications
    existing_certs = {c.strip().lower() for c in r["certifications"] if c.strip()}
    added_certs: list[str] = []
    for cert in confirmations.get("confirmed_certs") or []:
        c_str = str(cert or "").strip()[:160]
        if c_str and c_str.lower() not in existing_certs:
            existing_certs.add(c_str.lower())
            r["certifications"].append(c_str)
            added_certs.append(c_str)
    if added_certs:
        changes.append(f"Added certifications: {', '.join(added_certs)}")

    # 4. Metric answers on existing bullets
    for item in confirmations.get("metric_answers") or []:
        if not isinstance(item, dict):
            continue
        old_b = str(item.get("bullet") or "").strip()
        ans = str(item.get("answer") or "").strip()[:240]
        if not old_b or not ans:
            continue
        old_norm = _norm_ws(old_b)
        for bucket in (r["experience"], r["projects"]):
            for entry in bucket:
                bullets = entry.get("bullets") or []
                for idx, b in enumerate(bullets):
                    if (b == old_b or (old_norm and _norm_ws(b) == old_norm)) and ans.lower() not in b.lower():
                        bullets[idx] = f"{b.rstrip('.')} ({ans})".strip()[:600]
                        changes.append("Added confirmed metric to bullet")
                        break

    return clean_builder_resume(r), changes
