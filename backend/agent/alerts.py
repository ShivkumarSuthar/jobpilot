"""Job-alert emails -> jobs. Naukri, LinkedIn, Indeed... email you their alerts; ApplyAlter reads those emails.

No portal is scraped and no password is shared: the user pastes an alert, uploads it (.eml), or forwards
alerts automatically to a private address (see inbound()). We pick out links that point at a job posting,
unwrap click-tracking redirects, and take the title from the link text and the company/place from the text
right after it. The description is read by the extension when the user opens the job, never by our server.
Mail that comes by itself is only taken from the portals (sender()) and only jobs that fit are kept (left_out_for()).
"""
from __future__ import annotations

import email
import email.policy
import hashlib
import html as htmllib
import json
import logging
import os
import re
from datetime import datetime, timedelta
from email.utils import parseaddr
from urllib.parse import parse_qs, unquote, urlparse

from . import db, notify, prefilter
from .dedupe import Seen
from .personalize import ROLE_TITLES
from .sources import Job

MAX_JOBS_PER_EMAIL = 40
SOURCE = "alert"
log = logging.getLogger(__name__)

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


def site_of(url: str) -> str:
    """"LinkedIn", "Naukri"... for a job that came with an alert."""
    hit = _match(url or "")
    return hit[0] if hit else ""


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


def words_of(raw: bytes) -> str:
    """Everything the email says, decoded: a long link is cut over several lines in the raw text."""
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    out = []
    for kind in ("plain", "html"):
        part = msg.get_body(preferencelist=(kind,))
        if part is not None:
            out.append(part.get_content())
    return "\n".join(out)


def _note(site: str) -> str:
    return (f"From your {site} job alert. {site} doesn't let other apps read the full description: "
            f"open the link with the ApplyAlter Chrome extension to read it and get a better match score.")


def ingest(conn, uid: int, items: list[dict], cfg: dict | None = None) -> dict:
    """Save the jobs (status new: scored on the next search, or with "Score this job"). Skips ones already saved.
    With `cfg` (mail that came by itself) the ones for another role, city or level are left out; what the user pasted
    is kept whole. Our server never opens the portals' pages (user, 2026-12-31): the extension reads a job's text
    when the user opens it."""
    seen = Seen()
    for r in db.job_fingerprints(conn, uid):
        seen.add(r["title"], r["company"], r["location"], r["source"] or "")
    known_urls = {r[0] for r in conn.execute("SELECT url FROM jobs WHERE user_id = ? AND url != ''", (uid,))}
    skills = ((cfg or {}).get("search") or {}).get("skills") or []
    added = dup = left_out = 0
    for it in items:
        if cfg is not None and left_out_for(it, cfg):
            left_out += 1
            continue
        if it["url"] in known_urls or (it["company"] and seen.has(it["title"], it["company"], it["location"])):
            dup += 1
            continue
        sid = hashlib.sha1(it["url"].encode()).hexdigest()[:16]
        job = Job(source=SOURCE, source_id=sid, title=it["title"], company=it["company"] or it["site"],
                  location=it["location"], url=it["url"], description=_note(it["site"]),
                  extra={"site": it["site"]})
        # Only the title is known, so only what it names counts as a shared skill.
        if db.insert_job(conn, uid, job, prefilter.skill_matches(Job(**{**job.__dict__, "description": ""}), skills)):
            added += 1
            known_urls.add(it["url"])
            seen.add(job.title, job.company, job.location, SOURCE)
        else:
            dup += 1
    return {"found": len(items), "added": added, "duplicates": dup, "left_out": left_out}


# ------------------------------------------------------------------ is it for this user
_GENERIC = re.compile(r"(?<![a-z])(software|it|application|applications|web|engineer(ing)?|developer|sde|programmer|i{1,3}|[1-3]|"
                      r"senior|sr\.?|junior|jr\.?|lead|associate|staff|trainee|intern|fresher|and|the|of|for|in|[-/|,&().+]|\d+)(?![a-z])")
_REMOTE = re.compile(r"remote|work from home|\bwfh\b|anywhere", re.I)
_NAUKRI_YEARS = re.compile(r"-(\d{1,2})-to-(\d{1,2})-years?\b", re.I)


def _families(text: str) -> set[str]:
    """"Frontend Developer" and "UI Developer" are the same work under two names (personalize.ROLE_TITLES)."""
    return {name for name, words in ROLE_TITLES.items() if prefilter._has_any(text, words)}


def left_out_for(it: dict, cfg: dict) -> str:
    """Why an alert's job isn't for this user: "role", "place", "level", or "" when it is. What the mail doesn't say is
    never held against the job (no place, a title that could be anything like "Software Engineer")."""
    s = cfg.get("search") or {}
    title, loc = it["title"], (it["location"] or "").strip()
    low = title.lower()
    roles = s.get("keywords") or []
    if roles:
        from .dashboard import role_of
        own = [w for w in s.get("title_must_include") or [] if _GENERIC.sub("", w.lower()).strip()]
        if prefilter._title_names(low, s.get("title_exclude") or []) or prefilter.other_stack(title, prefilter.user_stacks(s)):
            return "role"
        alike = (_families(low) & _families(" | ".join(roles).lower())) or (prefilter.stacks_in(title) & prefilter.stacks_in(" | ".join(roles)))
        if not alike and not role_of(title, roles) and not prefilter._title_has(low, own) and _GENERIC.sub("", low).strip():
            return "role"
    job = Job(source=SOURCE, source_id="", title=title, company=it["company"], location=loc, url=it["url"],
              description="", remote=bool(_REMOTE.search(loc)))
    if loc and loc.lower() != "india" and not prefilter.location_ok(job, s):
        return "place"
    years = (cfg.get("profile") or {}).get("experience_years") if s.get("seniority_filter", True) else None
    if years is not None:
        asks = _NAUKRI_YEARS.search(it["url"])
        if not prefilter.seniority_ok(job, years) or (asks and int(asks.group(1)) > years + prefilter.YEARS_TOLERANCE):
            return "level"
    return ""


# ------------------------------------------------------------------ who sent it
# The portals whose alerts we read, by the address they send from.
PORTALS = {"linkedin.com": "linkedin", "naukri.com": "naukri", "indeed.com": "indeed", "foundit.in": "foundit",
           "instahyre.com": "instahyre", "glassdoor.com": "glassdoor", "shine.com": "shine", "cutshort.io": "cutshort",
           "wellfound.com": "wellfound", "iimjobs.com": "iimjobs", "hirist.com": "hirist", "hirist.tech": "hirist",
           "apna.co": "apna", "timesjobs.com": "timesjobs"}
# What the Gmail filter forwards: only the addresses that send job alerts, never a whole portal (Naukri and LinkedIn
# also mail login codes and recruiters' messages).
FILTER_FROM = ["jobalerts-noreply@linkedin.com", "naukrialerts@naukri.com", "alert@indeed.com", "jobalert.indeed.com"]


class CantCheckNow(Exception):
    """DNS didn't answer, so nobody knows who sent it: the mail service should bring it again in a moment."""


def _under(domain: str, known: str) -> bool:
    return domain == known or domain.endswith("." + known)


def _signed_by(raw: bytes) -> list[str]:
    """Domains with a valid DKIM signature on this email. A forward by Gmail keeps the portal's own signature."""
    import dkim
    import dns.exception
    import dns.resolver

    def txt(name, timeout=5):
        name = name.decode() if isinstance(name, bytes) else name
        try:
            answer = dns.resolver.resolve(name, "TXT", lifetime=timeout)
        except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
            return None
        except dns.exception.DNSException as e:
            raise CantCheckNow(str(e)) from e
        return b"".join(answer[0].strings)

    good = []
    for i in range(min(4, len(re.findall(rb"(?im)^dkim-signature:", raw.split(b"\r\n\r\n" if b"\r\n\r\n" in raw else b"\n\n", 1)[0])))):
        try:
            d = dkim.DKIM(raw, timeout=5)
            if d.verify(i, dnsfunc=txt):
                good.append(d.domain.decode().lower())
        except dkim.DKIMException:
            continue
    return good


def sender(raw: bytes, given: str = "") -> str:
    """Who really sent it: a portal's name, "google" (Gmail's question about forwarding), or "" for anybody else.
    Raw mail must carry the sender's own signature: the "From" line alone can be written by anyone. A mail service that
    posts only the parts (`given` = its From) has checked nothing for us, so there the From line has to do."""
    if raw:
        given = str(email.message_from_bytes(raw, policy=email.policy.default).get("from") or "")
    domain = parseaddr(given)[1].rpartition("@")[2].lower()
    known = next((k for k in [*PORTALS, "google.com"] if _under(domain, k)), None)
    if not known or (raw and not any(_under(d, known) for d in _signed_by(raw))):
        return ""
    return PORTALS.get(known, "google")


# ------------------------------------------------------------------ the guided setup
# Done portal by portal in the extension (frontend/extension/alerts.js): the alerts come from the details the user typed
# (roles, cities, years), never from the resume. We never add a role of our own.
SETUP_SITES = ("linkedin", "naukri", "indeed")
SETUP_STATES = ("on", "skip", "later", "off")
MAX_ALERTS = {"linkedin": 5, "naukri": 5, "indeed": 3}   # Naukri keeps 5 at most
QUIET_DAYS = 7
WRONG_OF, WRONG_SHARE = 10, 0.7                          # most of the last 10 or more jobs were left out


def plan(cfg: dict) -> dict:
    """{roles, places, years, alerts: {site: [{role, place, remote}]}}: every role in the first place, then the next place."""
    s = cfg.get("search") or {}
    roles = (s.get("keywords") or [])[:5]
    places = [c for c in s.get("locations") or [] if not _REMOTE.search(c)][:5]
    wants = [{"place": p, "remote": False} for p in places]
    if s.get("remote_ok") or any(_REMOTE.search(c) for c in s.get("locations") or []):
        wants.append({"place": "India", "remote": True})
    wants = wants or [{"place": "India", "remote": False}]
    every = [{"role": r, **w} for w in wants for r in roles]
    return {"roles": roles, "places": places, "years": (cfg.get("profile") or {}).get("experience_years"),
            "remote": any(w["remote"] for w in wants),
            "alerts": {"linkedin": every[:MAX_ALERTS["linkedin"]], "indeed": every[:MAX_ALERTS["indeed"]],
                       # Naukri takes all the cities in one alert
                       "naukri": [{"role": r, "place": ", ".join(places) or ("Remote" if wants[0]["remote"] else "India"),
                                   "remote": wants[0]["remote"]} for r in roles][:MAX_ALERTS["naukri"]]}}


def setup_kept(conn, uid: int) -> dict:
    row = conn.execute("SELECT alert_setup FROM users WHERE id = ?", (uid,)).fetchone()
    try:
        kept = json.loads((row and row["alert_setup"]) or "{}")
    except ValueError:
        kept = {}
    return kept if isinstance(kept, dict) else {}


def setup_note(conn, uid: int, part: str, state: str) -> None:
    """What the user did: an alert switched on, a portal skipped, Gmail connected or stopped."""
    kept = setup_kept(conn, uid)
    kept[part] = {"state": state, "at": datetime.now().isoformat(timespec="seconds")}
    conn.execute("UPDATE users SET alert_setup = ? WHERE id = ?", (json.dumps(kept), uid))
    conn.commit()


def inbound_domain(conn) -> str:
    """Where alert emails come in: Admin panel (Email & site), else INBOUND_EMAIL_DOMAIN in backend/.env. Empty = not taken in."""
    from . import platform_settings  # here: it reads the database
    return (platform_settings.settings(conn).get("inbound_email_domain") or os.getenv("INBOUND_EMAIL_DOMAIN") or "").strip().lower()


def setup_status(conn, uid: int, now: datetime | None = None) -> dict:
    """{sites: {linkedin: {state, at, last, week, quiet, wrong}}, gmail: {state, confirm, last}}. Gmail is "working" only
    once an alert really came through: a filter somebody made isn't proof."""
    now = now or datetime.now()
    kept = setup_kept(conn, uid)
    rows = conn.execute("SELECT site, received_at, found, added, left_out, confirmation FROM alert_inbox WHERE user_id = ? "
                        "ORDER BY id DESC", (uid,)).fetchall()
    week = (now - timedelta(days=QUIET_DAYS)).isoformat(timespec="seconds")
    came = [r for r in rows if r["site"] and not r["confirmation"]]
    gmail = kept.get("gmail") or {}
    connected = gmail.get("state") == "on" or (bool(came) and gmail.get("state") != "off")
    sites = {}
    for site in SETUP_SITES:
        have = kept.get(site) or {}
        own = [r for r in came if r["site"] == site]
        last = own[0]["received_at"] if own else None
        # counted from the newest setup on: an alert that was just put right isn't blamed for the old mails
        judged = [r for r in own if r["received_at"] >= (have.get("at") or "")]
        found, out = 0, 0
        for r in judged:
            if found >= WRONG_OF:
                break
            found, out = found + r["found"], out + r["left_out"]
        since = max(filter(None, [have.get("at"), gmail.get("at"), last]), default=None)
        sites[site] = {"state": have.get("state") or ("on" if own else ""), "at": have.get("at"), "last": last,
                       "week": sum(r["added"] for r in own if r["received_at"] >= week),
                       "quiet": bool(connected and (have.get("state") == "on" or own) and since and since < week),
                       "wrong": {"out": out, "of": found} if found >= WRONG_OF and out >= WRONG_SHARE * found else None}
    asked = next((r for r in rows if r["confirmation"]), None)
    return {"sites": sites,
            "gmail": {"state": "off" if gmail.get("state") == "off" else "working" if came else gmail.get("state") or "",
                      "at": gmail.get("at"), "last": came[0]["received_at"] if came else None,
                      "confirm": asked["confirmation"] if asked else None,
                      "asked_at": asked["received_at"] if asked else None}}


def note_unreadable(conn, site: str, found: int) -> None:
    """A portal changed its emails: nobody gets jobs from them any more and nobody would notice. The admin is told; it goes
    at the next one that can be read."""
    key = f"alerts_{site}"
    try:
        if found:
            conn.execute("DELETE FROM notifications WHERE kind = 'admin_alerts' AND key = ?", (key,))
            conn.commit()
            return
        bad = conn.execute("SELECT COUNT(*) AS n, COALESCE(SUM(found), 0) AS got FROM (SELECT found FROM alert_inbox WHERE site = ? "
                           "AND confirmation IS NULL ORDER BY id DESC LIMIT 3) x", (site,)).fetchone()
        if bad["n"] >= 3 and not bad["got"]:
            notify.push_admins(conn, "admin_alerts", key, f"No jobs found in the last emails from {site.title()}",
                               "They may have changed how these emails look (agent/alerts.py).", "/admin/ops")
    except Exception:  # noqa: BLE001 - a notice never breaks the mail
        log.exception("Could not note unreadable alerts")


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
