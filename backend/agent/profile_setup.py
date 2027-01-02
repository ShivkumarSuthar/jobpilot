"""The complete setup of a person's job sites (user, 2027-01-02, pictures dist/redesign/setup-*.png): what only they can answer, what
each site's profile still lacks, and how far they got.

`parts()` says for one site, from what the extension read there, which things are already right and what goes into the others. It is
the one place that decides this; where the boxes are on the page is the extension's business (setup.js). Facts come only from the
resume, the Apply profile and the answers. Nothing on the site is ever removed: a job or a school that is there stays, one the site
has and the resume hasn't is only mentioned (`newer`).

Kept in users.alert_setup next to the job alerts (alerts.setup_kept): "answers" and "site:<name>". No texts of the profile are kept."""
from __future__ import annotations

import json
import re
import unicodedata
from datetime import datetime

from . import alerts, profile_audit

SITES = ("linkedin", "naukri", "indeed")
OPEN_TO_WORK = ("no", "recruiters", "everyone")
JOBS, SCHOOLS = 3, 2     # the newest ones: each is a Save of its own
JOB_SKILLS = 5           # LinkedIn lets five skills hang on one job
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
_LEGAL = re.compile(r"\b(pvt|private|ltd|limited|llp|inc|llc|corp|corporation|co|company|technologies|technology|solutions|services|software|"
                    r"systems|group|india|the|and|of)\b")


# ------------------------------------------------------------------ what was kept
def _save(conn, uid: int, kept: dict) -> None:
    conn.execute("UPDATE users SET alert_setup = ? WHERE id = ?", (json.dumps(kept), uid))
    conn.commit()


def answers(conn, uid: int) -> dict | None:
    a = alerts.setup_kept(conn, uid).get("answers")
    return a if isinstance(a, dict) else None


def save_answers(conn, uid: int, given: dict) -> None:
    kept = alerts.setup_kept(conn, uid)
    kept["answers"] = {**given, "at": datetime.now().isoformat(timespec="seconds")}
    _save(conn, uid, kept)


def note_site(conn, uid: int, site: str, steps: list[dict]) -> None:
    """How one site ended. A later run over a few things only changes those; what was done before stays done."""
    kept = alerts.setup_kept(conn, uid)
    now = {s["id"] for s in steps}
    # skipped then, and no question any more now (logged in this time, another job in the resume): it must not stand there as left for ever
    old = {s["id"]: s for s in (kept.get(f"site:{site}") or {}).get("steps") or [] if s["id"] in now or s["status"] in ("saved", "right")}
    for s in steps:
        was = old.get(s["id"])
        if was and was["status"] == "saved" and s["status"] == "right":
            continue  # "already right" the next time: it was us
        old[s["id"]] = s
    kept[f"site:{site}"] = {"at": datetime.now().isoformat(timespec="seconds"), "steps": list(old.values())[-40:]}
    _save(conn, uid, kept)


def status(conn, uid: int) -> dict:
    """{linkedin: {state: "" | "done" | "left", at, steps}}: "left" = gone through, but something was skipped or not seen."""
    kept = alerts.setup_kept(conn, uid)
    out = {}
    for site in SITES:
        s = kept.get(f"site:{site}") or {}
        steps = s.get("steps") or []
        out[site] = {"state": "" if not steps else "done" if all(x["status"] in ("saved", "right") for x in steps) else "left",
                     "at": s.get("at"), "steps": steps}
    return out


# ------------------------------------------------------------------ reading what stands on the site
def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9+#]+", " ", (text or "").lower())).strip()


def _core(name: str) -> str:
    """"FinPay Labs Pvt. Ltd." -> "finpay labs": how the same company or school is found again under another spelling."""
    full = _plain(name)
    return re.sub(r"\s+", " ", _LEGAL.sub(" ", full)).strip() or full


def _names(text: str, name: str) -> bool:
    want = _core(name)
    return bool(want) and f" {want} " in f" {_plain(text)} "


def _unread(text: str | None) -> dict:
    """What we couldn't read is never written anew: a good text may stand there (user, 2027-01-02)."""
    return {"unread": True, "sub": "We couldn’t read it, so nothing is changed"} if text is None else {}


def _described(text: str, company: str, others: list[str]) -> bool:
    """Does the entry of this company say what was done there? Its lines = from the company's name to the next company's."""
    inside, words = False, 0
    for line in (text or "").split("\n"):
        if _names(line, company) and len(line) < 120:
            inside = True
        elif inside and len(line) < 120 and any(_names(line, o) for o in others):
            inside = False
        elif inside and len(line.strip()) > 45:
            words += len(line.split())
    return words >= 12


def newer_job(text: str, companies: list[str]) -> str:
    """A job the site calls the present one and the resume doesn't know: it is said, and left as it is."""
    lines = [x.strip() for x in (text or "").split("\n") if x.strip()]
    for i, line in enumerate(lines):
        if i and len(line) < 80 and re.search(r"(19|20)\d{2}.*\bpresent\b", line, re.I):
            around = lines[max(0, i - 2): i + 1]
            if any(_names(x, c) for x in around for c in companies):
                continue
            company = re.split(r"\s+·\s+", lines[i - 1])[0]
            return company[:80] if 1 < len(company) <= 80 else ""
    return ""


_MON = r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*"
_RANGE = re.compile(rf"(?:({_MON})\.?\s+)?((?:19|20)\d\d)\s*(?:to|-|–|—)\s*(?:(?:({_MON})\.?\s+)?((?:19|20)\d\d)|(present|till date|now))", re.I)


def _dates(line: str) -> tuple | None:
    """"Jan 2024 to May 2024 (5 months)" -> (1, 2024, 5, 2024); an end of (None, None) is today. None = no dates in it."""
    m = _RANGE.search(line) if len(line) < 120 else None
    if not m:
        return None
    num = lambda s: [x[:3].lower() for x in MONTHS].index(s[:3].lower()) + 1 if s else None  # noqa: E731
    return num(m[1]), int(m[2]), num(m[3]), int(m[4]) if m[4] else None


def _said(d: tuple) -> str:
    part = lambda m, y: " ".join(x for x in (MONTHS[m - 1][:3] if m else "", str(y)) if x)  # noqa: E731
    return f"{part(d[0], d[1])} to {part(d[2], d[3]) if d[3] else 'now'}"


def _entry(text: str, company: str) -> dict | None:
    """What the site shows for the job at this company: {title, dates, place, about}. Title = the line before the company, the dates right under it, then
    place and text until the next job. None when it can't be told apart (a company with several posts under it)."""
    lines = [x.strip() for x in (text or "").split("\n") if x.strip()]
    for i, line in enumerate(lines):
        if len(line) >= 120 or not _names(line, company):
            continue
        j = next((k for k in range(i, min(i + 4, len(lines))) if _dates(lines[k])), None)
        if j is None:
            return None
        title = lines[i - 1] if i and len(lines[i - 1]) < 80 and not _dates(lines[i - 1]) and not re.search(r"^(experience|employment)$|\b\d+ (yrs?|mos?)\b", lines[i - 1], re.I) else ""
        later = next((k for k in range(j + 1, len(lines)) if _dates(lines[k])), len(lines))
        rest = lines[j + 1:later]
        about = [x for x in rest if len(x) > 45]
        return {"title": title, "kind": any(_KIND.search(x) for x in lines[i:j + 1]), "dates": _dates(lines[j]), "about": " ".join(about), "short": [x for x in rest[:2] if len(x) <= 45]}
    return None


_KIND = re.compile(r"\b(full[- ]time|part[- ]time|self[- ]employed|freelance|contract|internship|apprenticeship|seasonal)\b", re.I)


def _kind(e: dict) -> list[dict]:
    """LinkedIn's "Employment type". Only what the title says ("Intern"); else `ask`: the person is asked once in the list, never guessed (user, 2027-01-02)."""
    m = _KIND.search(e["title"])
    known = "Internship" if re.search(r"\bintern(ship)?\b", e["title"], re.I) else m[1].capitalize().replace(" ", "-") if m else ""
    return [_field("emp_type", "choice", known, opt=True, ask=not known)]


def _same_title(a: str, b: str) -> bool:
    return not a or _plain(a).replace(" ", "") == _plain(b).replace(" ", "")  # "Front End" = "Frontend"


def _job_change(site: str, text: str, e: dict) -> dict | None:
    """Where the site's entry of this job differs from the resume: old titles and dates were called "Already right", or changed by half (user, 2027-01-02).
    Its own text is only replaced by a fuller one."""
    there = _entry(text, e["company"])
    if not there:
        return None
    d, what, fields = there["dates"], [], []
    mine = (e["start_month"], e["start_year"], None if e["current"] else e["end_month"], None if e["current"] else e["end_year"])
    known = e["start_year"] and (e["current"] or e["end_year"])
    if not _same_title(there["title"], e["title"]):
        what.append("title")
        fields.append(_field("title", "pick", e["title"], must=True))
    if known and (d[1] != mine[1] or d[3] != mine[3] or (d[0] and mine[0] and d[0] != mine[0]) or (d[2] and mine[2] and d[2] != mine[2])):
        what.append("dates")
        fields.append(_field("current", "check", bool(e["current"])))
        fields += [_field(f"{side}_{part}", "choice", w[part], must=True) for side, w in (("start", _when(*mine[:2])), ("end", _when(*mine[2:]))) for part in ("month", "year") if part in w]
    fuller = bool(e["description"]) and bool(there["about"]) and _plain(e["description"])[:40] not in _plain(there["about"]) and len(e["description"]) > len(there["about"])
    if fuller:
        what.append("text")
        fields.append(_field("description", "text", e["description"], must=True))
    if not what:
        return None
    if site == "linkedin" and e["location"] and not any(_city(x, e["location"].split(",")[0].strip()) for x in there["short"]):
        fields.append(_field("location", "pick", e["location"], opt=True))
    if site == "linkedin" and not there["kind"]:
        fields += _kind(e)
    return {"what": what, "fields": fields, "text": e["description"] if fuller else "",
            "old": "\n".join(x for x in (there["title"] if "title" in what else "", _said(d) if "dates" in what else "", there["about"][:300] if fuller else "") if x),
            "sub": ", ".join(x for x in (e["title"] if "title" in what else "", _said(mine) if "dates" in what else "", "what you did" if fuller else "") if x)}


def extra_jobs(text: str, companies: list[str]) -> list[str]:
    """Jobs the site shows and the resume doesn't have, maybe old ones: only said, never touched."""
    lines, out = [x.strip() for x in (text or "").split("\n") if x.strip()], []
    for i, line in enumerate(lines):
        d = _dates(line)
        if not d or not d[3] or i < 2:  # the one of today is newer_job's
            continue
        near = [x for x in lines[max(0, i - 3): i + 1] if len(x) < 120]
        if any(_names(x, c) for x in near for c in companies):
            continue
        head = [x for x in near if not _dates(x) and len(x) < 70 and not re.fullmatch(r"(full|part)[- ]time|internship|contract|freelance", x, re.I)][-2:]
        if head:
            out.append(f"{' at '.join(head)} ({_said(d)})"[:110])
    return out[:3]


def _when(month: int | None, year: int | None) -> dict:
    return {**({"month": MONTHS[month - 1]} if month else {}), **({"year": str(year)} if year else {})}


def _field(k: str, kind: str, v, **more) -> dict:
    return {"k": k, "kind": kind, "v": v, **more}


def _list(names: list[str], most: int = 3) -> str:
    return ", ".join(names[:most]) + (f" and {len(names) - most} more" if len(names) > most else "")


# ------------------------------------------------------------------ jobs and schools, for LinkedIn and Naukri alike
def _job_fields(e: dict, site: str, skills: list[str]) -> list[dict]:
    start, end = _when(e["start_month"], e["start_year"]), _when(e["end_month"], e["end_year"])
    out = [_field("title", "pick", e["title"], must=True), _field("company", "pick", e["company"], must=True),
           _field("current", "check", bool(e["current"]))]
    for side, d in (("start", start), ("end", {} if e["current"] else end)):
        out += [_field(f"{side}_{part}", "choice", d[part]) for part in ("month", "year") if part in d]
    if site == "linkedin" and e["location"]:
        out.append(_field("location", "pick", e["location"]))
    if site == "linkedin":
        out += _kind(e)
    if e["description"]:
        out.append(_field("description", "text", e["description"]))
    if skills:
        out.append(_field("skills", "chips", skills, opt=True))  # not every box has it
    return out


def _tidy(text: str) -> str:
    """What was done in a job, one point a line. A PDF breaks its lines where the page ends: "React, and" / "TypeScript." stood like that on Naukri
    (user, 2027-01-02). A line goes on when the next one starts small or this one can't end here."""
    out: list[str] = []
    for line in (re.sub(r"\s+", " ", x).strip(" •●▪◦*") for x in unicodedata.normalize("NFKC", text or "").split("\n")):
        if not line:
            continue
        if out and (line[0].islower() or re.search(r"(,|&|/|-|\b(and|or|to|with|of|for|in|on|the|a|an|by|using|from|across|including))$", out[-1], re.I)):
            out[-1] += ("" if out[-1].endswith("/") else " ") + line
        else:
            out.append(line)
    return "\n".join(f"• {x}" for x in out) if len(out) > 1 else "".join(out)


def _now_fields(profile: dict, salary: bool) -> list[dict]:
    """What Naukri also demands for the job of today (its form, recorded 2027-01-02). The salary only when they said yes to it: recruiters see it."""
    out, years, notice, ctc = [], profile.get("experience_years"), profile.get("notice_period_days"), profile.get("current_ctc_lpa")
    if isinstance(years, (int, float)) and years >= 0:
        y, m = divmod(round(years * 12), 12)
        out += [_field("exp_years", "choice", f"{y} Year{'s' if y > 1 else ''}"), _field("exp_months", "choice", f"{m} Month{'s' if m > 1 else ''}", opt=True)]
    if salary and isinstance(ctc, (int, float)) and ctc > 0:
        out.append(_field("ctc", "text", f"{ctc * 100_000:.0f}"))
        if profile.get("current_fixed_lpa") == ctc:
            out.append(_field("breakdown", "choice", "Fixed"))
    if isinstance(notice, (int, float)):
        out.append(_field("notice", "choice", next(w for d, w in profile_audit.NOTICE if notice <= d)))
    return out


def _jobs(site: str, text: str | None, work: list[dict], every: list[str], now: list[dict] | None = None) -> list[dict]:
    """One part for each job of the resume: missing there = added, there without a word about the work = its text is put in."""
    names = [e["company"] for e in work]
    work = [{**e, "description": _tidy(e["description"])} for e in work]
    out = []
    for i, e in enumerate(x for x in work if x["title"] and x["company"]):
        if i == JOBS:
            break
        there = None if text is None else _names(text, e["company"])
        skills = [s for s in every if re.search(rf"(?<![a-z0-9]){re.escape(s.lower())}(?![a-z0-9+#])", f'{e["title"]} {e["description"]}'.lower())][:JOB_SKILLS]
        told = there and (_described(text or "", e["company"], [n for n in names if _core(n) != _core(e["company"])])
                          or bool(e["description"]) and _plain(e["description"])[:40] in _plain(text or ""))
        base = {"id": f"{'li' if site == 'linkedin' else 'na'}job{i}", "title": f'Job at {e["company"]}'[:80]}
        if there is None:  # not seen: adding it could make a second one
            out.append({**base, "unread": True, "sub": "We couldn’t read it, so nothing is added"})
        elif there and (new := _job_change(site, text, e)):
            new["fields"] += [] if told or "text" in new["what"] or not e["description"] else [_field("description", "text", e["description"])]
            out.append({**base, "sub": new["sub"], "old": new["old"], "text": new["text"] or ("" if told else e["description"]), "how": "edit", "find": [_core(e["company"]), e["title"]], "fields": new["fields"]})
        elif told or (there and not e["description"]):
            out.append({**base, "ok": True, "sub": "On your profile"})
        elif there:
            fields = [_field("description", "text", e["description"], must=True)] + ([_field("skills", "chips", skills, opt=True)] if skills else [])
            out.append({**base, "sub": "Add what you did there" + (f", with {len(skills)} skills" if len(skills) > 1 else ""), "old": "No text yet", "text": e["description"],
                        "how": "edit", "find": [_core(e["company"]), e["title"]], "fields": fields})
        else:
            out.append({**base, "sub": f'Add it: {e["title"]}', "old": "Not on your profile", "text": e["description"], "how": "add", "fields": _job_fields(e, site, skills) + (now if now and e["current"] else [])})
    return out


def _schools(site: str, text: str | None, schools: list[dict]) -> list[dict]:
    out = []
    for i, e in enumerate(schools[:SCHOOLS]):
        base = {"id": f"{'li' if site == 'linkedin' else 'na'}edu{i}", "title": "Education" if i == 0 else "Education 2"}
        if text is None and e["school"]:
            out.append({**base, "unread": True, "sub": "We couldn’t read it, so nothing is added"})
            continue
        if not e["school"] or (text is not None and (_names(text, e["school"]) or (e["degree"] and _names(text, e["degree"])))):
            if e["school"]:
                out.append({**base, "ok": True, "sub": "On your profile"})
            continue
        fields = [_field("school", "pick", e["school"], must=True)]
        if e["degree"]:
            fields.append(_field("degree", "pick", e["degree"]))
        if e["field"]:
            fields.append(_field("field", "pick", e["field"]))
        if e["start_year"]:
            fields.append(_field("start_year", "choice", str(e["start_year"])))
        if e["end_year"]:
            fields.append(_field("end_year", "choice", str(e["end_year"])))
        out.append({**base, "sub": "Add " + ", ".join(x for x in (e["degree"], e["school"]) if x), "old": "Not on your profile", "how": "add", "fields": fields})
    return out


def _city(location: str | None, city: str) -> bool | None:
    """Right when the city is named, also under its other name."""
    if location is None:
        return None
    other = {"bengaluru": "bangalore", "gurugram": "gurgaon", "mumbai": "bombay", "prayagraj": "allahabad", "thiruvananthapuram": "trivandrum", "kochi": "cochin", "puducherry": "pondicherry"}
    names = {city.lower(), other.get(city.lower(), ""), next((k for k, v in other.items() if v == city.lower()), "")} - {""}
    return any(f" {_plain(n)} " in f" {_plain(location)} " for n in names)


# ------------------------------------------------------------------ one site's parts
def parts(site: str, seen: dict, plan: dict, work: dict, profile: dict, ans: dict, cfg: dict) -> dict:
    """{parts: [{id, title, sub, ok, old, text, how, find, fields}], newer}. `plan` = profile_audit.plan for this site (None for
    Indeed), `work` = apply.work_history, `profile` = the Apply profile. ok True = already right, left alone."""
    search = cfg.get("search") or {}
    roles = [r for r in search.get("keywords") or [] if r.strip()][:5]
    cities = [c for c in search.get("locations") or [] if not alerts._REMOTE.search(c)][:5]
    remote = bool(search.get("remote_ok")) or any(alerts._REMOTE.search(c) for c in search.get("locations") or [])
    jobs = work.get("experience") or []
    company = next((e["company"] for e in jobs if e["current"]), "") or profile.get("current_company") or ""
    want = ans.get("open_to_work") or "no"
    every = list(dict.fromkeys([*(plan or {}).get("skills", {}).get("want", []), *(work.get("skills") or [])]))
    pay = profile.get("expected_ctc_lpa") if ans.get("salary") else None
    out: list[dict] = []
    if site == "linkedin":
        out.append({"id": "libroadcast", "title": "Posts about your changes", "sub": "Off, so your network isn’t told", "how": "switch"})
        if want != "no":
            now = seen.get("open_to_work")
            shown = {"recruiters": "Recruiters only", "everyone": "Everyone"}
            out.append({"id": "liopen", "title": "Open to work", "sub": shown[want], "ok": now == want, "old": shown.get(now or "", "Off"), "how": "edit" if now else "open", "fields": [
                _field("titles", "chips", roles), *([_field("remote", "check", True)] if remote else []), _field("places", "chips", cities),
                _field("who", "radio", want, must=True)]})
        head, city = plan["headline"], (profile.get("city") or "").strip()
        in_city = _city(seen.get("location"), city) if city else True
        out.append({"id": "headline", "title": "Headline" if in_city else "Headline and city" if not head["ok"] else "City", "ok": bool(head["ok"] and in_city),
                    "old": " · ".join(x for x in ((seen.get("headline") or "") if not head["ok"] else "", (seen.get("location") or "") if not in_city else "") if x) or "Empty",
                    "text": "" if head["ok"] else head["text"], "sub": " · ".join(x for x in ("" if head["ok"] else head["text"], "" if in_city else city) if x),
                    "fields": [*([] if head["ok"] else [_field("headline", "text", head["text"], must=True)]), *([] if in_city else [_field("city", "pick", city)])]})
        out += _jobs(site, seen.get("experience"), jobs, every)
        out += _schools(site, seen.get("education"), work.get("education") or [])
        add = plan["skills"]["add"]
        out.append({"id": "skills", "title": "Skills", "ok": not add, "list": add, "sub": f"{len(add)} more: {_list(add)}" if add else "", "old": f'{len(seen.get("skills") or [])} of yours are there' if seen.get("skills") else "We couldn’t read your list. Each one is checked before it goes in" if seen.get("skills") is None else "None of yours yet"})
        out.append({"id": "about", "title": "About", "ok": bool(plan["about"]["ok"]), "old": (seen.get("about") or "")[:300] or "We look at yours first. A good one stays", "sub": "AI writes it from your resume" if plan["about"].get("free") else "AI writes it from your resume (uses Sparks)", "free": plan["about"].get("free")})
    elif site == "naukri":
        if ans.get("hide_from") == "yes" and company:
            out.append({"id": "nahide", "title": f"Hide from {company}"[:80], "sub": "They can’t find your profile", "how": "open", "fields": [_field("block", "chips", [company], must=True)]})
        out.append({"id": "naresume", "title": "Resume", "sub": "Your resume file", "how": "file"})
        head, about = plan["headline"], plan["about"]
        out.append({"id": "nahead", "title": "Resume headline", "ok": bool(head["ok"]), "old": seen.get("headline") or "Empty", "sub": head["text"], "text": head["text"], "fields": [_field("headline", "text", head["text"], must=True)]})
        add = plan["skills"]["add"]
        out.append({"id": "nskills", "title": "Key skills", "ok": not add, "list": add, "sub": _list(add)})
        out += _jobs(site, seen.get("experience"), jobs, every, _now_fields(profile, bool(ans.get("salary"))))
        out += _schools(site, seen.get("education"), work.get("education") or [])
        career = [*([_field("role", "chips", roles[:3])] if roles else []), *([_field("places", "chips", cities)] if cities else []), *([_field("pay", "text", f"{pay * 100_000:.0f}")] if pay else [])]
        shown = seen.get("career")
        fine = shown is not None and all(_city(shown, c) for c in cities[:3]) and (not roles or _names(shown, roles[0])) and (not pay or f"{pay * 100_000:.0f}" in {re.sub(r"\D", "", x) for x in shown.split("\n")})
        if career:
            out.append({"id": "nacareer", "title": "Role and cities" + (", salary" if pay else ""), "ok": fine, "sub": ", ".join([*roles[:3], *cities[:3], *([f"₹{pay:g} LPA"] if pay else [])]), "fields": career})
        if plan["notice"]["text"]:
            out.append({"id": "notice", "title": "Notice period", "ok": bool(plan["notice"]["ok"]), "sub": plan["notice"]["text"], "text": plan["notice"]["text"]})
        out.append({"id": "nasummary", "title": "Profile summary", "ok": bool(about["ok"]), "old": (seen.get("about") or "")[:300] or "Empty", "sub": "Written from your resume", "free": about.get("free"), "write": "summary", "fields": [_field("summary", "text", "", must=True)], **_unread(seen.get("about"))})
        if want != "no":
            out.append({"id": "nastatus", "title": "Job search status", "sub": "Say that you are looking now", "how": "hand", "text": "", "say": "Near your photo on Naukri, set your job search status to the one that says you are looking now"})
    else:
        if ans.get("indeed_visible"):
            out.append({"id": "invisible", "title": "Employers can find you", "sub": "On", "how": "switch"})
        out.append({"id": "inresume", "title": "Resume", "sub": "Your resume file", "how": "file"})
        if roles:
            out.append({"id": "intitles", "title": "Job titles", "sub": _list(roles), "fields": [_field("titles", "chips", roles, must=True)]})
        if remote:
            out.append({"id": "inremote", "title": "Remote work", "sub": "Also remote jobs", "fields": [_field("remote", "check", True, must=True)]})
        if pay:
            out.append({"id": "inpay", "title": "Minimum pay", "sub": f"₹{pay:g} lakh a year", "fields": [_field("pay", "text", f"{pay * 100_000:.0f}", must=True)]})
    for p in out:
        p.update(ok=bool(p.get("ok")), site=site)
    return {"parts": out, "newer": newer_job(seen.get("experience") or "", [e["company"] for e in jobs]) if site != "indeed" else "",
            "extra": extra_jobs(seen.get("experience") or "", [e["company"] for e in jobs]) if site != "indeed" else []}
