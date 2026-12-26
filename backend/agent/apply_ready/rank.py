"""The order of the list: which jobs fit what the user is really good at, with the least work, newest first.

No AI and no network, so it is free, instant and gives the same answer every time. Three groups:
  ready  every core skill is there and the resume shows it
  small  a good fit with a few things to fix (a skill the resume doesn't show, or one core skill that is weak)
  gap    the job's main skill is weak or missing, most of it doesn't fit, or it asks for much more experience
  unsure the post names no skill we know (or only the list card was seen): the user has to look

Why not "one must-have missing = gap": posts list 10-15 skills and nearly nobody has them all, so everything would
end up in "gap". Skills count by weight instead: the ones in the title most, languages and frameworks next, tools
and habits (Git, Jira, Agile) least.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta

from .. import dedupe, liveness, memo, prefilter, trust
from ..people import company_core
from ..sources import Job

from . import roles as R
from . import words
from .levels import with_implied

GROUPS = ("ready", "small", "unsure", "gap")
WORTH = {"strong": 1.0, "ok": 0.8, "weak": 0.3, None: 0.0}
CORE = {"language", "frontend", "backend", "mobile", "database", "data", "design"}
MINOR = {"tools", "practice"}
SIDE = {"Web performance", "Accessibility", "System design", "Design systems"}  # known by doing the core work, not a job of their own
FIT_MIN = 0.6     # less of the job than this covered: a gap
READY_MIN = 0.85
NO_DATE_AGE = 15  # a post without a date sorts as two weeks old: neither rewarded nor buried

# ------------------------------------------------------------------ reading a post
_NICE = re.compile(r"\b(good[\s-]to[\s-]have|nice[\s-]to[\s-]have|preferred|bonus|(is|are|would be|as) an?\s+(added\s+)?(plus|advantage)"
                   r"|added advantage|desirable|optional|not mandatory|brownie points)\b", re.I)
_NEED_HEAD = re.compile(r"\b(requirements?|required|must[\s-]have|responsibilit|qualifications?|skills|what you|you will|you'll|role|"
                        r"job description|who you are|tech stack|key)\b", re.I)
_SKIP_HEAD = re.compile(r"^\W*(about (us|the company|our company)|who we are|benefits|perks|what we offer|why join|our (values|culture))\b", re.I)
_BREAK = re.compile(r"\n+|\s*[•▪●]\s*|;\s+|(?<=[a-z0-9)])\.\s+(?=[A-Z])")
_OR = re.compile(r"^\W*(and/)?or\W*$", re.I)
_SLASH = re.compile(r"^\s*[/|]\s*$")
_COMMA = re.compile(r"^\s*,\s*$")
_EXAMPLES = re.compile(r"\b(such as|like|e\.?g\.?|any of|one of|either|similar to)\W*(the following\W*)?$", re.I)
_LISTED_AS_OR = re.compile(r"^\s*,?\s*or\s+(similar|equivalent|other)", re.I)


_OR_UNKNOWN = re.compile(r"^\s*,?\s*or\s+[a-z]", re.I)  # "Python, Java or Go": Go alone isn't in the dictionary
_BROWSER = {"JavaScript", "TypeScript", "HTML", "CSS"}


def _kind(skill: str) -> str:
    """Which skills are alternatives to each other in an "or" list: Python, Java and Node.js are all "the server"."""
    cat = words.category(skill)
    return "web basics" if skill in _BROWSER else "server" if cat in ("language", "backend") else cat


def _asks(line: str, allowed: set[str]) -> list[frozenset[str]]:
    """What one line asks for. Each set is met by any one of its skills: "React" -> {React}; "React, Angular or Vue",
    "databases like MongoDB, MySQL" -> one set; "HTML/CSS, React" -> {HTML, CSS}, {React}."""
    sp = words.spans(line, allowed)
    out: list[frozenset[str]] = []
    i = 0
    while i < len(sp):
        j, joins = i, []
        while j + 1 < len(sp):
            between = line[sp[j][1]:sp[j + 1][0]]
            kind = "or" if _OR.match(between) else "/" if _SLASH.match(between) else "," if _COMMA.match(between) else ""
            if not kind:
                break
            joins.append(kind)
            j += 1
        run = [x[2] for x in sp[i:j + 1]]
        if len(run) > 1 and (_EXAMPLES.search(line[:sp[i][0]]) or _LISTED_AS_OR.match(line[sp[j][1]:])):
            out.append(frozenset(n for names in run for n in names))
        else:
            # "HTML, CSS, JavaScript, React or Angular": the "or" reaches back only over skills of the same kind
            groups, plain = [set(run[0])], [len(run[0]) > 1]
            last_or = max((k for k, kind in enumerate(joins) if kind == "or"), default=-1)
            if last_or < 0 and joins and _OR_UNKNOWN.match(line[sp[j][1]:]):
                last_or = len(joins) - 1
            kind_of = _kind(run[last_or + 1][0]) if last_or >= 0 else ""
            first = last_or + 1
            while last_or >= 0 and first > 0 and all(_kind(n) == kind_of for n in run[first - 1]):
                first -= 1
            first = min(first, last_or) if last_or >= 0 else 0
            for k, kind in enumerate(joins):
                if kind == "/" or (last_or >= 0 and first <= k <= last_or):
                    groups[-1].update(run[k + 1])
                    plain[-1] = False
                else:
                    groups.append(set(run[k + 1]))
                    plain.append(len(run[k + 1]) > 1)
            for g, stack in zip(groups, plain):
                out += [frozenset([n]) for n in sorted(g)] if stack else [frozenset(g)]  # MERN asks for each of its skills
        i = j + 1
    return out


_POSTS = memo.new(4000)  # the list is ordered again on every load, the posts in it rarely change


def read_post(title: str, description: str) -> dict:
    """{"title": skills in the title, "must": [sets], "nice": skills}. Remembered per text: don't change the answer."""
    return _POSTS.get((title, description), lambda: _read_post(title, description))


def _read_post(title: str, description: str) -> dict:
    allowed = words.in_text(f"{title}\n{description}")
    in_title = _asks(title or "", allowed)
    must: list[frozenset[str]] = list(in_title)
    nice: set[str] = set()
    part = "must"
    for raw in _BREAK.split(description or ""):
        line = raw.strip()
        if not line:
            continue
        heading = len(line) <= 60 and (line.endswith(":") or not words.spans(line, allowed))
        if heading:
            if _SKIP_HEAD.match(line):
                part = "skip"
            elif _NICE.search(line):
                part = "nice"
            elif _NEED_HEAD.search(line):
                part = "must"
        if part == "skip":
            continue
        asks = _asks(line, allowed)
        if part == "nice" or (_NICE.search(line) and not heading):
            nice.update(n for a in asks for n in a)
        else:
            must += asks
    single = {next(iter(a)) for a in must if len(a) == 1}
    uniq = [a for a in dict.fromkeys(must) if len(a) == 1 or not (a & single)]
    return {"title": list(dict.fromkeys(in_title)), "must": uniq, "nice": sorted(nice - {n for a in uniq for n in a})}


def age_days(posted: str | None, today: date | None = None) -> int | None:
    """Days since posting, from a date or the words a portal shows ("Reposted 2 weeks ago")."""
    text = (posted or "").strip().lower()
    if not text:
        return None
    today = today or datetime.now().date()
    try:
        return max(0, (today - datetime.fromisoformat(text[:10]).date()).days)
    except ValueError:
        pass
    if re.search(r"\b(just now|today|moments? ago|minutes?|hours?|hrs?)\b", text):
        return 0
    if "yesterday" in text:
        return 1
    m = re.search(r"(\d+)\+?\s*(day|week|month|year)", text)
    return int(m.group(1)) * {"day": 1, "week": 7, "month": 30, "year": 365}[m.group(2)] if m else None


# ------------------------------------------------------------------ one job
def _weight(ask: frozenset[str], in_title: bool) -> float:
    if in_title:
        return 3
    if ask <= SIDE:
        return 1
    cats = {words.category(s) for s in ask}
    return 2 if cats & CORE else 0.5 if cats <= MINOR else 1


def _name(ask: frozenset[str]) -> str:
    return " or ".join(sorted(ask))


def _listing(names: list[str], n: int = 4) -> str:
    return ", ".join(names[:n]) + (f" +{len(names) - n}" if len(names) > n else "")


_INTERN = re.compile(r"\b(intern|internship|trainee|apprentice)\b", re.I)


def _experience(job: dict, years: float | None) -> str | None:
    """Why the experience doesn't fit, or None. Years written in the post beat the title: a "Senior" post asking for
    3 years is fine for someone with 3."""
    if years is None:
        return None
    if years >= 1 and _INTERN.search(job.get("title") or ""):
        return "An internship"
    # some posts say it only in the title: "React Developer | 8+ Years"
    need = prefilter.years_required(job.get("description") or "")
    if need is None:
        m = re.search(r"\b(\d{1,2})\s*\+?\s*(?:-|–|to)?\s*(?:\d{1,2}\s*)?\+?\s*(?:years?|yrs?)\b", job.get("title") or "", re.I)
        need = int(m.group(1)) if m else None
    if need is not None:
        return f"Asks for {need}+ years" if need > years + prefilter.YEARS_TOLERANCE else None
    level, allowed = prefilter.title_level(job.get("title") or ""), prefilter.allowed_levels(years)
    if level and allowed is not None and level not in allowed:
        return f"A {level}-level role by its title"
    return None


def judge(job: dict, me: dict, today: date | None = None) -> dict:
    """me = {"levels": {skill: level}, "shown": skills the resume names, "years", "cities", "remote_ok", "roles"}."""
    levels = me["_all"] if "_all" in me else with_implied(me["levels"])
    post = read_post(job.get("title") or "", job.get("description") or "")
    seen_full = bool((job.get("description") or "").strip())
    have, weak, missing, hidden = [], [], [], []
    total = got = 0.0
    title_gap = False
    core_gaps = 0
    for ask in post["must"]:
        in_title = ask in post["title"]
        best = max(ask, key=lambda s: (WORTH[levels.get(s)], s))
        level = levels.get(best)
        w = _weight(ask, in_title)
        total += w
        got += w * WORTH[level]
        if level in ("strong", "ok"):
            have.append(best)
            known = [s for s in ask if levels.get(s) in ("strong", "ok")]
            if w >= 1 and not any(s in me["shown"] for s in known):
                hidden.append(best)
            continue
        (weak if level else missing).append(_name(ask) if not level else best)
        if in_title:
            title_gap = True
        if w >= 2:
            core_gaps += 1
    fit = got / total if total else 0.0
    experience = _experience(job, me.get("years"))
    changes = len(hidden) + core_gaps

    if experience or title_gap or (total and fit < FIT_MIN):
        group = "gap"
    elif not total or not seen_full:
        group = "unsure"
    elif fit >= READY_MIN and not changes:
        group = "ready"
    else:
        group = "small"

    age = age_days(job.get("posted"), today)
    notes, ghost, scam = [], False, []
    if seen_full:
        day = (today or datetime.now().date()) - timedelta(days=age) if age is not None else None
        t = trust.assess({**job, "posted": day.isoformat() if day else "", "source": "manual"})
        scam = [r["text"] for r in t["reasons"] if r["kind"] == "scam"]
        ghost = t["level"] == "ghost"
        notes = [r["text"] for r in t["reasons"] if r["kind"] in ("ghost", "caution")]
        if t["agency"]:
            notes.append("Posted by a recruitment agency")
    if re.search(r"\brepost", job.get("posted") or "", re.I):
        notes.append("Reposted")
    as_job = Job("", "", "", "", job.get("location") or "", "", job.get("description") or "")
    abroad = prefilter.region_locked(as_job, ["india"])
    s = {"locations": me.get("cities") or [], "remote_ok": me.get("remote_ok", True), "remote_allowed_regions": ["india"]}
    place = job.get("location") or ""
    # LinkedIn writes "Pune, Maharashtra, India (Remote)"; no place given is not held against the job
    city_ok = not place or prefilter.location_ok(as_job, s)

    why = []
    if have:
        why.append(f"{_listing(have)} match")
    if weak:
        why.append(f"{_listing(weak)} weak")
    if missing:
        why.append(f"Missing: {_listing(missing)}")
    if hidden:
        why.append(f"Not shown in your resume: {_listing(hidden)}")
    if experience:
        why.append(experience)
    if abroad:
        group = "gap"
        why.append(f"Only for people outside India ({place})" if place else "Only for people outside India")
    elif not city_ok:
        why.append(f"Not in your cities ({place})")
    if group == "unsure":
        why.append("Open the job to check it" if not seen_full else "The post names no skills we know")
    return {"group": group, "fit": round(fit * 100), "changes": changes, "age": age, "ghost": ghost, "city_ok": city_ok,
            "why": why, "notes": notes, "scam": scam, "have": have, "weak": weak, "missing": missing, "hidden": hidden,
            "nice": post["nice"], "roles": R.matching(job.get("title") or "", me.get("roles") or [])}


# ------------------------------------------------------------------ the whole list
def _same_company(a: str, b: str) -> bool:
    if not a or not b:
        return a == b
    return a == b or f"{a} ".startswith(f"{b} ") or f"{b} ".startswith(f"{a} ")


def job_link(url: str | None) -> str:
    """The address without tracking: one LinkedIn job has a new query string in every search."""
    m = re.search(r"linkedin\.com/jobs/view/(?:[^/?#]*?-)?(\d{6,})", url or "", re.I) or re.search(r"linkedin\.com/.*[?&]currentJobId=(\d{6,})", url or "", re.I)
    if m:
        return f"linkedin:{m.group(1)}"
    return (url or "").split("#")[0].rstrip("/").lower()


class _Book:
    """Jobs by address and by title + city + company (the app's own duplicate rules)."""

    def __init__(self) -> None:
        self.links: dict[str, int] = {}
        self.names: dict[tuple[str, str], list[tuple[str, int]]] = {}

    def find(self, j: dict) -> int | None:
        link = job_link(j.get("url"))
        if link and link in self.links:
            return self.links[link]
        core = company_core(j.get("company") or "")
        if core:
            for other, at in self.names.get((dedupe.title_key(j.get("title") or ""), dedupe.city_key(j.get("location") or "")), []):
                if _same_company(core, other):
                    return at
        return None

    def add(self, j: dict, at: int) -> None:
        link = job_link(j.get("url"))
        if link:
            self.links.setdefault(link, at)
        core = company_core(j.get("company") or "")
        if core:
            self.names.setdefault((dedupe.title_key(j.get("title") or ""), dedupe.city_key(j.get("location") or "")), []).append((core, at))


def unique(jobs: list[dict]) -> tuple[list[dict], int]:
    """One entry per job. A job found under several roles keeps all of them; the copy with the longer text wins."""
    out: list[dict] = []
    book = _Book()
    for j in jobs:
        at = book.find(j)
        if at is None:
            at = len(out)
            out.append({**j, "found_for": list(j.get("found_for") or [])})
        else:
            old = out[at]
            found = list(dict.fromkeys([*old["found_for"], *(j.get("found_for") or [])]))
            keep = j if len(j.get("description") or "") > len(old.get("description") or "") else old
            out[at] = {**keep, "found_for": found, "apply_url": keep.get("apply_url") or old.get("apply_url") or j.get("apply_url") or ""}
        book.add(j, at)
    return out, len(jobs) - len(out)


def order_key(v: dict) -> tuple:
    # When only the title is known, one that names the user's role or skill comes before "Software Engineer"
    vague = v["group"] == "unsure" and not (v["roles"] or v["have"])
    return (GROUPS.index(v["group"]), v["ghost"], not v["city_ok"], vague, v["changes"],
            NO_DATE_AGE if v["age"] is None else v["age"], -v["fit"])


def rank(jobs: list[dict], me: dict, done: list[dict] | None = None, today: date | None = None,
         max_age: int | None = None) -> dict:
    """{"jobs": best first, "removed": [{..., "reason"}], "duplicates": n}. `done`: jobs already applied to."""
    me = {**me, "_all": with_implied(me["levels"])}
    past = _Book()
    for d in done or []:
        past.add(d, 0)
    keep, removed = [], []
    jobs, dup = unique(jobs)
    for j in jobs:
        if past.find(j) is not None:
            removed.append({**j, "reason": "You already applied to this job", "kind": "applied"})
            continue
        if j.get("closed") or liveness.CLOSED_PHRASES.search(j.get("description") or ""):
            removed.append({**j, "reason": "No longer accepting applications", "kind": "closed"})
            continue
        v = judge(j, me, today)
        if v["scam"]:
            removed.append({**j, "reason": v["scam"][0], "kind": "scam"})
        elif max_age is not None and v["age"] is not None and v["age"] > max_age:
            removed.append({**j, "reason": f"Posted {v['age']} days ago", "kind": "old"})
        else:
            keep.append({**j, **v})
    keep.sort(key=order_key)
    return {"jobs": keep, "removed": removed, "duplicates": dup}
