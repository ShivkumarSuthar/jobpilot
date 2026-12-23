"""Admin Users & Growth: user management, bulk actions, coins, phone rollout, act-as-user, and announcements."""
from __future__ import annotations

import json
import re
import threading
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import account, coins, db, errors, geo, mailer, platform_settings
from ..deps import get_conn, require_admin
from .common import BALANCE_SQL, DOC_KINDS, PAID_SQL, audit, now_iso

router = APIRouter()

ANNOUNCE_KEY = "announcement"


@router.get("/users")
def list_users(
    q: str = "",
    plan: str = "",
    status: str = "",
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
    where, args = ["1 = 1"], {"now": now, "today": today, "month": month}
    if user_id is not None:
        where.append("u.id = :uid")
        args["uid"] = user_id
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
        out.append(d)
    return {"users": out, "total": total, "limit": limit, "offset": offset}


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
