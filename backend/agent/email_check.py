"""Is this an address mail can reach? Asked at sign-up and when someone corrects their email, before a code is sent.

Two checks, both about the part after the @:
  - `suggestion`: a likely slip of a big mail service (gmial.com -> gmail.com). Only ever a question: the person can
    say the address is right, because a rare domain can look like a slip.
  - `cannot_receive`: DNS says the domain doesn't exist, or takes no mail. Only a definite "no" counts. A slow or broken
    DNS answer lets the address through: losing a real person is worse than one code that never arrives.
"""
from __future__ import annotations

import logging
import threading
import time

log = logging.getLogger(__name__)

DNS_SECONDS = 2.5  # for all questions about one domain together; then the address is let through
KEEP_SECONDS = 600
KEEP_MAX = 2000

BIG = ("gmail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com", "icloud.com", "rediffmail.com")
# Real mail domains one letter away from a big one.
REAL = {"ymail.com", "mail.com", "email.com", "hotmail.co", "cloud.com", "yahoo.co.id"}
# Further than one slip away, but always meant this way.
KNOWN_SLIPS = {"gmail.in": "gmail.com", "gmail.co.in": "gmail.com", "gmai.co": "gmail.com",
               "gmial.co": "gmail.com", "gmail.con": "gmail.com"}

_cache: dict[str, tuple[float, bool]] = {}
_lock = threading.Lock()


def _domain(email: str) -> str:
    return email.rsplit("@", 1)[-1].strip().lower().rstrip(".")


def _one_slip(a: str, b: str) -> bool:
    """One letter wrong, missing, extra, or two neighbours swapped."""
    if a == b or abs(len(a) - len(b)) > 1:
        return False
    if len(a) == len(b):
        diff = [i for i in range(len(a)) if a[i] != b[i]]
        return len(diff) == 1 or (len(diff) == 2 and diff[1] == diff[0] + 1
                                  and a[diff[0]] == b[diff[1]] and a[diff[1]] == b[diff[0]])
    short, long = sorted((a, b), key=len)
    return any(long[:i] + long[i + 1:] == short for i in range(len(long)))


def suggestion(email: str) -> str | None:
    """The address they probably meant, or None."""
    domain = _domain(email)
    if domain in BIG or domain in REAL:
        return None
    meant = KNOWN_SLIPS.get(domain) or next((b for b in BIG if _one_slip(domain, b)), None)
    return f"{email.rsplit('@', 1)[0]}@{meant}" if meant else None


def _lookup(domain: str) -> bool:
    """True = DNS clearly says no mail can reach this domain. Tests replace this (no network there)."""
    import dns.exception
    import dns.resolver

    end = time.monotonic() + DNS_SECONDS
    left = lambda: max(0.2, end - time.monotonic())  # noqa: E731
    resolver = dns.resolver.Resolver()
    try:
        answer = resolver.resolve(domain, "MX", lifetime=left())
        # A single "." is the domain's own way of saying "no mail here" (RFC 7505).
        return all(str(r.exchange) == "." for r in answer)
    except dns.resolver.NXDOMAIN:
        return True
    except dns.resolver.NoAnswer:
        pass  # no MX record: mail then goes to the domain's own address, if it has one
    for kind in ("A", "AAAA"):
        try:
            resolver.resolve(domain, kind, lifetime=left())
            return False
        except dns.resolver.NoAnswer:
            continue
    return True


def cannot_receive(email: str) -> bool:
    domain = _domain(email)
    now = time.monotonic()
    with _lock:
        kept = _cache.get(domain)
    if kept and now - kept[0] < KEEP_SECONDS:
        return kept[1]
    try:
        dead = _lookup(domain.encode("idna").decode() if not domain.isascii() else domain)
    except Exception as e:  # noqa: BLE001 - timeout, no nameserver, odd name: let the person in
        log.info("email.domain_check_skipped err=%s", type(e).__name__)
        return False
    with _lock:
        if len(_cache) >= KEEP_MAX:
            _cache.clear()
        _cache[domain] = (now, dead)
    return dead


def problem(email: str, *, sure: bool | None, will_send: bool) -> str | None:
    """What to tell the person, or None. `sure`: False = this form can ask "did you mean", True = they said the
    address is right, None = an older form (the extension) that can't ask, so only a dead domain stops it.
    `will_send`: False on a computer without email set up, where made-up test addresses are fine."""
    better = suggestion(email)
    if will_send and cannot_receive(email):
        return "This email address can't receive mail. " + (f"Did you mean {better}?" if better else
                                                            "Check the part after the @.")
    if better and sure is False:
        return f"Did you mean {better}?"
    return None
