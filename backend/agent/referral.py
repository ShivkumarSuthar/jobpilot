"""Invite a friend: every user has a link (applyalter.in/?ref=CODE). A friend who signs up through it and verifies
their account (the same phone or email check that unlocks the welcome sparks) gives both of them
`referral_coins` sparks, once. One user earns at most `referral_max_month` invite bonuses a month, and the admin
can turn invites off (Admin -> Sparks; settings live in coins.REFERRAL_DEFAULTS).

Why the bonus waits for verification: a sign-up alone costs nothing to fake, a verified mobile number does (one
number per account), so the bonus can't be farmed with throwaway accounts.

The browser keeps the code from the link (frontend lib/referral.ts) and posts it once after sign-up to
POST /api/auth/referral; the bonus itself is checked on every /api/auth/me while it is still due (api._me)."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import account, coins, db, mailer, notify
from .deps import current_user, get_conn

router = APIRouter()

# Letters and digits that can't be misread when typed from a screenshot (no 0/O, 1/I/L).
_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LEN = 7
# A code only counts for an account made in the last two days (an old user can't claim a friend's link later).
CLAIM_MAX_AGE = timedelta(days=2)


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def code_for(conn, uid: int) -> str:
    """This user's invite code, made the first time it is asked for."""
    row = conn.execute("SELECT referral_code FROM users WHERE id = ?", (uid,)).fetchone()
    if row and row["referral_code"]:
        return row["referral_code"]
    for _ in range(20):
        code = "".join(secrets.choice(_ALPHABET) for _ in range(CODE_LEN))
        if conn.execute("SELECT 1 FROM users WHERE referral_code = ?", (code,)).fetchone():
            continue
        conn.execute("UPDATE users SET referral_code = ? WHERE id = ? AND referral_code IS NULL", (code, uid))
        conn.commit()
        got = conn.execute("SELECT referral_code FROM users WHERE id = ?", (uid,)).fetchone()
        return got["referral_code"]  # another request may have set one first: that one wins
    raise RuntimeError("Could not make a unique invite code")


def link_for(code: str) -> str:
    return f"{mailer.app_url().rstrip('/')}/?ref={code}"


def _verified(conn, user) -> bool:
    """The account passed the real check, not a grace period: a verified number in phone mode, else a confirmed
    email. Admin accounts never count as invited friends."""
    if user["role"] == "admin":
        return False
    if account.gate(conn, user) is not None:
        return False
    return bool(user["phone_verified"]) if account.phone_mode(conn) else bool(user["email_verified"])


def _month_start() -> str:
    d = datetime.now()
    return d.replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat(timespec="seconds")


def claim(conn, uid: int, code: str) -> dict:
    """Link a new account to the friend whose code it signed up with. Kept once; never one's own code."""
    cfg = coins.config(conn)
    if not cfg["referral_enabled"]:
        return {"saved": False, "reason": "off"}
    code = (code or "").strip().upper()
    u = conn.execute("SELECT id, created_at, referred_by, referral_code FROM users WHERE id = ?", (uid,)).fetchone()
    if not u or u["referred_by"]:
        return {"saved": False, "reason": "already"}
    try:
        created = datetime.fromisoformat(str(u["created_at"])).replace(tzinfo=None)
    except (TypeError, ValueError):
        created = None
    if not created or datetime.now() - created > CLAIM_MAX_AGE:
        return {"saved": False, "reason": "old_account"}
    ref = conn.execute("SELECT id, disabled FROM users WHERE referral_code = ?", (code,)).fetchone()
    if not ref or ref["id"] == uid or ref["disabled"]:
        return {"saved": False, "reason": "unknown_code"}
    conn.execute("UPDATE users SET referred_by = ? WHERE id = ? AND referred_by IS NULL", (ref["id"], uid))
    conn.commit()
    maybe_reward(conn, uid)
    return {"saved": True}


def maybe_reward(conn, uid: int) -> int:
    """Give both people the invite bonus if it is due now (friend verified, not given yet, inviter under the
    monthly limit). Sparks given to the friend (0 when nothing happened). Safe to call on every /me."""
    u = db.user_by_id(conn, uid)
    if not u:
        return 0
    row = conn.execute("SELECT referred_by, referral_rewarded_at FROM users WHERE id = ?", (uid,)).fetchone()
    if not row or not row["referred_by"] or row["referral_rewarded_at"]:
        return 0
    cfg = coins.config(conn)
    if not cfg["referral_enabled"] or not _verified(conn, u):
        return 0
    if coins.was_deleted_before(conn, uid):
        # This email or number had an account that was deleted: signing up again is not a new friend. Marked so
        # it isn't checked on every /me.
        conn.execute("UPDATE users SET referral_rewarded_at = ? WHERE id = ? AND referral_rewarded_at IS NULL",
                     (_now(), uid))
        conn.commit()
        return 0
    inviter = db.user_by_id(conn, row["referred_by"])
    # Mark first, so two requests at once can't both pay (only the one that changes the row goes on).
    cur = conn.execute("UPDATE users SET referral_rewarded_at = ? WHERE id = ? AND referral_rewarded_at IS NULL",
                       (_now(), uid))
    conn.commit()
    if not cur.rowcount:
        return 0
    n = cfg["referral_coins"]
    days = cfg["signup_days"]  # same validity as the welcome sparks
    friend = (u["name"] or "").split(" ")[0] or "a friend"
    inviter_name = ((inviter["name"] if inviter else "") or "").split(" ")[0] or "a friend"
    coins.grant(conn, uid, n, "referral", days=days, note=f"Joined with {inviter_name}'s invite")
    if inviter and not inviter["disabled"]:
        cap = cfg["referral_max_month"]
        # Count and pay under the inviter's lock (this process and the database), so two friends verifying at the
        # same moment can't both slip under the monthly limit. Counted from the inviter's own invite lots: a
        # friend's mark is set before this point, so it can't tell who was paid.
        with coins._lock(inviter["id"]):
            coins._db_lock(conn, inviter["id"])
            earned = conn.execute(
                "SELECT COUNT(*) FROM coin_lots WHERE user_id = ? AND source = 'referral' AND created_at >= ? "
                "AND note LIKE '%joined with your invite'", (inviter["id"], _month_start())).fetchone()[0]
            paid = not cap or earned < cap
            if paid:
                coins.grant(conn, inviter["id"], n, "referral", days=days, note=f"{friend} joined with your invite")
            else:
                conn.commit()  # ends the lock
        if paid:
            notify.push(conn, inviter["id"], "referral", f"referral:{uid}",
                        f"{friend} joined with your invite: +{coins.unit(n)}",
                        "Thanks for sharing ApplyAlter. Invite more friends from your Account page.", "/account#invite")
        else:
            notify.push(conn, inviter["id"], "referral", f"referral:{uid}",
                        f"{friend} joined with your invite",
                        f"You've reached this month's limit of {cap} invite bonuses, so this one had no sparks. "
                        "The limit resets on the 1st.", "/account#invite")
    return n


def status(conn, uid: int) -> dict:
    cfg = coins.config(conn)
    out = {"enabled": bool(cfg["referral_enabled"]), "coins": cfg["referral_coins"],
           "max_month": cfg["referral_max_month"]}
    if not out["enabled"]:
        return out
    code = code_for(conn, uid)
    joined = conn.execute("SELECT COUNT(*) FROM users WHERE referred_by = ?", (uid,)).fetchone()[0]
    rewarded = conn.execute("SELECT COUNT(*) FROM users WHERE referred_by = ? AND referral_rewarded_at IS NOT NULL",
                            (uid,)).fetchone()[0]
    earned = conn.execute("SELECT COALESCE(SUM(coins), 0) FROM coin_lots WHERE user_id = ? AND source = 'referral' "
                          "AND note LIKE '%joined with your invite'", (uid,)).fetchone()[0]
    return {**out, "code": code, "link": link_for(code), "joined": int(joined), "verified": int(rewarded),
            "earned": int(earned)}


@router.get("/api/referral")
def get_referral(uid: int = Depends(current_user), conn=Depends(get_conn)):
    """This user's invite link and how it's going (friends joined, verified, sparks earned)."""
    return status(conn, uid)


class ClaimBody(BaseModel):
    code: str = Field(min_length=4, max_length=20)


@router.post("/api/auth/referral")  # under /api/auth/: allowed before the phone check, like first-touch
def post_claim(body: ClaimBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    """The code from the invite link this browser arrived with, sent once after sign-up."""
    if not body.code.strip().isalnum():
        raise HTTPException(400, "That invite code isn't valid.")
    return claim(conn, uid, body.code)
