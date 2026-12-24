"""Free tool pages: resume keyword checker, fake job checker, ATS resume checker and LinkedIn / Naukri profile
checker (plus the resume score's gate).

Anyone can run a check. A visitor without an account gets a short teaser (the headline number); a logged-in user
gets the full result. Nothing is saved: the input is read, checked and dropped. All checks are plain Python (no AI,
no coins), reusing the app's own code: skills.extract (keywords), trust.text_flags (scam signs) and
resume_check.checks (ATS basics).

A teaser hands back the resume text it read (the visitor's own input) so the page can keep it in the browser and
run the full check by itself after they sign up or log in.
"""
from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile

from . import account, bullet_check, db, length_check, profile_check, resume_check, security, seo_jobs, skills as S, trust
from .deps import COOKIE, get_conn
from .personalize import _counts
from .resume import ResumeError, extract_text

router = APIRouter(tags=["free-tools"])

ANON_PER_HOUR = 10        # checks per tool per visitor IP without an account
USER_PER_HOUR = 60        # checks per tool per logged-in user
MAX_TEXT = 60_000
MIN_RESUME = 200
MIN_JD = 150
MIN_POST = 80
MIN_HEADLINE = 10
MIN_ABOUT = 50
MIN_BULLETS_TEXT = 20

_HITS: dict[tuple[str, str], list[float]] = {}


def viewer(request: Request, conn) -> tuple[int | None, str | None]:
    """(user id, None) for a logged-in user who may use the app; (None, step) when they must first do `step`
    (e.g. 'verify_email'); (None, None) for a visitor without an account. Never raises: tools work for everyone."""
    raw = request.cookies.get(COOKIE)
    sess = security.read_session(raw) if raw else None
    user = db.user_by_id(conn, sess[0]) if sess else None
    if not user or sess[1] != user["session_epoch"] or user["disabled"] or db.session_revoked(conn, raw):
        return None, None
    step = account.gate(conn, user)
    return (None, step) if step else (user["id"], None)


def limit(tool: str, who: str, per_hour: int) -> None:
    now = time.time()
    recent = [t for t in _HITS.get((tool, who), []) if now - t < 3600]
    if len(recent) >= per_hour:
        raise HTTPException(429, "You've run a lot of checks in the last hour. Please try again a little later.")
    _HITS[(tool, who)] = recent + [now]
    if len(_HITS) > 20_000:  # keep memory bounded on a busy day
        _HITS.clear()


def gate(request: Request, conn, tool: str) -> tuple[int | None, str | None]:
    """Who is asking, after their rate limit."""
    from .api import _client  # late import: api imports this module

    uid, step = viewer(request, conn)
    if uid:
        limit(tool, f"u{uid}", USER_PER_HOUR)
    else:
        limit(tool, f"ip{_client(request)}", ANON_PER_HOUR)
    return uid, step


def read_resume(file: UploadFile | None, text: str) -> str:
    if file is not None:
        data = file.file.read(5_000_001)
        if len(data) > 5_000_000:
            raise HTTPException(413, "The file is too large (max 5 MB).")
        try:
            resume = extract_text(file.filename or "resume", data)
        except ResumeError as e:
            raise HTTPException(400, str(e)) from e
    else:
        resume = text
    resume = (resume or "")[:MAX_TEXT]
    if len(resume.strip()) < MIN_RESUME:
        raise HTTPException(400, "Upload your resume (PDF, TXT or MD) or paste its full text.")
    return resume


def locked(payload: dict[str, Any], step: str | None, **keep: Any) -> dict[str, Any]:
    """A teaser: the headline numbers only, and why the rest is hidden."""
    return {**payload, **keep, "locked": True, "next_step": step or "signup"}


# ------------------------------------------------------------------ resume keyword checker
def keyword_report(resume: str, jd: str) -> dict[str, Any]:
    jd_skills = S.extract(jd)
    if len(jd_skills) < 3:
        raise HTTPException(400, "We couldn't find enough skills in that job description. Paste the full post, "
                                 "including the requirements.")
    have = S.extract(resume)
    weight = _counts(jd, jd_skills)  # how often the post mentions each skill
    order = sorted(jd_skills, key=lambda s: (-weight[s], s))
    matched = [s for s in order if s in have]
    missing = [s for s in order if s not in have]
    exp = S.job_experience("", jd)
    years = S.resume_years(resume)
    return {
        "match_pct": round(100 * len(matched) / len(jd_skills)),
        "matched": [{"skill": s, "mentions": weight[s], "category": S.category(s)} for s in matched],
        "missing": [{"skill": s, "mentions": weight[s], "category": S.category(s)} for s in missing],
        "jd_years": list(exp) if exp else None,
        "resume_years": years,
        "extra_skills": sorted(have - jd_skills)[:20],
    }


@router.post("/api/public/tools/keyword-check")
def keyword_check(request: Request, jd: str = Form(..., max_length=MAX_TEXT), text: str = Form(default="", max_length=MAX_TEXT),
                  file: UploadFile | None = File(default=None), conn=Depends(get_conn)):
    if len(jd.strip()) < MIN_JD:
        raise HTTPException(400, "Paste the whole job description (at least a few lines).")
    uid, step = gate(request, conn, "keywords")  # the limit first: reading an upload is the costly part
    resume = read_resume(file, text)
    r = keyword_report(resume, jd)
    if uid:
        return {**r, "locked": False}
    return locked({"match_pct": r["match_pct"], "matched_count": len(r["matched"]), "missing_count": len(r["missing"]),
                   "jd_years": r["jd_years"]}, step, resume_text=resume)


# ------------------------------------------------------------------ fake job checker
def scam_report(post: str, company: str, contact: str) -> dict[str, Any]:
    flags = trust.text_flags("", company, f"{post}\n{contact}")
    if flags["scam"]:
        level, verdict = "high", "High risk: this post shows signs common in job scams."
    elif flags["caution"] or flags["ghost"]:
        level, verdict = "medium", "Be careful: some things here need checking before you share details or pay anything."
    else:
        level, verdict = "low", "No common red flags found in this text. Still verify the company before you share documents."
    return {"level": level, "verdict": verdict, "flags": flags,
            "counts": {k: len(v) for k, v in flags.items()}}


@router.post("/api/public/tools/fake-job-check")
def fake_job_check(request: Request, post: str = Form(..., max_length=MAX_TEXT), company: str = Form(default="", max_length=200),
                   contact: str = Form(default="", max_length=500), conn=Depends(get_conn)):
    if len(post.strip()) < MIN_POST:
        raise HTTPException(400, "Paste the whole job post or message you received (at least a few lines).")
    uid, step = gate(request, conn, "scam")
    r = scam_report(post, company, contact)
    if uid:
        return {**r, "locked": False}
    # The risk level is always shown: someone about to pay a "registration fee" must see the warning.
    return locked({"level": r["level"], "verdict": r["verdict"], "counts": r["counts"]}, step)


# ------------------------------------------------------------------ ATS resume checker
@router.post("/api/public/tools/ats-check")
def ats_check(request: Request, text: str = Form(default="", max_length=MAX_TEXT), file: UploadFile | None = File(default=None),
              conn=Depends(get_conn)):
    uid, step = gate(request, conn, "ats")  # the limit first: reading an upload is the costly part
    resume = read_resume(file, text)
    r = resume_check.checks(resume)
    score = round(100 * r["passed"] / r["total"]) if r["total"] else 0
    if uid:
        return {**r, "score": score, "locked": False}
    return locked({"score": score, "passed": r["passed"], "total": r["total"]}, step, resume_text=resume)


# ------------------------------------------------------------------ resume bullet point checker
@router.post("/api/public/tools/bullet-check")
def bullet_check_route(request: Request, text: str = Form(..., max_length=20_000), conn=Depends(get_conn)):
    if len(text.strip()) < MIN_BULLETS_TEXT:
        raise HTTPException(400, "Paste at least one bullet point from your resume.")
    r = bullet_check.report(text)
    if not r["count"]:
        raise HTTPException(400, "Paste your bullet points, one per line (at least a few words each).")
    uid, step = gate(request, conn, "bullets")
    if uid:
        return {**r, "locked": False}
    # Free without an account: the score, what to fix in how many bullets, and the weakest bullet in full.
    weakest = min(r["bullets"], key=lambda b: b["score"])
    return locked({"score": r["score"], "count": r["count"], "counts": r["counts"], "repeated": r["repeated"],
                   "weakest": weakest}, step, bullets_text=text)


# ------------------------------------------------------------------ resume length checker
def _pdf_pages(file: UploadFile | None) -> int | None:
    """Page count of an uploaded PDF (None otherwise); leaves the file ready to be read again."""
    if file is None or not (file.filename or "").lower().endswith(".pdf"):
        return None
    import io

    from pypdf import PdfReader

    try:
        n = len(PdfReader(io.BytesIO(file.file.read(5_000_001))).pages)
    except Exception:  # noqa: BLE001 - read_resume reports a broken PDF with a proper message
        n = None
    file.file.seek(0)
    return n


@router.post("/api/public/tools/length-check")
def length_check_route(request: Request, years: float = Form(..., ge=0, le=50), text: str = Form(default="", max_length=MAX_TEXT),
                       file: UploadFile | None = File(default=None), conn=Depends(get_conn)):
    uid, step = gate(request, conn, "length")  # the limit first: reading an upload is the costly part
    pages = _pdf_pages(file)
    resume = read_resume(file, text)
    r = length_check.report(resume, years, pages)
    if uid:
        return {**r, "locked": False}
    return locked({k: r[k] for k in ("words", "est_pages", "pdf_pages", "level", "band", "verdict")}
                  | {"fix_count": len(r["fixes"])}, step, resume_text=resume)


# ------------------------------------------------------------------ LinkedIn / Naukri profile checker
@router.get("/api/public/tools/profile-roles")
def profile_roles():
    """Target roles for the profile checker's picker (the job-market roles)."""
    return {"roles": [{"slug": r.slug, "name": r.name} for r in seo_jobs.ROLES]}


@router.post("/api/public/tools/profile-check")
def profile_check_route(request: Request, platform: str = Form(default="linkedin", max_length=20),
                        headline: str = Form(..., max_length=500), about: str = Form(default="", max_length=MAX_TEXT),
                        skills: str = Form(default="", max_length=5000), role: str = Form(default="", max_length=60),
                        conn=Depends(get_conn)):
    if platform not in profile_check.PLATFORMS:
        raise HTTPException(400, "Pick LinkedIn or Naukri.")
    if len(headline.strip()) < MIN_HEADLINE:
        raise HTTPException(400, "Paste your profile headline.")
    if len(about.strip()) < MIN_ABOUT:
        raise HTTPException(400, "Paste your About section (LinkedIn) or Profile Summary (Naukri).")
    if role and role not in seo_jobs.ROLE_BY_SLUG:
        raise HTTPException(400, "Pick a role from the list.")
    uid, step = gate(request, conn, "profile")
    r = profile_check.report(platform, headline, about, skills, profile_check.role_skills(conn, role) if role else None)
    if uid:
        return {**r, "locked": False}
    m = r["role"]
    teaser_role = {"role": m["role"], "have": m["have"], "missing": m["missing"], "sample": m["sample"]} if m else None
    return locked({"platform": r["platform"], "score": r["score"], "passed": r["passed"], "total": r["total"],
                   "role": teaser_role}, step)
