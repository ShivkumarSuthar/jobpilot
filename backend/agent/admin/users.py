"""Admin Users & Growth: user management, bulk actions, coins, phone rollout, act-as-user, and announcements."""
from __future__ import annotations

import json
import re
import threading
import time
import uuid
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import account, auto_emails, coins, db, errors, geo, mailer, platform_settings
from ..config import blank_template_search
from ..deps import get_conn, require_admin
from .common import BALANCE_SQL, DOC_KINDS, PAID_SQL, audit, now_iso

router = APIRouter()

ANNOUNCE_KEY = "announcement"


_STAGE_CACHE: dict = {"at": 0.0, "key": None, "data": {}}
_STAGE_LOCK = threading.Lock()
STAGE_CACHE_SECONDS = 60


def _stages(conn) -> dict[int, tuple[str, str, bool]]:
    """Every user's stage (as Auto emails counts it) and whether we may email them. auto_emails.facts reads every
    user with their jobs and sparks, so it is worked out once a minute (or at once when someone new signs up), not
    on every page of the infinite-scroll list."""
    key = tuple(conn.execute("SELECT COUNT(*), COALESCE(MAX(id), 0) FROM users").fetchone())
    with _STAGE_LOCK:
        c = _STAGE_CACHE
        if c["key"] == key and time.monotonic() - c["at"] < STAGE_CACHE_SECONDS:
            return c["data"]
    stage_meta = {k: label for k, label, _test in auto_emails.STAGES}
    data: dict[int, tuple[str, str, bool]] = {}
    for f in auto_emails.facts(conn):
        sk = next(k for k, _label, test in auto_emails.STAGES if test(f))
        data[int(f["id"])] = (sk, stage_meta[sk], auto_emails.reachable(f))
    with _STAGE_LOCK:
        _STAGE_CACHE.update(at=time.monotonic(), key=key, data=data)
    return data


def clear_stage_cache() -> None:
    with _STAGE_LOCK:
        _STAGE_CACHE.update(at=0.0, key=None, data={})


@router.get("/users")
def list_users(
    q: str = "",
    plan: str = "",
    status: str = "",
    stage: str = "",
    sort: str = "",
    limit: int = 50,
    offset: int = 0,
    user_id: int | None = None,
    _: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    """Users, newest first (or sorted by paid / cost / coins / active)."""
    today, month, now = db.today(), db.month_start(), now_iso()
    limit, offset = max(1, min(200, limit)), max(0, offset)

    # Reuse auto_emails.facts / STAGES / reachable so stage counts & Email OK match Auto emails exactly.
    stage_counts: dict[str, int] = {key: 0 for key, _label, _test in auto_emails.STAGES}
    stage_counts["emails_ok"] = 0
    stage_counts["no_email_ok"] = 0
    matching_stage_ids: list[int] = []
    want_stage = stage.strip()
    facts_by_id = _stages(conn)
    for fid, (sk, _label, ok) in facts_by_id.items():
        stage_counts[sk] += 1
        stage_counts["emails_ok" if ok else "no_email_ok"] += 1
        if want_stage == sk or (want_stage == "emails_ok" and ok) or (want_stage == "no_email_ok" and not ok):
            matching_stage_ids.append(fid)

    if want_stage and not matching_stage_ids:
        return {"users": [], "total": 0, "limit": limit, "offset": offset, "stage_counts": stage_counts}

    where, args = ["1 = 1"], {"now": now, "today": today, "month": month}
    if user_id is not None:
        where.append("u.id = :uid")
        args["uid"] = user_id
    if want_stage:
        where.append(f"u.id IN ({','.join(str(i) for i in matching_stage_ids)})")
    if q.strip():
        where.append(
            "(u.email ILIKE :q OR u.name ILIKE :q OR u.signup_city ILIKE :q OR u.signup_region ILIKE :q "
            "OR u.last_city ILIKE :q OR u.last_region ILIKE :q OR u.signup_source ILIKE :q "
            "OR u.ai_source ILIKE :q OR u.signup_campaign ILIKE :q)"
        )
        args["q"] = f"%{q.strip()}%"
    status = status or {"free": "free"}.get(plan, "paid" if plan else "")
    if status == "paid":
        where.append(PAID_SQL)
    elif status == "free":
        where.append(f"NOT {PAID_SQL}")
    elif status == "no_coins":
        where.append(f"{BALANCE_SQL} = 0")
    elif status == "admin":
        where.append("u.role = 'admin'")
    elif status == "unverified":
        where.append("u.email_verified = 0")
    elif status == "no_phone":
        where.append("u.phone_verified = 0")
    elif status == "disabled":
        where.append("u.disabled = 1")
    order_cols = {
        "": "u.id",
        "joined": "u.id",
        "paid": "paid_total_paise",
        "cost": "platform_cost_month",
        "coins": "coins",
        "active": "COALESCE(u.last_seen_at, u.created_at)",
        "name": "LOWER(COALESCE(NULLIF(u.name, ''), u.email))",
    }
    asc = sort.endswith("_asc")
    col = order_cols.get(sort.removesuffix("_asc"), "u.id")
    order_by = f"{col} {'ASC' if asc else 'DESC'}, u.id DESC"
    w = " AND ".join(where)
    total = conn.execute(f"SELECT COUNT(*) FROM users u WHERE {w}", args).fetchone()[0]
    rows = conn.execute(
        f"""SELECT u.id, u.email, u.name, u.role, u.disabled, u.created_at, u.email_verified, u.last_seen_at,
              u.phone, u.phone_verified, u.signup_city, u.signup_region, u.signup_country,
              u.last_city, u.last_region, u.last_country, COALESCE(u.signup_source, u.ai_source) AS source,
              u.signup_medium, u.signup_campaign,
              (SELECT COUNT(*) FROM jobs j WHERE j.user_id = u.id) AS jobs,
              (SELECT COUNT(*) FROM jobs j WHERE j.user_id = u.id AND j.applied_at IS NOT NULL) AS applied,
              (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.kind = 'score' AND g.created_at >= :today)
                AS scores_today,
              (SELECT COUNT(*) FROM usage g WHERE g.user_id = u.id AND g.created_at >= :today AND g.kind IN
                ({','.join(repr(k) for k in DOC_KINDS)})) AS docs_today,
              (SELECT COALESCE(SUM(cost_usd), 0) FROM usage g
                 WHERE g.user_id = u.id AND g.billing = 'platform' AND g.created_at >= :month) AS platform_cost_month,
              (SELECT COALESCE(SUM(amount_paise), 0) FROM payments y
                 WHERE y.user_id = u.id AND y.status IN ('paid', 'partially_refunded')) AS paid_total_paise,
              COALESCE(u.last_seen_at, (SELECT MAX(created_at) FROM usage g WHERE g.user_id = u.id), u.created_at)
                AS last_active,
              (SELECT COALESCE(-SUM(c.delta), 0) FROM coin_ledger c WHERE c.user_id = u.id AND c.delta < 0
                 AND c.refunded = 0 AND c.kind NOT IN ('revoked', 'admin_deduct') AND c.created_at >= :month) AS coins_spent_month,
              {BALANCE_SQL} AS coins, CASE WHEN {PAID_SQL} THEN 1 ELSE 0 END AS paid
           FROM users u WHERE {w} ORDER BY {order_by} LIMIT :limit OFFSET :offset""",
        {**args, "limit": limit, "offset": offset},
    ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["disabled"] = bool(d["disabled"])
        d["email_verified"] = bool(d["email_verified"])
        d["phone_verified"] = bool(d["phone_verified"])
        d["signup_location"] = geo.label(d.pop("signup_city"), d.pop("signup_region"), d.pop("signup_country"))
        d["last_location"] = geo.label(d.pop("last_city"), d.pop("last_region"), d.pop("last_country"))
        d["paid"] = bool(d["paid"])
        d["platform_cost_month"] = round(d["platform_cost_month"], 4)
        st = facts_by_id.get(d["id"])
        if st:
            d["stage"], d["stage_label"], d["emails_ok"] = st
        else:
            d["stage"], d["stage_label"], d["emails_ok"] = "", "", False
        out.append(d)
    return {"users": out, "total": total, "limit": limit, "offset": offset, "stage_counts": stage_counts}


def _user_row(conn, user_id: int) -> dict:
    return list_users(user_id=user_id, limit=1, conn=conn)["users"][0]


@router.get("/users/{user_id}")
def user_detail(user_id: int, _: int = Depends(require_admin), conn=Depends(get_conn)):
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    since = (datetime.now() - timedelta(days=30)).strftime("%Y-%m-%d")
    usage_rows = conn.execute(
        "SELECT kind, COUNT(*) AS n, COALESCE(SUM(cost_usd), 0) AS cost_usd FROM usage "
        "WHERE user_id = ? AND created_at >= ? AND kind != 'run' GROUP BY kind ORDER BY n DESC",
        (user_id, since),
    ).fetchall()
    return {
        "user": _user_row(conn, user_id),
        "terms": next((dict(r) for r in conn.execute(
            "SELECT source, terms_version, privacy_version, created_at FROM terms_consents WHERE user_id = ? "
            "ORDER BY id DESC LIMIT 1", (user_id,))), None),
        "coins": coins.summary(conn, user_id),
        "lots": [
            dict(r)
            for r in conn.execute(
                "SELECT id, source, coins, remaining, expires_at, order_id, note, created_at FROM coin_lots "
                "WHERE user_id = ? ORDER BY id DESC",
                (user_id,),
            )
        ],
        "history": coins.history(conn, user_id, 100),
        "payments": [
            dict(r)
            for r in conn.execute(
                "SELECT order_id, payment_id, item, amount_paise, status, created_at, paid_at FROM payments "
                "WHERE user_id = ? ORDER BY id DESC",
                (user_id,),
            )
        ],
        "ai_last_30_days": [
            {"kind": r["kind"], "n": r["n"], "cost_usd": round(float(r["cost_usd"] or 0), 4)}
            for r in usage_rows
        ],
        "audit": [
            dict(r)
            for r in conn.execute(
                "SELECT admin_email, action, detail, created_at FROM admin_audit WHERE target_user = ? "
                "ORDER BY id DESC LIMIT 50",
                (user_id,),
            )
        ],
    }


class UserPatch(BaseModel):
    role: Literal["admin", "user"] | None = None
    disabled: bool | None = None


@router.patch("/users/{user_id}")
def update_user(user_id: int, body: UserPatch, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    target = db.user_by_id(conn, user_id)
    if not target:
        raise HTTPException(404, "User not found")
    if user_id == admin_id and (body.disabled or body.role == "user"):
        raise HTTPException(400, "You cannot disable or demote your own account.")
    fields: dict = {}
    if body.role is not None:
        fields["role"] = body.role
    if body.disabled is not None:
        fields["disabled"] = int(body.disabled)
    if body.disabled:
        fields["session_epoch"] = (target["session_epoch"] or 0) + 1
    db.update_user(conn, user_id, **fields)
    if body.role is not None and body.role != target["role"]:
        audit(conn, admin_id, "role", user_id, f"{target['role']} -> {body.role}")
    if body.disabled is not None and bool(body.disabled) != bool(target["disabled"]):
        audit(conn, admin_id, "disable" if body.disabled else "enable", user_id)
    return _user_row(conn, user_id)


@router.post("/users/{user_id}/verify")
def verify_user(user_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if not db.user_by_id(conn, user_id):
        raise HTTPException(404, "User not found")
    db.update_user(conn, user_id, email_verified=1)
    audit(conn, admin_id, "verify_email", user_id)
    return _user_row(conn, user_id)


@router.post("/users/{user_id}/clear-phone")
def clear_phone(user_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    db.update_user(
        conn,
        user_id,
        phone=None,
        phone_verified=0,
        phone_legacy=0,
        session_epoch=(u["session_epoch"] or 0) + 1,
    )
    audit(conn, admin_id, "clear_phone", user_id)
    return _user_row(conn, user_id)


class PhoneRollout(BaseModel):
    email: bool = True


def _phone_pending(conn) -> list[tuple[int, str, str]]:
    return [
        (r["id"], r["email"], r["name"])
        for r in conn.execute(
            "SELECT id, email, name FROM users WHERE disabled = 0 AND role != 'admin' AND phone_legacy = 1 "
            "AND phone_verified = 0 AND email_verified = 1 ORDER BY id"
        )
    ]


@router.get("/phone-rollout")
def phone_rollout_status(_: int = Depends(require_admin), conn=Depends(get_conn)):
    from .. import sms_otp

    one = lambda q: conn.execute(q).fetchone()[0]  # noqa: E731
    dev = sms_otp.dev_mode(conn)
    return {
        "sms_configured": sms_otp.configured(conn),
        "channel": sms_otp.channel(conn),
        "dev_mode": dev,
        "dev_allowed": sms_otp.dev_allowed(),
        "test_numbers": len(platform_settings.settings(conn)["sms_test_numbers"] or []),
        "outbox": [{"phone": p, "code": c, "at": t} for p, c, t in reversed(sms_otp.OUTBOX)] if dev else [],
        "active": account.phone_mode(conn),
        "rollout": account.phone_rollout(conn),
        "grace_days": int(platform_settings.settings(conn)["phone_grace_days"]),
        "verified_users": one("SELECT COUNT(*) FROM users WHERE phone_verified = 1"),
        "pending_existing": len(_phone_pending(conn)),
        "email_configured": mailer.general_configured(),
    }


@router.post("/phone-rollout")
def start_phone_rollout(body: PhoneRollout, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    from .. import sms_otp

    if not account.phone_mode(conn):
        raise HTTPException(
            400,
            "Set up MSG91 verification codes (WhatsApp or SMS) first, with the mobile number check on.",
        )
    code_via = "WhatsApp" if sms_otp.channel(conn) == "whatsapp" else "SMS"
    days = int(platform_settings.settings(conn)["phone_grace_days"])
    deadline = datetime.now() + timedelta(days=days)
    db.set_setting(
        conn,
        account.PHONE_ROLLOUT_KEY,
        {"deadline": deadline.isoformat(timespec="seconds"), "started_at": now_iso()},
    )
    to = _phone_pending(conn) if body.email else []
    if to:
        day = deadline.strftime("%d %b %Y")
        url = f"{mailer.app_url()}/dashboard"

        def send_all():
            for _uid, email, name in to:
                try:
                    text = (
                        f"Hi {name},\n\nTo keep ApplyAlter accounts safe and free of fake sign-ups, we now verify "
                        f"each account's mobile number with a one-time {code_via} code. It takes under a minute.\n\n"
                        f"Please verify your number by {day}. After that date ApplyAlter will ask for it before "
                        f"opening.\n\n{url}\n\nYour number is used only to secure your account. We never "
                        f"share it with anyone.\n"
                    )
                    template = {
                        "headline": "Verify your mobile number",
                        "blocks": [
                            {"type": "p", "text": f"Hi {name},"},
                            {
                                "type": "p",
                                "text": f"To keep ApplyAlter accounts safe and free of fake sign-ups, we now verify "
                                f"each account's mobile number with a one-time {code_via} code. It takes under a minute.",
                            },
                            {
                                "type": "p",
                                "text": f"Please verify your number by {day}. After that date ApplyAlter will ask for it before opening.",
                            },
                            {"type": "button", "label": "Verify my number", "url": url, "fallback": True},
                            {
                                "type": "muted",
                                "text": "Your number is used only to secure your account. We never share it with anyone.",
                            },
                        ],
                    }
                    mailer.send_general_email(
                        email,
                        "Verify your mobile number on ApplyAlter",
                        text,
                        kind="announcement",
                        button=("Verify my number", url),
                        template=template,
                    )
                except Exception as e:  # noqa: BLE001
                    errors.record("admin", "phone rollout email", e)

        threading.Thread(target=send_all, daemon=True, name="phone-rollout").start()
    audit(conn, admin_id, "phone_rollout", None, f"deadline {deadline:%Y-%m-%d}, emails {len(to)}")
    return {
        "ok": True,
        "deadline": deadline.isoformat(timespec="seconds"),
        "emails": len(to),
        "email_configured": mailer.general_configured(),
    }


@router.post("/users/{user_id}/resend-verification")
def resend_verification(user_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if u["email_verified"]:
        raise HTTPException(400, "This email is already confirmed.")
    account.send_verification(conn, user_id)
    audit(conn, admin_id, "resend_verification", user_id)
    return {"ok": True, "email_configured": mailer.auth_configured()}


@router.post("/users/{user_id}/reset-password")
def send_reset(user_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if u["disabled"]:
        raise HTTPException(400, "Enable the account first.")
    account.request_password_reset(conn, u["email"])
    audit(conn, admin_id, "send_password_reset", user_id)
    return {"ok": True, "email_configured": mailer.auth_configured()}


class DeleteUser(BaseModel):
    confirm_email: str = Field(max_length=200)


@router.delete("/users/{user_id}")
def delete_user(user_id: int, body: DeleteUser, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    u = db.user_by_id(conn, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if user_id == admin_id:
        raise HTTPException(400, "Delete your own account from Settings -> Your data.")
    if body.confirm_email.strip().lower() != u["email"].lower():
        raise HTTPException(400, "Type the user's email exactly to confirm.")
    if u["role"] == "admin" and db.count_admins(conn) <= 1:
        raise HTTPException(400, "This is the only admin.")
    audit(conn, admin_id, "delete_user", user_id, u["email"])
    db.delete_user(conn, user_id)
    return {"ok": True}


class ActAsUser(BaseModel):
    on: bool


@router.post("/act-as-user")
def act_as_user(body: ActAsUser, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    db.update_user(conn, admin_id, act_as_user=1 if body.on else 0)
    audit(conn, admin_id, "act_as_user", admin_id, "on" if body.on else "off")
    coins.ensure_signup(conn, admin_id)
    return {"act_as_user": body.on, "coins": coins.balance(conn, admin_id)}


class GrantCoins(BaseModel):
    coins: int = Field(ge=-100_000, le=100_000)
    note: str = Field(default="", max_length=200)


@router.post("/users/{user_id}/coins")
def grant_coins(user_id: int, body: GrantCoins, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if not db.user_by_id(conn, user_id):
        raise HTTPException(404, "User not found")
    if body.coins == 0:
        raise HTTPException(400, "Enter a non-zero number of sparks.")
    note = body.note.strip()
    if body.coins > 0:
        coins.grant(conn, user_id, body.coins, "admin", note=note or coins.LABELS["admin"])
        audit(conn, admin_id, "grant_coins", user_id, f"+{coins.unit(body.coins)} {note}".strip()[:200])
    else:
        try:
            coins.deduct(conn, user_id, -body.coins, note=note or "Adjusted by ApplyAlter")
        except coins.CoinError as e:
            raise HTTPException(400, str(e)) from e
        audit(conn, admin_id, "deduct_coins", user_id, f"{coins.unit(body.coins)} {note}".strip()[:200])
    return {"ok": True, "balance": coins.balance(conn, user_id)}


class BulkUsers(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=500)
    action: Literal["grant_coins", "disable", "enable", "verify", "resend_verification", "reset_password", "delete"]
    coins: int = Field(default=0, ge=0, le=100_000)
    note: str = Field(default="", max_length=200)
    confirm: str = Field(default="", max_length=20)


@router.post("/users/bulk")
def bulk_users(body: BulkUsers, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if body.action == "grant_coins" and body.coins <= 0:
        raise HTTPException(400, "Enter how many sparks to give.")
    if body.action == "delete" and body.confirm.strip() != "DELETE":
        raise HTTPException(400, "Type DELETE to confirm.")

    note = body.note.strip()
    done: list[int] = []
    skipped: list[dict] = []
    for uid in dict.fromkeys(body.ids):
        u = db.user_by_id(conn, uid)
        if not u:
            skipped.append({"id": uid, "reason": "User not found"})
            continue
        protected = u["role"] == "admin" or uid == admin_id
        a = body.action
        if a in ("disable", "delete") and protected:
            skipped.append({"id": uid, "reason": "Admins and your own account are skipped"})
            continue
        if a == "disable" and u["disabled"] or a == "enable" and not u["disabled"]:
            skipped.append({"id": uid, "reason": "Already " + ("disabled" if u["disabled"] else "enabled")})
            continue
        if a in ("verify", "resend_verification") and u["email_verified"]:
            skipped.append({"id": uid, "reason": "Email already confirmed"})
            continue
        if a == "reset_password" and u["disabled"]:
            skipped.append({"id": uid, "reason": "Account is disabled"})
            continue

        if a == "grant_coins":
            coins.grant(conn, uid, body.coins, "admin", note=note or coins.LABELS["admin"])
            audit(conn, admin_id, "grant_coins", uid, f"+{coins.unit(body.coins)} {note}".strip()[:200])
        elif a in ("disable", "enable"):
            off = a == "disable"
            fields: dict = {"disabled": int(off)}
            if off:
                fields["session_epoch"] = (u["session_epoch"] or 0) + 1
            db.update_user(conn, uid, **fields)
            audit(conn, admin_id, a, uid)
        elif a == "verify":
            db.update_user(conn, uid, email_verified=1)
            audit(conn, admin_id, "verify_email", uid)
        elif a == "resend_verification":
            account.send_verification(conn, uid)
            audit(conn, admin_id, "resend_verification", uid)
        elif a == "reset_password":
            account.request_password_reset(conn, u["email"])
            audit(conn, admin_id, "send_password_reset", uid)
        elif a == "delete":
            audit(conn, admin_id, "delete_user", uid, u["email"])
            db.delete_user(conn, uid)
        done.append(uid)

    out: dict = {"done": len(done), "skipped": skipped}
    if body.action in ("resend_verification", "reset_password"):
        out["email_configured"] = mailer.auth_configured()
    return out


class DirectEmailBody(BaseModel):
    user_ids: list[int] = Field(min_length=1, max_length=200)
    subject: str = Field(min_length=2, max_length=150)
    body: str = Field(min_length=2, max_length=4000)
    button_label: str = Field(default="", max_length=40)
    button_path: str = Field(default="", max_length=500)
    respect_consent: bool = True
    template_id: str = Field(default="", max_length=80)


NOTICE_MAX = 5  # account notices (no consent needed) go to a few people at a time
TEMPLATES_KEY = "direct_email_templates"
MERGE_TAGS = (
    ("name", "First name"),
    ("full_name", "Full name"),
    ("email", "Email address"),
    ("sparks", "Sparks balance"),
    ("role", "Target role"),
    ("city", "Preferred / detected city"),
    ("jobs", "Jobs in list"),
    ("applied", "Applied jobs"),
)
ALLOWED_TAGS = {k for k, _ in MERGE_TAGS}

STARTER_DIRECT_TEMPLATES = [
    {
        "id": "add_resume",
        "name": "Add resume reminder",
        "subject": "{name}, add your resume in 30 seconds",
        "body": (
            "Hi {name},\n\n"
            "You already have {jobs} jobs ready on ApplyAlter near {city}, and {sparks} sparks waiting in your account.\n\n"
            "Upload your PDF or Word resume once so we can score jobs for {role} and tailor your resume cleanly."
        ),
        "button_label": "Upload my resume",
        "button_path": "/score",
        "respect_consent": True,
    },
    {
        "id": "pick_role",
        "name": "Choose role & cities",
        "subject": "Which jobs should we find for you, {name}?",
        "body": (
            "Hi {name},\n\n"
            "Tell us your target job title and preferred cities so our daily search sends only relevant openings instead of generic listings."
        ),
        "button_label": "Set role & cities",
        "button_path": "/settings",
        "respect_consent": True,
    },
    {
        "id": "come_back",
        "name": "Come back / check-in",
        "subject": "Checking in, {name} — still looking for {role}?",
        "body": (
            "Hi {name},\n\n"
            "We noticed you haven't checked ApplyAlter in a few days. You currently have {jobs} jobs saved/matched and {applied} marked applied.\n\n"
            "If anything felt confusing or jobs didn't fit, just reply to this email — we read every message."
        ),
        "button_label": "Open my dashboard",
        "button_path": "/dashboard",
        "respect_consent": True,
    },
    {
        "id": "sparks_reminder",
        "name": "Sparks ready reminder",
        "subject": "{name}, you have {sparks} sparks ready to use",
        "body": (
            "Hi {name},\n\n"
            "Just a quick reminder that you have {sparks} sparks available on ApplyAlter.\n\n"
            "Use them to score new {role} openings near {city} or generate a tailored resume before applying."
        ),
        "button_label": "View my sparks",
        "button_path": "/account",
        "respect_consent": True,
    },
]


def _load_templates(conn) -> list[dict]:
    saved = db.get_setting(conn, TEMPLATES_KEY)
    if saved is None:
        initial = [dict(t) for t in STARTER_DIRECT_TEMPLATES]
        db.set_setting(conn, TEMPLATES_KEY, initial)
        return initial
    return [dict(t) for t in saved] if isinstance(saved, list) else []


def _templates_for_change(conn) -> list[dict]:
    """The templates, read for a change: the list is one JSON value, so two admins saving at once would each write
    back their own copy and one change would be lost. The lock (released by set_setting's commit) makes the second
    save wait and read the first one's list; read from the table, not the settings cache."""
    conn.execute("SELECT pg_advisory_xact_lock(7302, 1)")
    row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (TEMPLATES_KEY,)).fetchone()
    if row is None:
        return [dict(t) for t in STARTER_DIRECT_TEMPLATES]
    saved = json.loads(row["value"])
    return [dict(t) for t in saved] if isinstance(saved, list) else []


def _validate_btn(label: str, path: str) -> tuple[str, str, str]:
    btn_label, btn_path = label.strip(), path.strip()
    if bool(btn_label) != bool(btn_path):
        raise HTTPException(400, "A button needs both its label and a link/page.")
    if btn_path and not re.fullmatch(r"(https://[^\s]+|/(?!/)[\w\-./?=&#%]*)", btn_path):
        raise HTTPException(400, "The button link must be a site path like /dashboard or an https:// URL.")
    full_url = btn_path if btn_path.startswith("https://") else (mailer.app_url() + btn_path if btn_path else "")
    return btn_label, btn_path, full_url


def _user_merge_vars(conn, u) -> dict[str, str]:
    """Real dynamic values for one user, with safe fallbacks."""
    uid = int(u["id"])
    raw_name = (u["name"] or "").strip()
    first_name = raw_name.split(" ", 1)[0] if raw_name else "there"
    full_name = raw_name or "there"
    srow = conn.execute("SELECT config_json FROM user_settings WHERE user_id = ?", (uid,)).fetchone()
    role = ""
    cfg_city = ""
    if srow and srow["config_json"]:
        try:
            cfg = blank_template_search(json.loads(srow["config_json"]))
            search = cfg.get("search") if isinstance(cfg, dict) else {}
            kws = search.get("keywords") or []
            locs = search.get("locations") or []
            if kws and isinstance(kws[0], str):
                role = kws[0].strip()
            if locs and isinstance(locs[0], str):
                cfg_city = locs[0].strip()
        except ValueError:
            pass
    jrow = conn.execute(
        "SELECT COUNT(*) AS jobs, SUM(CASE WHEN applied_at IS NOT NULL THEN 1 ELSE 0 END) AS applied "
        "FROM jobs WHERE user_id = ?",
        (uid,),
    ).fetchone()
    jobs_n = int(jrow["jobs"] or 0) if jrow else 0
    applied_n = int(jrow["applied"] or 0) if jrow else 0
    # db.user_by_id doesn't carry the location columns: read them here (it raised "No such column" for everyone)
    loc = conn.execute("SELECT last_city, signup_city FROM users WHERE id = ?", (uid,)).fetchone()
    city = ((loc["last_city"] if loc else None) or (loc["signup_city"] if loc else None) or cfg_city or "India").strip()
    sparks_n = int(coins.balance(conn, uid))
    return {
        "name": first_name,
        "full_name": full_name,
        "email": str(u["email"] or ""),
        "sparks": str(sparks_n),
        "role": role or "your target role",
        "city": city,
        "jobs": str(jobs_n),
        "applied": str(applied_n),
    }


def _sample_merge_vars() -> dict[str, str]:
    return {
        "name": "Priya",
        "full_name": "Priya Sharma",
        "email": "priya@example.com",
        "sparks": "40",
        "role": "Product Analyst",
        "city": "Pune",
        "jobs": "14",
        "applied": "3",
    }


def _apply_merge(text: str, vars_map: dict[str, str]) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: vars_map.get(m.group(1), m.group(0)), text)


def _check_merge_tags(text: str) -> None:
    bad = sorted({w for w in re.findall(r"\{(\w+)\}", text) if w not in ALLOWED_TAGS})
    if bad:
        allowed = ", ".join(f"{{{k}}}" for k, _ in MERGE_TAGS)
        raise HTTPException(400, f"Unknown placeholder(s): {', '.join(f'{{{b}}}' for b in bad)}. Use: {allowed}")


class EmailTemplateBody(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    subject: str = Field(min_length=2, max_length=150)
    body: str = Field(min_length=2, max_length=4000)
    button_label: str = Field(default="", max_length=40)
    button_path: str = Field(default="", max_length=500)
    respect_consent: bool = True


class EmailTemplatePreviewBody(BaseModel):
    subject: str = Field(default="", max_length=150)
    body: str = Field(default="", max_length=4000)
    button_label: str = Field(default="", max_length=40)
    button_path: str = Field(default="", max_length=500)
    respect_consent: bool = True
    user_id: int | None = None


@router.get("/email-templates")
def list_email_templates(_: int = Depends(require_admin), conn=Depends(get_conn)):
    """Reusable direct email templates for Users -> Send email and Comms -> Templates."""
    return {
        "templates": _load_templates(conn),
        "merge_tags": [{"key": k, "label": label} for k, label in MERGE_TAGS],
        "email_configured": mailer.general_configured(),
    }


@router.post("/email-templates")
def create_email_template(body: EmailTemplateBody, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    subject_raw = " ".join(body.subject.split())
    text_raw = body.body.strip()
    _check_merge_tags(subject_raw + "\n" + text_raw)
    btn_label, btn_path, _ = _validate_btn(body.button_label, body.button_path)
    items = _templates_for_change(conn)
    slug = re.sub(r"[^a-z0-9]+", "_", body.name.lower()).strip("_")[:32] or "tpl"
    tpl_id = f"{slug}_{uuid.uuid4().hex[:6]}"
    item = {
        "id": tpl_id,
        "name": " ".join(body.name.split()),
        "subject": subject_raw,
        "body": text_raw,
        "button_label": btn_label,
        "button_path": btn_path,
        "respect_consent": bool(body.respect_consent),
        "updated_at": now_iso(),
    }
    items.append(item)
    db.set_setting(conn, TEMPLATES_KEY, items)
    audit(conn, admin_id, "email_template_created", None, item["name"])
    return item


@router.put("/email-templates/{tpl_id}")
def update_email_template(
    tpl_id: str,
    body: EmailTemplateBody,
    admin_id: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    subject_raw = " ".join(body.subject.split())
    text_raw = body.body.strip()
    _check_merge_tags(subject_raw + "\n" + text_raw)
    btn_label, btn_path, _ = _validate_btn(body.button_label, body.button_path)
    items = _templates_for_change(conn)
    for i, t in enumerate(items):
        if t.get("id") == tpl_id:
            updated = {
                "id": tpl_id,
                "name": " ".join(body.name.split()),
                "subject": subject_raw,
                "body": text_raw,
                "button_label": btn_label,
                "button_path": btn_path,
                "respect_consent": bool(body.respect_consent),
                "updated_at": now_iso(),
            }
            items[i] = updated
            db.set_setting(conn, TEMPLATES_KEY, items)
            audit(conn, admin_id, "email_template_updated", None, updated["name"])
            return updated
    raise HTTPException(404, "Template not found.")


@router.delete("/email-templates/{tpl_id}")
def delete_email_template(tpl_id: str, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    items = _templates_for_change(conn)
    kept = [t for t in items if t.get("id") != tpl_id]
    if len(kept) == len(items):
        raise HTTPException(404, "Template not found.")
    deleted_name = next((t.get("name", tpl_id) for t in items if t.get("id") == tpl_id), tpl_id)
    db.set_setting(conn, TEMPLATES_KEY, kept)
    audit(conn, admin_id, "email_template_deleted", None, deleted_name)
    return {"ok": True}


@router.post("/email-templates/preview")
def preview_email_template(body: EmailTemplatePreviewBody, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Render the exact branded HTML email using real DB dynamic fields for `user_id` (or sample data)."""
    u = db.user_by_id(conn, body.user_id) if body.user_id else None
    vars_map = _user_merge_vars(conn, u) if u else _sample_merge_vars()
    subject_raw = " ".join((body.subject or "Your subject line").split())
    text_raw = (body.body or "Write your message here…").strip()
    btn_label = body.button_label.strip()
    btn_path = body.button_path.strip()
    full_url = ""
    if btn_label and btn_path and re.fullmatch(r"(https://[^\s]+|/(?!/)[\w\-./?=&#%]*)", btn_path):
        full_url = btn_path if btn_path.startswith("https://") else mailer.app_url() + btn_path
    subj = " ".join(_apply_merge(subject_raw, vars_map).split())
    msg_text = _apply_merge(text_raw, vars_map)
    blocks: list[dict] = list(mailer.email_templates.blocks_from_text(msg_text, None))
    if btn_label and full_url:
        blocks.append({"type": "button", "label": btn_label, "url": full_url, "fallback": False})
    footer = ["Don't want these reminders? Unsubscribe."] if body.respect_consent else None
    html = mailer.render_html(
        subj,
        msg_text,
        button=(btn_label, full_url) if btn_label and full_url else None,
        kind="admin_direct",
        template={"headline": subj, "blocks": blocks},
        footer=footer,
    )
    return {"subject": subj, "html": html, "vars": vars_map}


@router.post("/users/send-email")
def send_direct_email(body: DirectEmailBody, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """Send a direct email to 1..200 selected users via Brevo using the shared email shell & dynamic merge tags."""
    if not mailer.general_configured():
        raise HTTPException(
            503,
            "General emails (Brevo) aren't set up yet. Configure them in Settings -> Email.",
        )
    subject_raw = " ".join(body.subject.split())
    text_raw = body.body.strip()
    if not subject_raw or not text_raw:
        raise HTTPException(400, "Enter both a subject and message.")
    _check_merge_tags(subject_raw + "\n" + text_raw)
    btn_label, _btn_path, full_url = _validate_btn(body.button_label, body.button_path)

    targets = list(dict.fromkeys(body.user_ids))
    # A notice (no reminder consent, no unsubscribe link) is for a few people about their account, never a mailing:
    # a bulk send must go to people who said yes.
    if not body.respect_consent and len(targets) > NOTICE_MAX:
        raise HTTPException(400, f"An account notice goes to at most {NOTICE_MAX} people. For more, send it to "
                                 "people who agreed to reminders.")
    recipients: list[tuple[int, str, dict[str, str]]] = []
    skipped_no_consent = 0
    skipped_missing = 0

    for uid in targets:
        u = db.user_by_id(conn, uid)
        if not u or u["disabled"]:
            skipped_missing += 1
            continue
        said = auto_emails.consent(conn, uid)
        # opted-in mode: only a "yes"; notice mode: anyone who didn't say no. Both need a confirmed address.
        if not u["email_verified"] or (not said if body.respect_consent else said is False):
            skipped_no_consent += 1
            continue
        recipients.append((uid, u["email"], _user_merge_vars(conn, u)))

    sent = 0
    if recipients:
        conn.park()
        for uid, email, vars_map in recipients:
            subj = " ".join(_apply_merge(subject_raw, vars_map).split())
            msg_text = _apply_merge(text_raw, vars_map)
            blocks: list[dict] = list(mailer.email_templates.blocks_from_text(msg_text, None))
            if btn_label and full_url:
                blocks.append({"type": "button", "label": btn_label, "url": full_url, "fallback": False})
            plain = msg_text + (f"\n\n{btn_label}: {full_url}" if btn_label and full_url else "") + "\n"
            try:
                mailer.send_general_email(
                    email,
                    subj,
                    plain,
                    kind="admin_direct",
                    button=(btn_label, full_url) if btn_label and full_url else None,
                    unsubscribe_user=uid if body.respect_consent else None,
                    template={"headline": subj, "blocks": blocks},
                )
                sent += 1
            except Exception as e:  # noqa: BLE001 - keep one bad row from aborting the batch
                errors.record("admin", "direct email", e, user_id=uid)
                skipped_missing += 1

    mode = "opted-in" if body.respect_consent else "notice"
    tpl_tag = f" · tpl={body.template_id}" if body.template_id.strip() else ""
    audit(
        conn,
        admin_id,
        "direct_email_sent",
        targets[0] if len(targets) == 1 else None,
        f"{sent} user{'s' if sent != 1 else ''} · {mode}{tpl_tag} · {subject_raw[:60]}",
    )
    return {
        "sent": sent,
        "skipped_no_consent": skipped_no_consent,
        "skipped_missing": skipped_missing,
        "email_configured": True,
    }


class Announcement(BaseModel):
    text: str = Field(min_length=3, max_length=300)
    link: str = Field(default="", max_length=500)
    days: int = Field(default=7, ge=1, le=60)
    banner: bool = True
    email: bool = False
    subject: str = Field(default="", max_length=150)
    audience: Literal["all", "free", "paid"] = "all"


def _recipients(conn, audience: str) -> list[tuple[int, str, str]]:
    extra = {"free": f"AND NOT {PAID_SQL}", "paid": f"AND {PAID_SQL}"}.get(audience, "")
    out = []
    for r in conn.execute(
        f"""SELECT u.id, u.email, u.name, s.config_json FROM users u JOIN user_settings s ON s.user_id = u.id
            WHERE u.disabled = 0 AND u.email_verified = 1 {extra}"""
    ):
        try:
            on = json.loads(r["config_json"] or "{}").get("schedule", {}).get("email_digest", True)
        except ValueError:
            on = True
        if on:
            out.append((r["id"], r["email"], r["name"]))
    return out


@router.post("/announce")
def announce(body: Announcement, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    link = body.link.strip()
    if link and not re.match(r"^(https?://|/)", link):
        raise HTTPException(400, "The link must start with https:// or /")
    if not (body.banner or body.email):
        raise HTTPException(400, "Choose a banner, an email, or both.")
    if body.banner:
        until = (datetime.now() + timedelta(days=body.days)).isoformat(timespec="seconds")
        db.set_setting(
            conn,
            ANNOUNCE_KEY,
            {
                "text": body.text.strip(),
                "link": link,
                "until": until,
                "audience": body.audience,
                "created_at": now_iso(),
            },
        )
    to = _recipients(conn, body.audience) if body.email else []
    if to:
        subject = " ".join((body.subject.strip() or body.text.strip()[:80]).split())
        full = link if link.startswith("http") else (mailer.app_url() + link if link else "")

        def send_all():
            clean_text = body.text.strip()
            for uid, email, name in to:
                try:
                    blocks: list[dict] = [
                        {"type": "p", "text": f"Hi {name},"},
                        *mailer.email_templates.blocks_from_text(clean_text, None),
                    ]
                    if full:
                        blocks.append({"type": "button", "label": "Open ApplyAlter", "url": full, "fallback": False})
                    template = {"headline": subject, "blocks": blocks}
                    mailer.send_general_email(
                        email,
                        subject,
                        f"Hi {name},\n\n{clean_text}\n\n{full}\n\n"
                        "You get this because emails are on in Settings -> Daily search.\n",
                        kind="announcement",
                        unsubscribe_user=uid,
                        button=("Open ApplyAlter", full) if full else None,
                        template=template,
                    )
                except Exception as e:  # noqa: BLE001
                    errors.record("admin", "announcement email", e)

        threading.Thread(target=send_all, daemon=True, name="announce").start()
    audit(
        conn,
        admin_id,
        "announce",
        None,
        f"{body.audience} banner={body.banner} email={len(to)}: {body.text.strip()[:200]}",
    )
    return {"ok": True, "banner": body.banner, "emails": len(to), "email_configured": mailer.general_configured()}


@router.delete("/announce")
def clear_announcement(admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    db.set_setting(conn, ANNOUNCE_KEY, None)
    audit(conn, admin_id, "announce_removed")
    return {"ok": True}


def current_announcement(conn, plan_code: str) -> dict | None:
    a = db.get_setting(conn, ANNOUNCE_KEY)
    if not a or a.get("until", "") <= now_iso():
        return None
    aud = a.get("audience", "all")
    if (aud == "free" and plan_code != "free") or (aud == "paid" and plan_code == "free"):
        return None
    return {
        "text": a["text"],
        "link": a.get("link") or "",
        "until": a["until"],
        "created_at": a.get("created_at"),
    }
