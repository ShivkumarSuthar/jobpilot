"""Shared helpers and constants for the modular Admin API routers."""
from __future__ import annotations

from datetime import datetime

from .. import db

RAZORPAY_FEE = 0.0236  # 2% + 18% GST on the fee, per payment (Razorpay standard pricing)

DOC_KINDS = (
    "kit",
    "resume",
    "cover_letter",
    "email",
    "linkedin_note",
    "resume_review",
    "resume_bullet",
    "resume_summary",
    "resume_import",
    "social_post",
    "interview_prep",
    "mock_interview",
    "resume_update",
)

# Paying = a payment that wasn't fully refunded.
PAID_STATUSES = "('paid', 'partially_refunded')"
PAID_SQL = f"EXISTS (SELECT 1 FROM payments p WHERE p.user_id = u.id AND p.status IN {PAID_STATUSES})"
BALANCE_SQL = """(SELECT COALESCE(SUM(l.remaining), 0) FROM coin_lots l WHERE l.user_id = u.id AND l.remaining > 0
                  AND l.expires_at > :now)"""


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def audit(conn, admin_id: int | None, action: str, target: int | None = None, detail: str = "") -> None:
    """Record what an admin did. Never raises: the action itself already happened."""
    try:
        admin = db.user_by_id(conn, admin_id) if admin_id else None
        tgt = db.user_by_id(conn, target) if target else None
        conn.execute(
            "INSERT INTO admin_audit (admin_id, admin_email, action, target_user, target_email, detail, "
            "created_at) VALUES (?,?,?,?,?,?,?)",
            (
                admin_id,
                admin["email"] if admin else None,
                action,
                target,
                tgt["email"] if tgt else None,
                detail[:500],
                now_iso(),
            ),
        )
        conn.commit()
    except Exception:  # noqa: BLE001
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
