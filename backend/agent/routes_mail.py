"""Send the recruiter mail from the job page: connect Gmail once, then one click sends the mail with the resume
(and cover letter) attached, from the user's own address. See agent/mail_send.py."""
from __future__ import annotations

from typing import Literal
from urllib.parse import urlencode

from fastapi import APIRouter, Cookie, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from . import apply, db, mail_send, pdf
from .deps import current_user, get_conn
from .routes_apply import _contact, applicant_name, resume_snapshot
from .writer import clean_email

router = APIRouter()
COOKIE_PATH = "/api/mail/google"


def _site(request: Request) -> str:
    from .api import _site as site  # the same address the sign-in redirect uses
    return site(request)


def _secure() -> bool:
    from .api import _cookie_secure
    return _cookie_secure()


def _back(next_path: str, **params: str) -> RedirectResponse:
    sep = "&" if "?" in next_path else "?"
    resp = RedirectResponse(f"{next_path}{sep}{urlencode(params)}", status_code=303)
    resp.delete_cookie(mail_send.STATE_COOKIE, path=COOKIE_PATH)
    return resp


@router.get("/api/mail/account")
def mail_account(job_id: int | None = Query(None), uid: int = Depends(current_user), conn=Depends(get_conn)):
    return {"available": mail_send.available(conn), "account": mail_send.account(conn, uid),
            "sent": mail_send.last_sent(conn, uid, job_id) if job_id else None,
            "sent_today": mail_send.sent_today(conn, uid), "daily_limit": mail_send.DAILY_LIMIT}


@router.delete("/api/mail/account")
def mail_disconnect(uid: int = Depends(current_user), conn=Depends(get_conn)):
    mail_send.disconnect(conn, uid)
    return {"ok": True}


@router.get("/api/mail/google/start")
def mail_connect_start(request: Request, next: str = Query("/settings", max_length=300),
                       uid: int = Depends(current_user), conn=Depends(get_conn)):
    if not mail_send.available(conn):
        raise HTTPException(400, "Sending from Gmail isn't set up on this site yet.")
    user = db.user_by_id(conn, uid)
    state, nonce = mail_send.make_state(uid, mail_send.oauth.safe_next(next))
    resp = RedirectResponse(mail_send.authorize_url(conn, _site(request), state, (user["email"] or "") if user else ""),
                            status_code=303)
    resp.set_cookie(mail_send.STATE_COOKIE, nonce, max_age=mail_send.STATE_MINUTES * 60, httponly=True,
                    samesite="lax", secure=_secure(), path=COOKIE_PATH)
    return resp


@router.get("/api/mail/google/callback")
def mail_connect_callback(request: Request, code: str = Query("", max_length=2000), state: str = Query("", max_length=4000),
                          error: str = Query("", max_length=200), mail_state: str | None = Cookie(default=None),
                          uid: int = Depends(current_user), conn=Depends(get_conn)):
    try:
        next_path = mail_send.read_state(state, mail_state, uid)
    except mail_send.MailError as e:
        return _back("/settings", mail_error=str(e))
    if error or not code:  # the user pressed Cancel on Google's screen
        return _back(next_path, mail_error="Gmail wasn't connected.")
    try:
        email = mail_send.connect(conn, uid, code, _site(request))
    except mail_send.MailError as e:
        return _back(next_path, mail_error=str(e))
    return _back(next_path, mail="connected", mail_email=email)


class SendBody(BaseModel):
    to: list[str] = Field(min_length=1, max_length=mail_send.MAX_TO)
    subject: str = Field(max_length=300)
    body: str = Field(max_length=10000)
    # tailored: this job's own resume. version: one made for a similar job (from_job_id). master: the main resume.
    resume: Literal["tailored", "version", "master", "none"] = "tailored"
    from_job_id: int | None = None
    cover_letter: bool = False
    mark_applied: bool = True


@router.post("/api/jobs/{job_id}/email/send")
def send_hr_email(job_id: int, body: SendBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    try:
        to = mail_send.clean_recipients(body.to)
    except mail_send.MailError as e:
        raise HTTPException(400, str(e)) from e
    draft = clean_email({"subject": body.subject, "body": body.body})
    db.save_job_doc(conn, uid, job_id, "hr_email", draft)  # what was sent is what the page keeps

    profile = apply.get(conn, uid)
    full_name = applicant_name(conn, uid, profile)
    files: list[tuple[str, bytes]] = []
    snapshot, name = None, ""
    kind = "tailored" if body.resume == "version" else body.resume
    if body.resume == "version":  # a resume tailored for a similar job: its own snapshot, named for this company
        src = db.get(conn, uid, body.from_job_id) if body.from_job_id else None
        if not src or not src["tailored_resume"]:
            raise HTTPException(400, "That resume isn't there any more. Pick another one.")
        snapshot, _ = resume_snapshot(conn, uid, src, "tailored", full_name)
    elif body.resume != "none":
        snapshot, _ = resume_snapshot(conn, uid, row, body.resume, full_name)
    if snapshot is not None:
        name = apply.file_name(profile, full_name, row["company"] if kind == "tailored" else None)
        files.append((name, apply.build_file(kind, snapshot, original=lambda: apply.original_file(conn, uid))))
    letter_text = (row["cover_letter"] or "").strip() if body.cover_letter else ""
    if body.cover_letter and not letter_text:
        raise HTTPException(400, "There's no cover letter for this job yet. Write it first, or send without one.")
    if letter_text:
        files.append((apply.cover_letter_name(apply.file_name(profile, full_name, row["company"])),
                      pdf.letter_pdf(full_name, _contact(profile), letter_text, row["company"] or "")))

    try:
        sent = mail_send.send(conn, uid, job_id, to, draft["subject"], draft["body"], full_name, files)
    except mail_send.NotConnected as e:
        raise HTTPException(409, str(e)) from e
    except mail_send.MailError as e:
        raise HTTPException(400, str(e)) from e

    if snapshot is not None:  # in the applications list like an autofilled form, with the exact file that went out
        apply.record(conn, uid, job_id, kind, snapshot, name, f"mailto:{to[0]}", letter_text or None)
    status = row["status"]
    if body.mark_applied and status in ("new", "shortlisted"):
        db.set_status(conn, uid, job_id, "applied", f"Mailed {', '.join(to)}")
        status = "applied"
    return {"sent": sent, "status": status, "hr_email": draft}


class FollowupBody(BaseModel):
    subject: str = Field(max_length=300)
    body: str = Field(max_length=10000)


@router.post("/api/jobs/{job_id}/followup/send")
def send_followup(job_id: int, body: FollowupBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """Send the follow-up from Gmail as a reply in the same thread as the first mail for this job."""
    from . import followup
    row = db.get(conn, uid, job_id)
    if not row:
        raise HTTPException(404, "Job not found")
    if not row["applied_at"] or int(row["followup_count"] or 0) >= followup.MAX_FOLLOWUPS:
        raise HTTPException(400, "No follow-up is due for this job.")
    thread = mail_send.thread_of(conn, uid, job_id)
    if not thread:
        raise HTTPException(400, "This job wasn't mailed from Gmail here. Copy the follow-up and send it yourself.")
    text = (body.body or "").strip()
    if not text:
        raise HTTPException(400, "Write the follow-up first.")
    # Same subject as the first mail ("Re: ..."): Gmail threads by thread id AND subject.
    subject = mail_send.reply_subject(thread["subject"])
    try:
        sent = mail_send.send(conn, uid, job_id, thread["to"], subject, text,
                              applicant_name(conn, uid, apply.get(conn, uid)), [], thread=thread)
    except mail_send.NotConnected as e:
        raise HTTPException(409, str(e)) from e
    except mail_send.MailError as e:
        raise HTTPException(400, str(e)) from e
    db.mark_followup(conn, uid, job_id)
    return {"sent": sent}
