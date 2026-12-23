"""Admin Overview: dashboard snapshot, signup insights, AI referral stats, and setup warnings."""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends

from .. import db, geo, mailer, platform_settings, scheduler
from ..deps import get_conn, require_admin
from ..llm import USD_TO_INR
from .common import DOC_KINDS, PAID_SQL

router = APIRouter()

AI_SIGNUP_DAYS = 30


@router.get("/overview")
def overview(_: int = Depends(require_admin), conn=Depends(get_conn)):
    today, month = db.today(), db.month_start()
    week_ago = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
    u_row = conn.execute(
        f"""SELECT COUNT(*) AS users,
                  SUM(CASE WHEN disabled = 1 THEN 1 ELSE 0 END) AS disabled_users,
                  SUM(CASE WHEN email_verified = 0 THEN 1 ELSE 0 END) AS unverified_users,
                  SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_users_today,
                  SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS new_users_week,
                  SUM(CASE WHEN COALESCE(last_seen_at, created_at) >= ? THEN 1 ELSE 0 END) AS active_week,
                  SUM(CASE WHEN COALESCE(last_seen_at, created_at) >= ? THEN 1 ELSE 0 END) AS active_today,
                  SUM(CASE WHEN {PAID_SQL} THEN 1 ELSE 0 END) AS paying_users
           FROM users u WHERE u.role != 'admin'""",
        (today, week_ago, week_ago, today),
    ).fetchone()
    doc_placeholders = ",".join("?" * len(DOC_KINDS))
    us_row = conn.execute(
        f"""SELECT SUM(CASE WHEN kind = 'run' AND created_at >= ? THEN 1 ELSE 0 END) AS searches_today,
                   SUM(CASE WHEN kind = 'score' AND created_at >= ? THEN 1 ELSE 0 END) AS ai_scores_today,
                   SUM(CASE WHEN kind IN ({doc_placeholders}) AND created_at >= ? THEN 1 ELSE 0 END) AS ai_docs_today,
                   COALESCE(SUM(CASE WHEN billing = 'platform' AND created_at >= ? THEN cost_usd ELSE 0 END), 0) AS cost_today,
                   COALESCE(SUM(CASE WHEN billing = 'platform' THEN cost_usd ELSE 0 END), 0) AS cost_month
            FROM usage WHERE created_at >= ?""",
        (today, today, *DOC_KINDS, today, today, min(today, month)),
    ).fetchone()
    pooled_jobs = conn.execute("SELECT COUNT(*) FROM job_pool").fetchone()[0]
    ai_signups = ai_signup_stats(conn)
    mail = mailer.status(conn=conn)

    return {
        "users": int(u_row["users"] or 0),
        "disabled_users": int(u_row["disabled_users"] or 0),
        "active_today": int(u_row["active_today"] or 0),
        "new_users_today": int(u_row["new_users_today"] or 0),
        "new_users_week": int(u_row["new_users_week"] or 0),
        "active_week": int(u_row["active_week"] or 0),
        "paying_users": int(u_row["paying_users"] or 0),
        "searches_today": int(us_row["searches_today"] or 0),
        "ai_scores_today": int(us_row["ai_scores_today"] or 0),
        "ai_docs_today": int(us_row["ai_docs_today"] or 0),
        "platform_cost_today": round(float(us_row["cost_today"] or 0), 4),
        "platform_cost_month": round(float(us_row["cost_month"] or 0), 4),
        "usd_to_inr": USD_TO_INR,
        "pooled_jobs": int(pooled_jobs or 0),
        "ai_signups": ai_signups,
        "unverified_users": int(u_row["unverified_users"] or 0),
        "email_configured": mailer.auth_configured(),
        "general_email_configured": mailer.general_configured(),
        "email": mail,
        "auto_run": scheduler.status(conn),
        "setup_warnings": setup_warnings(conn, mail=mail),
    }


def ai_signup_stats(conn, days: int = AI_SIGNUP_DAYS) -> dict:
    """Sign-ups that came from an AI answer (ChatGPT, Perplexity...) in the last `days`."""
    since = (datetime.now() - timedelta(days=days)).isoformat(timespec="seconds")
    total = conn.execute("SELECT COUNT(*) FROM users WHERE created_at >= ? AND role != 'admin'", (since,)).fetchone()[0]
    by_source = conn.execute(
        """SELECT ai_source AS source, COUNT(*) AS n FROM users WHERE created_at >= ? AND ai_source IS NOT NULL
           GROUP BY ai_source ORDER BY n DESC, ai_source""",
        (since,),
    ).fetchall()
    by_landing = conn.execute(
        """SELECT COALESCE(ai_landing, '') AS path, COUNT(*) AS n FROM users WHERE created_at >= ? AND ai_source IS NOT NULL
           GROUP BY COALESCE(ai_landing, '') ORDER BY n DESC, path LIMIT 8""",
        (since,),
    ).fetchall()
    ai = sum(int(r["n"]) for r in by_source)
    return {
        "days": days,
        "total": ai,
        "all_signups": int(total or 0),
        "by_source": [{"source": r["source"], "n": int(r["n"])} for r in by_source],
        "by_landing": [{"path": r["path"] or "(unknown)", "n": int(r["n"])} for r in by_landing],
    }


def _counts(conn, expr: str, since: str, where: str = "", limit: int = 10) -> list[dict]:
    rows = conn.execute(
        f"""SELECT {expr} AS k, COUNT(*) AS n FROM users
            WHERE created_at >= ? AND role != 'admin' {where}
            GROUP BY {expr} ORDER BY n DESC, k LIMIT {int(limit)}""",
        (since,),
    ).fetchall()
    return [{"key": r["k"] or "(unknown)", "n": int(r["n"])} for r in rows]


@router.get("/signup-insights")
def signup_insights(days: int = 30, _: int = Depends(require_admin), conn=Depends(get_conn)):
    """Where the last `days` of sign-ups are and how they found us. Admins are left out."""
    days = max(1, min(int(days), 365))
    since = (datetime.now() - timedelta(days=days)).isoformat(timespec="seconds")
    total = conn.execute("SELECT COUNT(*) FROM users WHERE created_at >= ? AND role != 'admin'", (since,)).fetchone()[0]
    located = "AND signup_country IS NOT NULL"
    return {
        "days": days,
        "total": int(total or 0),
        "located": conn.execute(
            f"SELECT COUNT(*) FROM users WHERE created_at >= ? AND role != 'admin' {located}", (since,)
        ).fetchone()[0],
        "geo_ready": geo.available(),
        "attribution": geo.ATTRIBUTION,
        "by_state": _counts(conn, "signup_region", since, "AND signup_country = 'IN'"),
        "by_city": _counts(conn, "signup_city", since, located),
        "by_country": _counts(conn, "signup_country", since, located),
        "by_source": _counts(conn, "COALESCE(signup_source, ai_source)", since),
        "by_medium": _counts(conn, "signup_medium", since, "AND signup_medium IS NOT NULL"),
        "by_campaign": _counts(conn, "signup_campaign", since, "AND signup_campaign IS NOT NULL"),
        "by_landing": _counts(
            conn,
            "COALESCE(signup_landing, ai_landing)",
            since,
            "AND COALESCE(signup_landing, ai_landing) IS NOT NULL",
            limit=8,
        ),
    }


def setup_warnings(conn, mail: dict | None = None) -> list[str]:
    """Things that make a public, paid site unsafe or unapprovable. Shown on Overview and System."""
    s = platform_settings.settings(conn)
    keys = platform_settings.keys(conn)
    public = mailer.is_public_deployment()
    out = []
    has_platform_ai = bool(keys.get("anthropic_key") or keys.get("gemini_key"))
    if public and not mailer.auth_configured():
        out.append(
            "Account emails (Resend) are not set up. New users can't confirm their email, so they get no AI, "
            "and nobody can reset a password. Add the Resend API key and the no-reply sender under System -> Settings."
        )
    if public and not mailer.general_configured():
        out.append(
            "General emails (Brevo) are not set up: daily job emails, spark reminders and announcements are "
            "not sent. Add the Brevo API key and the general sender under System -> Settings."
        )
    if not public and has_platform_ai and s["billing_enabled"]:
        out.append(
            "The site address under System -> Settings is not an https:// address: email links point to "
            f"{mailer.app_url()} and login cookies aren't marked secure."
        )
    if public and not s["require_email_verification"] and has_platform_ai:
        out.append("Email verification is off: anyone can sign up many accounts and spend your platform AI key.")
    mail = mail if mail is not None else mailer.status(conn=conn)
    for ch, provider in (("auth", "Resend"), ("general", "Brevo")):
        lim, used = mail[ch]["limit"], mail[ch]["sent_today"]
        if lim and used >= 0.8 * lim:
            out.append(
                f"{provider} has sent {used} of its {lim} emails today. "
                + (
                    "Account emails over the limit are refused by Resend: raise the plan, then the limit "
                    "under System -> Settings."
                    if ch == "auth"
                    else "The rest wait in the queue until tomorrow; raise the Brevo plan and the limit to send more."
                )
            )
    if has_platform_ai and not int(s.get("platform_daily_budget_usd") or 0):
        out.append(
            "No daily AI budget for the whole site. Set one under System -> Settings, and a spend limit "
            "in your AI provider's console."
        )
    cheap = "claude-haiku-5-5"
    if has_platform_ai and s["ai_provider"] == "claude":
        pricey = [
            label
            for key, label in (("scoring_model", "scoring"), ("writing_model", "resumes and letters"))
            if s.get(key) != cheap
        ]
        if pricey:
            out.append(
                f"The AI model for {' and '.join(pricey)} is not Haiku 5.5. Spark prices assume Haiku; other "
                "models cost 20-40x more per call. Change it under System -> Settings -> AI & Job APIs."
            )
    for pid, name in (("google", "Google"), ("github", "GitHub"), ("linkedin", "LinkedIn")):
        if bool(keys.get(f"{pid}_client_id")) != bool(keys.get(f"{pid}_client_secret")):
            out.append(f"Login with {name}: enter both the client ID and the client secret, or the button stays hidden.")
    if s["billing_enabled"]:
        if not has_platform_ai:
            out.append("Payments are on but there is no platform AI key: paying users would get no AI.")
        if not keys.get("razorpay_webhook_secret"):
            out.append(
                "Payments are on but the Razorpay webhook secret is not set (System -> Settings -> Payments): a user who "
                "closes the tab right after paying won't get their sparks."
            )
        missing = [
            label
            for key, label in (
                ("operator_name", "business name"),
                ("contact_email", "contact email"),
                ("operator_address", "address"),
                ("operator_phone", "phone"),
            )
            if not str(s.get(key) or "").strip()
        ]
        if missing:
            out.append(
                "Payments are on but the Contact page is missing your "
                + ", ".join(missing)
                + ". Razorpay requires these details."
            )
    return out
