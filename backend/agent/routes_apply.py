"""Routes for filling job application forms from the extension (agent/apply.py). Free, except AI-written
answers (coins rate "form_answer", per answer written).

  GET  /api/apply/profile                           the Apply profile, suggestions, what's still missing
  PUT  /api/apply/profile                           save it
  POST /api/jobs/{id}/apply/fill                    pick the resume for this form: records the application and
                                                    returns the profile + the resume PDF (base64) to put in the form
  POST /api/jobs/{id}/applications/{app}/filled     what the extension managed to fill (fields, resume attached)
  POST /api/jobs/{id}/applications/{app}/submitted  the form was sent: marks the job Applied (or undoes that)
  GET  /api/jobs/{id}/applications                  the forms filled for this job
  GET  /api/jobs/{id}/applications/{app}/file       the exact resume PDF that went into that form
  GET  /api/jobs/{id}/applications/{app}/cover-letter   the cover letter PDF that went into it
  POST /api/jobs/{id}/apply/match                   answers for the form's other questions, from saved answers
  POST /api/jobs/{id}/apply/ai-answers              AI-written answers to open questions (coins, per answer)
  POST /api/jobs/{id}/apply/remember                save the answers the user gave (when they submit)
  GET/PATCH/DELETE /api/apply/answers[/{id}]        see, edit and delete saved answers
  PUT  /api/apply/remember                          turn saving answers on or off
"""
from __future__ import annotations

import base64
import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import account, apply, coins, db, pdf, resume_builder
from .deps import admin_cost_fields, current_user, get_conn, soft_user
from .llm import LLMError
from .providers import make_ai
from .writer import write_form_answers

router = APIRouter()

# Statuses that become "applied" when the user submits a form. Later stages (interview, offer...) stay as they are.
BEFORE_APPLYING = ("new", "shortlisted", "skipped")


def _suggested(conn, uid: int) -> tuple[dict, dict | None]:
    """(what the account and resume already say, the resume in parts)."""
    user = db.user_by_id(conn, uid)
    ctx = account.context(conn, uid)
    s = db.settings(conn, uid)
    structured = None
    if s and s["resume_json"]:
        try:
            structured = json.loads(s["resume_json"])
        except ValueError:
            structured = None
    if structured is None and (ctx.resume or "").strip():
        structured = resume_builder.parse_resume_text(
            ctx.resume or "",
            fallback_name=user["name"] or "",
            fallback_email=user["email"] or "",
        )
    return apply.suggest(user["name"] or "", user["email"] or "", ctx.cfg, ctx.resume or "", structured), structured


def form_profile(conn, uid: int) -> dict:
    """The Apply profile as it goes into a form. A half-filled one (only a city, say) left the name and email empty on
    every form although the account knows them: those come from the account and the resume. Nothing is saved."""
    profile = apply.get(conn, uid)
    contact = ("first_name", "last_name", "email", "phone")
    if all(profile[k] for k in contact):
        return profile
    known, _ = _suggested(conn, uid)
    if not profile["first_name"] and not profile["last_name"]:  # never half of one name and half of another
        profile["first_name"], profile["last_name"] = known["first_name"], known["last_name"]
    for k in ("email", "phone"):
        profile[k] = profile[k] or known[k]
    return profile


@router.get("/api/apply/profile")
def get_profile(uid: int = Depends(soft_user), conn=Depends(get_conn)):
    profile = apply.get(conn, uid)
    suggested, structured = _suggested(conn, uid)
    suggested_past_companies: list[str] = []
    if isinstance(structured, dict):
        seen_comp: set[str] = set()
        for exp in structured.get("experience") or []:
            if not isinstance(exp, dict):
                continue
            comp = str(exp.get("company") or "").strip(" ,|·—-")
            key = comp.lower()
            if comp and key not in seen_comp:
                seen_comp.add(key)
                suggested_past_companies.append(comp)
            if len(suggested_past_companies) >= 5:
                break
    # A row made only by the "remember answers" switch holds no profile yet.
    saved = conn.execute("SELECT 1 FROM apply_profiles WHERE user_id = ? AND data != '{}'", (uid,)).fetchone() is not None
    return {
        "profile": profile,
        "suggested": suggested,
        "suggested_past_companies": suggested_past_companies,
        "saved": saved,
        "missing": apply.missing(profile),
        "fields": {k: {"label": label, "kind": kind} for k, (label, kind, _) in apply.FIELDS.items()},
        "essential": list(apply.ESSENTIAL),
        "remember_answers": apply.remember_on(conn, uid),
    }


@router.put("/api/apply/profile")
def put_profile(body: dict, uid: int = Depends(soft_user), conn=Depends(get_conn)):
    try:
        profile = apply.save(conn, uid, body)
    except apply.ApplyError as e:
        raise HTTPException(400, str(e)) from e
    return {"profile": profile, "saved": True, "missing": apply.missing(profile)}


class FillRequest(BaseModel):
    resume: Literal["tailored", "master"] = "tailored"
    page_url: str = Field(default="", max_length=2000)
    cover_letter: bool = False  # also send this job's cover letter (to attach or paste into the form)


def applicant_name(conn, uid: int, profile: dict) -> str:
    user = db.user_by_id(conn, uid)
    return " ".join(x for x in (profile["first_name"], profile["last_name"]) if x) or (user["name"] or "")


def resume_snapshot(conn, uid: int, row, kind: str, full_name: str) -> tuple[dict, str]:
    """(snapshot, label) of the resume that goes out: this job's tailored resume, or the main one."""
    if kind == "tailored":
        if not row["tailored_resume"]:
            raise HTTPException(400, "There's no tailored resume for this job yet. Tailor it first, or use your main resume.")
        try:
            snapshot = json.loads(row["tailored_resume"])
        except ValueError as e:
            raise HTTPException(400, "This job's tailored resume couldn't be read. Tailor it again.") from e
        label = f"Tailored for {row['company'] or 'this job'}"
    else:
        text = account.context(conn, uid).resume or ""
        if not text.strip():
            raise HTTPException(400, "Upload your resume on the Resume page first.")
        s = db.settings(conn, uid)
        structured = None
        if s and s["resume_json"]:
            try:
                structured = json.loads(s["resume_json"])
            except ValueError:
                structured = None
        snapshot = {"name": full_name, "text": text}
        if isinstance(structured, dict):
            snapshot["structured"] = structured
            snapshot["template"] = s["resume_template"] or "classic"
        label = "Your main resume"
    return snapshot, label


@router.post("/api/jobs/{job_id}/apply/fill")
def fill(job_id: int, body: FillRequest, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    profile = form_profile(conn, uid)
    full_name = applicant_name(conn, uid, profile)
    snapshot, label = resume_snapshot(conn, uid, row, body.resume, full_name)
    name = apply.file_name(profile, full_name, row["company"] if body.resume == "tailored" else None)
    data = apply.build_file(body.resume, snapshot, original=lambda: apply.original_file(conn, uid))
    letter = None
    letter_text = (row["cover_letter"] or "").strip() if body.cover_letter else ""
    if body.cover_letter and not letter_text:
        raise HTTPException(400, "There's no cover letter for this job yet. Write it first, or fill without one.")
    if letter_text:
        letter_name = apply.cover_letter_name(apply.file_name(profile, full_name, row["company"]))
        letter_pdf = pdf.letter_pdf(full_name, _contact(profile), letter_text, row["company"] or "")
        letter = {"file_name": letter_name, "text": letter_text, "pdf_base64": base64.b64encode(letter_pdf).decode()}
    app_id = apply.record(conn, uid, job_id, body.resume, snapshot, name, body.page_url, letter_text or None)
    # Jobs and education for forms that ask for them one by one (Workday): from the resume that goes in, else the
    # main resume's structured copy.
    structured = snapshot if body.resume == "tailored" else snapshot.get("structured")
    if not (isinstance(structured, dict) and structured.get("experience")):
        s = db.settings(conn, uid)
        try:
            structured = json.loads(s["resume_json"]) if s and s["resume_json"] else None
        except ValueError:
            structured = None
    return {
        "application_id": app_id,
        "profile": profile,
        "missing": apply.missing(profile),
        "company": row["company"] or "",
        "location": row["location"] or "",  # a job abroad: "authorized to work there?" is left to the user
        "remember_answers": apply.remember_on(conn, uid),
        "resume": {"kind": body.resume, "label": label, "file_name": name, "size": len(data),
                   "pdf_base64": base64.b64encode(data).decode()},
        "cover_letter": letter,
        "history": apply.work_history(structured),
    }


def _contact(profile: dict) -> list[str]:
    city = ", ".join(x for x in (profile.get("city"), profile.get("country")) if x)
    return [profile.get("email", ""), profile.get("phone", ""), city, profile.get("linkedin", "")]


class FillReport(BaseModel):
    fields: int = Field(default=0, ge=0, le=500)
    resume_attached: bool = False
    cover_letter_attached: bool = False
    from_memory: int = Field(default=0, ge=0, le=500)
    by_ai: int = Field(default=0, ge=0, le=500)
    left_empty: int | None = Field(default=None, ge=0, le=500)  # questions / required fields still empty


@router.post("/api/jobs/{job_id}/applications/{app_id}/filled")
def filled(job_id: int, app_id: int, body: FillReport, uid: int = Depends(current_user), conn=Depends(get_conn)):
    if not apply.one(conn, uid, job_id, app_id):
        raise HTTPException(404, "Not found")
    apply.report_fill(conn, uid, app_id, body.fields, body.resume_attached, cover_letter=body.cover_letter_attached,
                      from_memory=body.from_memory, by_ai=body.by_ai, left_empty=body.left_empty)
    return {"ok": True}


class Submitted(BaseModel):
    undo: bool = False
    # Undo: the status to go back to (what the job was before it was marked applied).
    previous: Literal["new", "shortlisted", "skipped"] | None = None


@router.post("/api/jobs/{job_id}/applications/{app_id}/submitted")
def submitted(job_id: int, app_id: int, body: Submitted, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row or not apply.one(conn, uid, job_id, app_id):
        raise HTTPException(404, "Not found")
    before = row["status"]
    if body.undo:
        apply.set_submitted(conn, uid, app_id, False)
        if before == "applied" and body.previous:
            db.set_status(conn, uid, job_id, body.previous)
        return {"status": db.get(conn, uid, job_id)["status"], "previous_status": before, "changed": before == "applied"}
    apply.set_submitted(conn, uid, app_id, True)
    changed = before in BEFORE_APPLYING
    if changed:
        db.set_status(conn, uid, job_id, "applied", "Submitted with the ApplyAlter extension")
    return {"status": db.get(conn, uid, job_id)["status"], "previous_status": before, "changed": changed}


@router.get("/api/jobs/{job_id}/applications")
def applications(job_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    if not db.get(conn, uid, job_id):
        raise HTTPException(404, "Job not found")
    return apply.listing(conn, uid, job_id)


@router.get("/api/jobs/{job_id}/applications/{app_id}/file")
def application_file(job_id: int, app_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = apply.one(conn, uid, job_id, app_id)
    if not row:
        raise HTTPException(404, "Not found")
    try:
        snapshot = json.loads(row["resume_json"])
    except ValueError as e:
        raise HTTPException(404, "That resume can't be read.") from e
    name = row["file_name"].replace('"', "")
    return Response(apply.build_file(row["resume_kind"], snapshot, original=lambda: apply.original_file(conn, uid)), media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{name}"'})


@router.get("/api/jobs/{job_id}/applications/{app_id}/cover-letter")
def application_cover_letter(job_id: int, app_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = apply.one(conn, uid, job_id, app_id)
    if not row or not row["cover_letter"]:
        raise HTTPException(404, "No cover letter went into this form.")
    profile = apply.get(conn, uid)
    job = db.get(conn, uid, job_id)
    user = db.user_by_id(conn, uid)
    full_name = " ".join(x for x in (profile["first_name"], profile["last_name"]) if x) or (user["name"] or "")
    name = apply.cover_letter_name(row["file_name"]).replace('"', "")
    data = pdf.letter_pdf(full_name, _contact(profile), row["cover_letter"], job["company"] if job else "")
    return Response(data, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{name}"'})


# ------------------------------------------------------------------ other questions on the form
class FormQuestion(BaseModel):
    ref: str = Field(min_length=1, max_length=40)
    question: str = Field(min_length=1, max_length=500)
    kind: Literal["text", "textarea", "select", "radio", "checkbox"] = "text"
    options: list[str] = Field(default_factory=list, max_length=60)
    max_chars: int = Field(default=0, ge=0, le=10000)
    custom: bool = False  # a custom dropdown (Workday, SuccessFactors) whose options show only when opened


class FormQuestions(BaseModel):
    questions: list[FormQuestion] = Field(min_length=1, max_length=80)


@router.post("/api/jobs/{job_id}/apply/match")
def match_answers(job_id: int, body: FormQuestions, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    answers = apply.match(conn, uid, [q.model_dump() for q in body.questions], row["company"] or "")
    return {"answers": answers}


AI_MAX_QUESTIONS = 8
SHORT_MAX, LONG_MAX = 300, 1500  # default answer lengths when the form doesn't say


class AIQuestions(BaseModel):
    questions: list[FormQuestion] = Field(min_length=1, max_length=AI_MAX_QUESTIONS)


@router.post("/api/jobs/{job_id}/apply/ai-answers")
def ai_answers(job_id: int, body: AIQuestions, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """AI-written answers to open questions (text boxes) on this job's form. Personal, legal and yes/no questions
    are never sent. Costs the "form_answer" rate for each answer written; questions the AI leaves to the user
    (it lacks the facts) cost nothing."""
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    ctx = account.context(conn, uid)
    if not ctx.resume:
        raise HTTPException(400, "Upload your resume on the Resume page first: answers are written from it.")
    qs = []
    for q in body.questions:
        if q.kind not in ("text", "textarea") or apply.SENSITIVE.search(q.question):
            continue
        limit = q.max_chars or (LONG_MAX if q.kind == "textarea" else SHORT_MAX)
        qs.append({"ref": q.ref, "question": " ".join(q.question.split()), "max_chars": max(20, min(limit, LONG_MAX * 2))})
    if not qs:
        raise HTTPException(400, "These questions are personal or yes/no questions: please answer them yourself.")
    if not ctx.coin_free and account.gate(conn, db.user_by_id(conn, uid)) is None:
        coins.ensure_signup(conn, uid)
    rate = coins.rate(conn, "form_answer")
    # Charged up front for every question sent (like every other AI action), so two requests at once can't both
    # use the same sparks; the questions the AI leaves to the user are given back after it answers.
    try:
        charge = coins.spend(conn, uid, "form_answer", job_id=job_id, is_admin=ctx.coin_free, units=len(qs))
    except coins.NotEnoughCoins as e:
        raise HTTPException(402, str(e)) from e
    try:
        ai = make_ai(ctx)
    except LLMError as e:
        coins.refund(conn, charge)
        raise HTTPException(400, str(e)) from e
    profile = apply.get(conn, uid)
    details = {"Name": " ".join(x for x in (profile["first_name"], profile["last_name"]) if x),
               "Current city": profile["city"], "Current company": profile["current_company"],
               "Current title": profile["current_title"], "Total experience (years)": profile["experience_years"],
               "Highest degree": profile["degree"], "College": profile["college"],
               "Graduation year": profile["graduation_year"]}
    ok = False
    try:
        answers = write_form_answers(ai.llm, ai.writing_model, ctx.cfg, ctx.resume, row, details, qs)
        ok = True
    except LLMError as e:
        raise HTTPException(400, str(e)) from e
    except ValueError as e:
        raise HTTPException(502, "The AI returned an unexpected format. Try again.") from e
    finally:
        if not ok:
            coins.refund(conn, charge)  # the AI failed: the user pays nothing
        db.record_usage(conn, uid, "form_answer" if ok else "form_answer_failed", ai.billing, ai.provider,
                        ai.writing_model, ai.llm.cost, job_id=job_id)
    written = [{"ref": q["ref"], "answer": answers[q["ref"]]} for q in qs if answers.get(q["ref"])]
    left = [q["ref"] for q in qs if not answers.get(q["ref"])]
    charged = 0
    if not ctx.coin_free:
        if not written:
            coins.refund(conn, charge)
        else:
            coins.give_back(conn, charge, rate * len(left))
            # the real token cost, when it was more than the per-answer price (as the other AI actions do)
            charged = coins.settle_extra(conn, uid, "form_answer", usd=ai.llm.cost.usd or 0.0, ledger_id=charge,
                                         job_id=job_id)["charged"] if charge else 0
    return {"answers": written, "left_to_you": left, "coins": charged,
            **admin_cost_fields(conn, uid, ai.llm)}


class RememberItem(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    answer: str = Field(min_length=1, max_length=5000)
    kind: Literal["text", "textarea", "select", "radio", "checkbox"] = "text"


class RememberBody(BaseModel):
    items: list[RememberItem] = Field(default_factory=list, max_length=80)


@router.post("/api/jobs/{job_id}/apply/remember")
def remember(job_id: int, body: RememberBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not apply.remember_on(conn, uid):
        return {"saved": 0, "remember_answers": False}
    n = apply.remember(conn, uid, [i.model_dump() for i in body.items], row["company"] or "")
    return {"saved": n, "remember_answers": True}


@router.get("/api/apply/answers")
def list_answers(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return {"answers": apply.saved_answers(conn, uid), "remember_answers": apply.remember_on(conn, uid)}


class AnswerEdit(BaseModel):
    answer: str = Field(min_length=1, max_length=5000)


@router.patch("/api/apply/answers/{answer_id}")
def edit_answer(answer_id: int, body: AnswerEdit, uid: int = Depends(current_user), conn=Depends(get_conn)):
    try:
        if not apply.update_answer(conn, uid, answer_id, body.answer):
            raise HTTPException(404, "Not found")
    except apply.ApplyError as e:
        raise HTTPException(400, str(e)) from e
    return {"ok": True}


@router.delete("/api/apply/answers/{answer_id}")
def delete_answer(answer_id: int, uid: int = Depends(current_user), conn=Depends(get_conn)):
    if not apply.delete_answer(conn, uid, answer_id):
        raise HTTPException(404, "Not found")
    return {"ok": True}


@router.delete("/api/apply/answers")
def delete_all_answers(uid: int = Depends(current_user), conn=Depends(get_conn)):
    return {"deleted": apply.delete_answer(conn, uid, None)}


class RememberSwitch(BaseModel):
    on: bool


@router.put("/api/apply/remember")
def remember_switch(body: RememberSwitch, uid: int = Depends(current_user), conn=Depends(get_conn)):
    apply.set_remember(conn, uid, body.on)
    return {"remember_answers": body.on}
