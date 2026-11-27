"""Read one job posting from a link the user pasted ("Add a job").

Most job pages carry the job as structured data for Google Jobs (schema.org JobPosting in a
<script type="application/ld+json"> block): LinkedIn's public job pages, Greenhouse/Lever/Ashby/Workday career
pages and many company sites. We read that. One request, only when the user asks, no login, no crawling.
If a site blocks it or has no such data (Naukri often does), the user pastes the description instead.

Security: the server fetches a URL the user typed, so it must not be usable to reach internal addresses
(SSRF). Only http(s) on standard ports; every hop of a redirect is resolved and must be a public IP; size and
time are capped. Known limit: a hostile DNS server could answer differently on the second lookup (DNS
rebinding); the route is login-only and rate-limited, which keeps that hard to abuse.
"""
from __future__ import annotations

import html
import ipaddress
import json
import re
import socket
from urllib.parse import urljoin, urlparse

import requests

from .sources import clean_html

MAX_BYTES = 3_000_000
TIMEOUT = 12
MAX_REDIRECTS = 4
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"


class JobPageError(Exception):
    pass


def _check_url(url: str) -> None:
    u = urlparse(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise JobPageError("Use a full link starting with https://")
    if u.port not in (None, 80, 443):
        raise JobPageError("That link can't be opened.")
    try:
        infos = socket.getaddrinfo(u.hostname, u.port or (443 if u.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except socket.gaierror as e:
        raise JobPageError("That website couldn't be found. Check the link.") from e
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global or ip.is_multicast:
            raise JobPageError("That link can't be opened.")


def get(url: str) -> tuple[int, str, str]:
    """(status code, final URL after redirects, body text). Every hop passes the SSRF check.
    Error statuses (404, 410, 403...) are returned, not raised: callers decide what they mean."""
    url = url.strip()
    for _ in range(MAX_REDIRECTS + 1):
        _check_url(url)
        try:
            r = requests.get(url, headers={"User-Agent": UA, "Accept": "text/html,application/xhtml+xml"},
                             timeout=TIMEOUT, allow_redirects=False, stream=True)
        except requests.RequestException as e:
            raise JobPageError("Couldn't open that page.") from e
        if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("Location"):
            url = urljoin(url, r.headers["Location"])
            r.close()
            continue
        body = b""
        for chunk in r.iter_content(64_000):
            body += chunk
            if len(body) > MAX_BYTES:
                r.close()
                raise JobPageError("That page is too large.")
        return r.status_code, url, body.decode(r.encoding or "utf-8", errors="replace")
    raise JobPageError("Too many redirects.")


def fetch_html(url: str) -> str:
    try:
        status, _, body = get(url)
    except JobPageError as e:
        raise JobPageError(f"{e} Paste the job description instead.") from e
    if status >= 400:
        raise JobPageError(f"The site refused the request ({status}). Paste the job description instead.")
    return body


def _postings(node):
    """Every JobPosting object anywhere in a JSON-LD value (it can be nested in @graph or lists)."""
    if isinstance(node, list):
        for x in node:
            yield from _postings(x)
    elif isinstance(node, dict):
        t = node.get("@type")
        if t == "JobPosting" or (isinstance(t, list) and "JobPosting" in t):
            yield node
        for v in node.values():
            if isinstance(v, (list, dict)):
                yield from _postings(v)


def _text(v) -> str:
    if isinstance(v, dict):
        v = v.get("name") or v.get("value") or ""
    if isinstance(v, list):
        v = ", ".join(_text(x) for x in v if _text(x))
    return str(v or "").strip()


def _place(loc) -> str:
    if isinstance(loc, list):
        return "; ".join(p for p in (_place(x) for x in loc[:3]) if p)
    if not isinstance(loc, dict):
        return _text(loc)
    addr = loc.get("address") or {}
    if isinstance(addr, str):
        return addr
    parts = [_text(addr.get(k)) for k in ("addressLocality", "addressRegion", "addressCountry")]
    return ", ".join(dict.fromkeys(p for p in parts if p))


_ENTITY = re.compile(r"&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);", re.I)


def _clean(v) -> str:
    """Plain text. Some sites (LinkedIn) escape the HTML twice inside JSON-LD, leaving "&amp;" after one pass."""
    t = clean_html(v if isinstance(v, str) else _text(v))
    return clean_html(t) if _ENTITY.search(t) else t


def parse(html_text: str) -> dict | None:
    """{title, company, location, description, posted, remote} from JSON-LD, or None if the page has none."""
    for block in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', html_text, re.S | re.I):
        try:
            data = json.loads(block.strip())
        except ValueError:
            continue
        for p in _postings(data):
            title = _clean(p.get("title"))
            desc = _clean(p.get("description") or "")
            if not title or not desc:
                continue
            remote = str(p.get("jobLocationType", "")).upper() == "TELECOMMUTE"
            return {
                "title": title[:200],
                "company": _clean(p.get("hiringOrganization"))[:120],
                "location": ("Remote" if remote and not p.get("jobLocation") else _place(p.get("jobLocation")))[:120],
                "description": desc[:20000],
                "posted": _text(p.get("datePosted"))[:40],
                "remote": remote,
            }
    return None


def read(url: str) -> dict:
    found = parse(fetch_html(url))
    if not found:
        raise JobPageError("Couldn't read the job details from that page. Paste the job description instead.")
    return found
