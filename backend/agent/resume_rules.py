"""The resume rulebook, checked in code (0 AI calls).

A tailored resume is only "100%" if a hiring manager would also pass it: every claim sits under the job it came from,
every job has its own bullets, years add up, skills have proof, nothing is copied from the job post, and it fits.
`check()` returns the broken rules as issues; `fix_moved_bullets()` repairs the one rule code can fix safely by itself.

Issue = {id, severity: high|medium|low, title, detail, fix: "ai"|"user", items?}
  fix "ai"   -> the writer can repair it from what the resume already says (sent as a refine note)
  fix "user" -> only the person knows (a number, what they did at a job): asked, never invented
"""
from __future__ import annotations

import math
import re
from datetime import date

_STOP = set(
    "a an the and or of to in on for with by at from as into across while using via per over under this that these those "
    "is are was were be been it its their our my your i we they he she them his her who which what when where how "
    "built build building developed develop created create made make worked work working team teams feature features "
    "using used use new across based".split()
)
_MONTHS = {m: i for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), 1)}
# Phrases that describe work, not a skill/tool a recruiter searches for
_NOT_SKILL = re.compile(
    r"\b(to code|responsive design|optimi[sz]ation|best practices?|pixel[- ]perfect|communication|problem[- ]solving|"
    r"team ?work|ux improvements?|cross[- ]browser|attention to detail|clean code)\b",
    re.I,
)
SEVERITY_RANK = {"high": 0, "medium": 1, "low": 2}


def _words(s: str) -> list[str]:
    return [w.rstrip("./-") for w in re.findall(r"[a-z0-9][a-z0-9+#./-]*", (s or "").lower())]  # "clients." = "clients"


def _content(s: str) -> set[str]:
    return {w for w in _words(s) if w not in _STOP and len(w) > 2}


def _sim(a: str, b: str) -> float:
    x, y = _content(a), _content(b)
    return len(x & y) / len(x | y) if x and y else 0.0


def _stem(w: str) -> str:
    for suf in ("ing", "ed", "es", "s"):
        if len(w) > len(suf) + 3 and w.endswith(suf):
            return w[: -len(suf)]
    return w


def _content_seq(s: str) -> list[str]:
    """Content words in order, lightly stemmed: 'Suggested UX improvements' ~ 'Suggest UX improvement'."""
    return [_stem(w) for w in re.findall(r"[a-z0-9]+", (s or "").lower()) if w not in _STOP and len(w) > 1]


_NUMBER = re.compile(r"(?<![A-Za-z0-9])\d")  # 40%, 3 devs, 2x — not the 5 in HTML5


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", (s or "").lower())).strip()


def _roles(r: dict) -> list[dict]:
    return [e for e in (r or {}).get("experience") or [] if isinstance(e, dict)]


def _same_role(a: dict, b: dict) -> bool:
    ca, cb = _norm(a.get("company", "")), _norm(b.get("company", ""))
    return bool(ca) and (ca == cb or ca in cb or cb in ca)


def _master_index(tailored: dict, master: dict | None) -> list[int | None]:
    """For each tailored role, the index of the same role in the master resume (by company), or None."""
    ms = _roles(master)
    out: list[int | None] = []
    for e in _roles(tailored):
        out.append(next((j for j, m in enumerate(ms) if _same_role(e, m)), None))
    return out


# ------------------------------------------------------------------ dates / years
def _parse_date(s: str, today: date) -> float | None:
    s = (s or "").strip().lower()
    if not s:
        return None
    if re.search(r"present|current|now|till date|ongoing", s):
        return today.year + (today.month - 1) / 12
    m = re.search(r"([a-z]{3})[a-z]*\.?\s*[,'-]?\s*(\d{4})", s)
    if m and m.group(1) in _MONTHS:
        return int(m.group(2)) + (_MONTHS[m.group(1)] - 1) / 12
    m = re.search(r"(\d{1,2})[/-](\d{4})", s)
    if m and 1 <= int(m.group(1)) <= 12:
        return int(m.group(2)) + (int(m.group(1)) - 1) / 12
    m = re.search(r"(19|20)\d{2}", s)
    return float(m.group(0)) if m else None


def experience_years(r: dict, today: date | None = None) -> float | None:
    """Years of work from the roles' dates, overlapping periods counted once."""
    today = today or date.today()
    spans = []
    for e in _roles(r):
        a, b = _parse_date(e.get("start", ""), today), _parse_date(e.get("end", ""), today)
        if a is not None:
            spans.append((a, b if b is not None and b >= a else a + 1 / 12))
    if not spans:
        return None
    spans.sort()
    total, (cs, ce) = 0.0, spans[0]
    for s, e in spans[1:]:
        if s <= ce:
            ce = max(ce, e)
        else:
            total, cs, ce = total + ce - cs, s, e
    return round(total + ce - cs, 1)


def bullet_cap(role: dict, position: int, today: date | None = None) -> int:
    """How many bullets a job earns: more time there, more to say. Latest job: under 2 yrs 5, 2-4 yrs 6, 4+ yrs 8.
    Older jobs: 3, 4, 5. A guide recruiters follow, not a wall: going a little over is only a low note."""
    today = today or date.today()
    a, b = _parse_date(role.get("start", ""), today), _parse_date(role.get("end", ""), today)
    yrs = (b - a) if a is not None and b is not None and b >= a else 1.0
    base = 5 if yrs < 2 else 6 if yrs < 4 else 8
    return base if position == 0 else base - 2 if base < 8 else 5


# ------------------------------------------------------------------ the one safe auto-fix
def fix_moved_bullets(tailored: dict, master: dict | None) -> tuple[dict, list[str]]:
    """A bullet must stay under the job it happened at. When a tailored bullet clearly comes from another job's
    master bullets, move it back there. Returns (resume, moved bullet texts)."""
    ms = _roles(master)
    roles = _roles(tailored)
    if len(ms) < 2 or len(roles) < 2:
        return tailored, []
    idx = _master_index(tailored, master)
    to_role = {j: i for i, j in enumerate(idx) if j is not None}
    moved: list[str] = []
    for i, e in enumerate(roles):
        keep = []
        for b in e.get("bullets") or []:
            own = max((_sim(b, mb) for mb in (ms[idx[i]].get("bullets") or [])), default=0.0) if idx[i] is not None else 0.0
            best_j, best = None, 0.0
            for j, m in enumerate(ms):
                if j == idx[i]:
                    continue
                s = max((_sim(b, mb) for mb in (m.get("bullets") or [])), default=0.0)
                if s > best:
                    best_j, best = j, s
            if best_j is not None and best >= 0.5 and best > own + 0.2 and best_j in to_role:
                roles[to_role[best_j]].setdefault("bullets", []).append(b)
                moved.append(b)
            else:
                keep.append(b)
        e["bullets"] = keep
    return tailored, moved


# ------------------------------------------------------------------ checks
def check(tailored: dict, master: dict | None = None, job_text: str = "", today: date | None = None) -> list[dict]:
    today = today or date.today()
    issues: list[dict] = []
    add = lambda **kw: issues.append(kw)  # noqa: E731
    roles = _roles(tailored)
    ms = _roles(master)
    idx = _master_index(tailored, master)

    # A. Truth -------------------------------------------------------------------------------------------
    for m in ms:  # a job from the master resume left out entirely
        if not any(_same_role(e, m) for e in roles) and (m.get("company") or "").strip():
            add(id="role_dropped", severity="high", fix="ai", title=f"{m.get('company')} is missing",
                detail="A job from your resume was left out. A gap in the timeline is the first thing HR asks about.",
                items=[m.get("company")])
    for i, e in enumerate(roles):
        n = len([b for b in e.get("bullets") or [] if str(b).strip()])
        has_master = idx[i] is not None and len(ms[idx[i]].get("bullets") or []) > 0
        name = e.get("company") or e.get("title") or "A job"
        if n == 0:
            add(id="role_empty", severity="high", fix="ai" if has_master else "user", title=f"{name} has no bullets",
                detail="A job with no lines reads as 'did nothing there'. Every job needs 2-3 lines of what you did."
                + ("" if has_master else " Tell us what you did there."),
                items=[name])
        elif n == 1:
            add(id="role_thin", severity="medium", fix="ai" if has_master else "user", title=f"{name} has only 1 bullet",
                detail="Give every job at least 2 lines.", items=[name])

    yrs = experience_years(tailored, today)
    summary = tailored.get("summary") or ""
    m = re.search(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years|yrs)", summary, re.I)
    if yrs is not None and m:
        said = float(m.group(1))
        if said > yrs + 0.5:
            add(id="years_inflated", severity="high", fix="ai", title=f"Summary says {m.group(1)}+ years, dates show {yrs:g}",
                detail="The years in the summary must match your job dates. HR checks.")
        elif said < math.floor(yrs) - 0.01 and math.floor(yrs) >= 1:
            add(id="years_undersold", severity="low", fix="ai", title=f"Summary says {m.group(1)}+ years, your dates show {math.floor(yrs)}+",
                detail="You're selling yourself short. Use the number your dates show.")

    # B. Proof -------------------------------------------------------------------------------------------
    proof_parts = []
    for e in roles:
        proof_parts += e.get("bullets") or []
    for p in (tailored.get("projects") or []):
        proof_parts += [p.get("name") or "", *(p.get("tech") or []), *(p.get("bullets") or [])]
    proof = " ".join(str(x) for x in proof_parts).lower()
    proof_norm = _norm(proof)
    skills = [str(s).strip() for g in tailored.get("skills") or [] for s in (g.get("items") or []) if str(s).strip()]
    not_skill = [s for s in skills if _NOT_SKILL.search(s) or len(s.split()) > 4]
    if not_skill:
        add(id="not_a_skill", severity="low", fix="ai", title="Skills list has phrases, not skills",
            detail="Recruiters search Skills for tools and technologies. Phrases like these belong in a bullet.", items=not_skill)
    no_proof = []
    for s in skills:
        if s in not_skill:
            continue
        base = re.sub(r"\s*\(.*?\)", "", s).strip()
        k = _norm(base)
        if k and k not in proof_norm and base.lower() not in proof:
            no_proof.append(s)
    if no_proof:
        add(id="skill_no_proof", severity="medium" if len(no_proof) > 3 else "low", fix="user",
            title=f"{len(no_proof)} skill{'s' if len(no_proof) > 1 else ''} with no proof",
            detail="Listed in Skills but not used in any job or project line. Interviewers ask 'where did you use it?'. "
            "Add where you used it, or remove it.", items=no_proof[:12])

    jd_seq = _content_seq(job_text)
    if jd_seq:
        # 4 content words in a row from the job post (tool names don't count: every resume names its stack)
        tool_words = {_stem(w) for s in skills for w in re.findall(r"[a-z0-9]+", s.lower())}
        grams = {tuple(jd_seq[k:k + 4]) for k in range(len(jd_seq) - 3)}
        copied = []
        for b in proof_parts:
            w = _content_seq(b)
            if any(tuple(w[k:k + 4]) in grams and sum(x in tool_words for x in w[k:k + 4]) < 2 for k in range(len(w) - 3)):
                copied.append(b)
        if copied:
            add(id="jd_copied", severity="medium", fix="ai", title=f"{len(copied)} line{'s' if len(copied) > 1 else ''} copied from the job post",
                detail="Recruiters spot their own words. Say what you did, where, and what changed.", items=copied[:6])

    # C. Writing -----------------------------------------------------------------------------------------
    for i, e in enumerate(roles):
        bs = [str(b) for b in e.get("bullets") or [] if str(b).strip()]
        cap = bullet_cap(e, i, today)
        name = e.get("company") or e.get("title") or "A job"
        if len(bs) > cap:
            # A little over is a style note; far over means the best lines get skimmed past
            add(id="too_many_bullets", severity="medium" if len(bs) > cap + 2 else "low", fix="ai",
                title=f"{name}: {len(bs)} bullets",
                detail=f"For this job, {cap} is plenty. Recruiters read the first few; keep the strongest and merge the rest.",
                items=[name])
        if len(bs) >= 3 and not any(_NUMBER.search(b) for b in bs):
            add(id="no_numbers", severity="low", fix="user", title=f"{name}: no numbers",
                detail="Add at least one result with a number: users, pages, % faster, bugs closed, team size. Only real ones.",
                items=[name])
    allb = [str(b) for e in roles for b in e.get("bullets") or []] + [str(b) for p in tailored.get("projects") or [] for b in p.get("bullets") or []]
    dup = []
    for a in range(len(allb)):
        for b in range(a + 1, len(allb)):
            if _sim(allb[a], allb[b]) >= 0.55:
                dup.append(allb[b])
    if dup:
        add(id="duplicate_lines", severity="medium", fix="ai", title=f"{len(dup)} line{'s' if len(dup) > 1 else ''} say the same thing twice",
            detail="Each line should add something new.", items=dup[:5])
    skill_words = {w for s in skills for w in _words(s)}
    counts: dict[str, int] = {}
    for w in _words(" ".join([summary, *allb])):
        if w not in _STOP and len(w) > 4 and w not in skill_words:
            counts[w] = counts.get(w, 0) + 1
    over = [w for w, c in sorted(counts.items(), key=lambda x: -x[1]) if c > 4][:4]
    if over:
        add(id="overused_words", severity="low", fix="ai", title="Same words again and again",
            detail="Used more than 4 times: " + ", ".join(f"“{w}” ×{counts[w]}" for w in over) + ".", items=over)
    copy_sum = [b for b in allb for sent in re.split(r"(?<=[.!?])\s+", summary) if sent and _sim(sent, b) >= 0.6]
    if copy_sum:
        add(id="summary_repeats", severity="low", fix="ai", title="Summary repeats a bullet",
            detail="The summary should sum up, not copy lines from below.", items=copy_sum[:3])

    # D. Fit -----------------------------------------------------------------------------------------------
    lines = 6 + len(roles) * 2 + len(tailored.get("education") or []) * 2 + len(tailored.get("skills") or [])
    lines += math.ceil(len(summary) / 110)
    lines += sum(math.ceil(len(b) / 105) for b in allb)
    lines += sum(2 for _ in tailored.get("projects") or [])
    pages_ok = 1 if (yrs or 0) < 6 else 2
    if lines > 60 * pages_ok:
        add(id="too_long", severity="medium", fix="ai", title=f"Runs past {pages_ok} page{'s' if pages_ok > 1 else ''}",
            detail=f"With {yrs or 0:g} years of experience, {pages_ok} page{'s are' if pages_ok > 1 else ' is'} the norm. Cut the weakest lines.")

    issues.sort(key=lambda x: SEVERITY_RANK[x["severity"]])
    return issues


def fix_note(issues: list[dict]) -> str:
    """The AI-fixable issues as one refine instruction."""
    lines = []
    for it in issues:
        if it.get("fix") != "ai":
            continue
        items = it.get("items") or []
        lines.append(f"- {it['title']}. {it['detail']}" + (f" ({'; '.join(str(x)[:120] for x in items[:5])})" if items else ""))
    if not lines:
        return ""
    return ("Fix these resume problems. Use ONLY facts already in the resume or the master resume; never invent a "
            "tool, number or duty, and never move a line to a different job:\n" + "\n".join(lines))


def proven_pct(tailored: dict, keywords: list[str]) -> int | None:
    """Job keywords counted only with proof: 1 if used in a job/project line, 0.5 if only in Skills/Summary."""
    from .writer import _keyword_matches, _norm_match_text, _resume_dict_text

    kws = [k for k in dict.fromkeys(str(k).strip() for k in keywords or []) if k]
    if not kws:
        return None
    proof = " ".join(
        [*(b for e in _roles(tailored) for b in e.get("bullets") or []),
         *(x for p in tailored.get("projects") or [] for x in [p.get("name") or "", *(p.get("tech") or []), *(p.get("bullets") or [])])]
    )
    allt = _resume_dict_text(tailored)
    pl, pn, al, an = proof.lower(), _norm_match_text(proof), allt.lower(), _norm_match_text(allt)
    pts = sum(1.0 if _keyword_matches(pl, pn, k) else 0.5 if _keyword_matches(al, an, k) else 0.0 for k in kws)
    return round(100 * pts / len(kws))
