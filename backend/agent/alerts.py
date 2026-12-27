"""Job-alert emails -> jobs. Naukri, LinkedIn, Indeed... email you their alerts; ApplyAlter reads those emails.

No portal is scraped and no password is shared: the user pastes an alert, uploads it (.eml), or forwards
alerts automatically to a private address (see inbound()). We pick out links that point at a job posting,
unwrap click-tracking redirects, and take the title from the link text and the company/place from the text
right after it. LinkedIn job pages are public, so those get the full description (one request each, capped);
for the others the user opens the link (their description isn't readable without their login).
"""
from __future__ import annotations

import email
import email.policy
import hashlib
import html as htmllib
import re
from urllib.parse import parse_qs, unquote, urlparse

from . import db, jobpage
from .dedupe import Seen
from .sources import Job

MAX_JOBS_PER_EMAIL = 40
MAX_ENRICH = 12           # LinkedIn pages fetched per import (one request each)
SOURCE = "alert"

# Job-posting links per site, and how to make the canonical URL (drops tracking parameters).
SITES: list[tuple[str, re.Pattern, callable]] = [
    ("LinkedIn", re.compile(r"linkedin\.com/(?:comm/)?jobs/view/(?:[\w-]*?-)?(\d{6,})", re.I),
     lambda m, u: f"https://www.linkedin.com/jobs/view/{m.group(1)}"),
    ("Naukri", re.compile(r"naukri\.com/job-listings-[\w-]+", re.I), lambda m, u: "https://www." + m.group(0)),
    ("Indeed", re.compile(r"indeed\.com/(?:viewjob|rc/clk|pagead/clk|m/viewjob)\?[^\s\"'<>]*?\bjk=([0-9a-f]{8,})", re.I),
     lambda m, u: f"https://in.indeed.com/viewjob?jk={m.group(1)}"),
    ("Foundit", re.compile(r"foundit\.in/job/[\w-]+", re.I), lambda m, u: "https://www." + m.group(0)),
    ("Instahyre", re.compile(r"instahyre\.com/job-[\w-]+", re.I), lambda m, u: "https://www." + m.group(0)),
    ("Glassdoor", re.compile(r"glassdoor\.[\w.]+/job-listing/[\w.-]+", re.I), lambda m, u: "https://www." + m.group(0)),
    ("Shine", re.compile(r"shine\.com/jobs/[\w/-]+", re.I), lambda m, u: "https://www." + m.group(0)),
    ("Cutshort", re.compile(r"cutshort\.io/job/[\w-]+", re.I), lambda m, u: "https://" + m.group(0)),
    ("Wellfound", re.compile(r"wellfound\.com/jobs/\d+[\w-]*", re.I), lambda m, u: "https://" + m.group(0)),
    ("iimjobs", re.compile(r"iimjobs\.com/j/[\w-]+", re.I), lambda m, u: "https://www." + m.group(0)),
    ("Hirist", re.compile(r"hirist\.(?:tech|com)/j/[\w-]+", re.I), lambda m, u: "https://www." + m.group(0)),
    ("Apna", re.compile(r"apna\.co/job/[\w/-]+", re.I), lambda m, u: "https://" + m.group(0)),
    ("TimesJobs", re.compile(r"timesjobs\.com/job-detail/[\w/-]+", re.I), lambda m, u: "https://www." + m.group(0)),
]

_ANCHOR = re.compile(r"<a\b[^>]*?href\s*=\s*([\"'])(.*?)\1[^>]*>(.*?)</a>", re.I | re.S)
_TAG = re.compile(r"<[^>]+>")
_NOISE = re.compile(r"^(view job|apply( now)?|see (all|more)|easy apply|view all|unsubscribe|manage|\d+ (new )?jobs?|"
                    r"actively recruiting|promoted|new|be an early applicant|.*applicants?|\d+\s*(d|days?|h|hours?|w|weeks?) ago)$", re.I)


def _text(fragment: str) -> str:
    t = htmllib.unescape(_TAG.sub(" ", fragment or ""))
    return re.sub(r"\s+", " ", t).strip()


def _unwrap(url: str) -> str:
    """Click-tracking links hide the real address in a parameter (url=, u=, redirect=, ...)."""
    url = htmllib.unescape(url.strip())
    for _ in range(3):
        try:
            q = parse_qs(urlparse(url).query)
        except ValueError:
            break
        inner = next((v[0] for k, v in q.items() if k.lower() in ("url", "u", "redirect", "redirect_url", "target", "dest", "q")
                      and v and re.match(r"https?%3a|https?://", v[0], re.I)), None)
        if not inner:
            break
        url = unquote(inner)
    return url


def _match(url: str):
    for site, rx, canon in SITES:
        m = rx.search(url)
        if m:
            return site, canon(m, url)
    return None


def _after(html_text: str, end: int) -> list[str]:
    """Short lines of text right after a link: usually company, then location."""
    chunk = html_text[end:end + 1500]
    chunk = re.sub(r"(?i)<\s*(br|/p|/div|/td|/tr|/li|/h\d|/span)[^>]*>", "\n", chunk)
    lines = [_text(x) for x in _TAG.sub(" ", chunk).split("\n")]
    out = []
    for ln in lines:
        ln = ln.strip(" ·|-–")
        if not ln or _NOISE.match(ln) or len(ln) > 120:
            continue
        out.append(ln)
        if len(out) >= 3:
            break
    return out


def parse_html(html_text: str) -> list[dict]:
    found: dict[str, dict] = {}
    for m in _ANCHOR.finditer(html_text or ""):
        hit = _match(_unwrap(m.group(2)))
        if not hit:
            continue
        site, url = hit
        title = _text(m.group(3))
        item = found.get(url)
        if item is None:
            item = found[url] = {"site": site, "url": url, "title": "", "company": "", "location": ""}
        # The same job is usually linked several times (logo, title, "View job"): keep the real title.
        if title and not _NOISE.match(title) and len(title) >= 3 and len(title) > len(item["title"]) and len(title) <= 150:
            item["title"] = title
            rest = [x for x in _after(html_text, m.end()) if x.lower() != title.lower()]
            if rest:
                parts = [p.strip() for p in re.split(r"\s+[·|•]\s+|\s+-\s+", rest[0]) if p.strip()]
                item["company"] = parts[0][:120]
                item["location"] = (parts[1] if len(parts) > 1 else (rest[1] if len(rest) > 1 else ""))[:120]
        if len(found) >= MAX_JOBS_PER_EMAIL:
            break
    return [i for i in found.values() if i["title"]]


def parse_text(text: str) -> list[dict]:
    """Plain text (no HTML): only bare job links can be found; titles come from the line above them."""
    out, seen = [], set()
    lines = (text or "").splitlines()
    for i, ln in enumerate(lines):
        for raw in re.findall(r"https?://[^\s<>\"')\]]+", ln):
            hit = _match(_unwrap(raw))
            if not hit or hit[1] in seen:
                continue
            seen.add(hit[1])
            title = next((lines[j].strip() for j in range(i - 1, max(-1, i - 4), -1)
                          if lines[j].strip() and not re.search(r"https?://", lines[j])), "")
            out.append({"site": hit[0], "url": hit[1], "title": title[:150] or f"{hit[0]} job", "company": "", "location": ""})
    return out[:MAX_JOBS_PER_EMAIL]


def parse_email(raw: bytes | str) -> tuple[str, list[dict]]:
    """(subject, jobs) from a raw email (.eml / forwarded MIME)."""
    msg = email.message_from_bytes(raw if isinstance(raw, bytes) else raw.encode(), policy=email.policy.default)
    subject = str(msg.get("subject") or "")[:200]
    html_part = msg.get_body(preferencelist=("html",))
    if html_part is not None:
        return subject, parse_html(html_part.get_content())
    text_part = msg.get_body(preferencelist=("plain",))
    return subject, parse_text(text_part.get_content() if text_part is not None else "")


def ingest(conn, uid: int, items: list[dict], enrich: bool = True) -> dict:
    """Save the jobs (status new: scored on the next search, or with "Score this job"). Skips ones already saved."""
    seen = Seen()
    for r in db.job_fingerprints(conn, uid):
        seen.add(r["title"], r["company"], r["location"], r["source"] or "")
    known_urls = {r[0] for r in conn.execute("SELECT url FROM jobs WHERE user_id = ? AND url != ''", (uid,))}
    added = dup = enriched = 0
    fetched = 0
    for it in items:
        if it["url"] in known_urls or (it["company"] and seen.has(it["title"], it["company"], it["location"])):
            dup += 1
            continue
        desc, posted = "", ""
        if enrich and it["site"] == "LinkedIn" and fetched < MAX_ENRICH:
            fetched += 1
            try:
                d = jobpage.read(it["url"])
                it = {**it, "title": d["title"] or it["title"], "company": d["company"] or it["company"],
                      "location": d["location"] or it["location"]}
                desc, posted = d["description"], d["posted"]
                enriched += 1
            except jobpage.JobPageError:
                pass
        if not desc:
            desc = (f"From your {it['site']} job alert. {it['site']} doesn't let other apps read the full description: "
                    f"open the link with the ApplyAlter Chrome extension to read it and get a better match score.")
        sid = hashlib.sha1(it["url"].encode()).hexdigest()[:16]
        job = Job(source=SOURCE, source_id=sid, title=it["title"], company=it["company"] or it["site"],
                  location=it["location"], url=it["url"], description=desc, posted=posted,
                  extra={"site": it["site"]})
        if db.insert_job(conn, uid, job, []):
            added += 1
            known_urls.add(it["url"])
            seen.add(job.title, job.company, job.location, SOURCE)
        else:
            dup += 1
    return {"found": len(items), "added": added, "duplicates": dup, "with_details": enriched}


def user_token(conn, uid: int) -> str:
    """The private part of the user's forwarding address (alerts+<token>@domain). Created on first use."""
    row = conn.execute("SELECT alert_token FROM users WHERE id = ?", (uid,)).fetchone()
    if row and row["alert_token"]:
        return row["alert_token"]
    import secrets
    token = secrets.token_hex(6)
    conn.execute("UPDATE users SET alert_token = ? WHERE id = ?", (token, uid))
    conn.commit()
    return token


def gmail_confirmation(subject: str, raw_html_or_text: str) -> str | None:
    """Gmail sends a confirmation to a new forwarding address; show its code/link so the user can finish setup."""
    if "forwarding confirmation" not in subject.lower() and "gmail forwarding" not in subject.lower():
        return None
    link = re.search(r"https://mail(?:-settings)?\.google\.com/mail/[^\s\"'<>]+", raw_html_or_text or "")
    code = re.search(r"Confirmation code:\s*(\d{6,12})", _text(raw_html_or_text or ""))
    return (link.group(0) if link else "") or (code.group(1) if code else None)
