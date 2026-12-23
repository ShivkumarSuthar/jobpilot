"""Admin Revenue & Pricing: payments, refunds, P&L, expenses, and spark pricing."""
from __future__ import annotations

import json
import re
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import claude_bill, coins
from ..deps import get_conn, require_admin
from ..llm import USD_TO_INR
from .common import PAID_STATUSES, RAZORPAY_FEE, audit, now_iso

router = APIRouter()


@router.get("/payments")
def list_payments(
    status: str = "",
    q: str = "",
    pack: str = "",
    days: int = 0,
    _: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    month = datetime.now().strftime("%Y-%m-01")
    clauses, args = ["1 = 1"], []
    if status in ("paid", "created", "refunded", "partially_refunded"):
        clauses.append("p.status = ?")
        args.append(status)
    if pack.strip():
        clauses.append("p.item = ?")
        args.append(pack.strip())
    if days > 0:
        since = (datetime.now() - timedelta(days=min(365, days) - 1)).strftime("%Y-%m-%d")
        clauses.append("COALESCE(p.paid_at, p.created_at) >= ?")
        args.append(since)
    if q.strip():
        like = f"%{q.strip()}%"
        clauses.append(
            "(u.email ILIKE ? OR p.order_id ILIKE ? OR COALESCE(p.payment_id, '') ILIKE ? OR COALESCE(p.item, '') ILIKE ?)"
        )
        args.extend([like, like, like, like])
    where = "WHERE " + " AND ".join(clauses)
    rows = conn.execute(
        f"""SELECT p.order_id, p.payment_id, p.amount_paise, p.coins, p.status, p.created_at, p.paid_at, p.item,
                   u.email, p.user_id, p.refunded_paise, p.refunded_at
            FROM payments p LEFT JOIN users u ON u.id = p.user_id {where}
            ORDER BY COALESCE(p.paid_at, p.created_at) DESC LIMIT 200""",
        args,
    ).fetchall()
    total = conn.execute(
        "SELECT COALESCE(SUM(amount_paise), 0) FROM payments WHERE status IN ('paid', 'partially_refunded') AND paid_at >= ?",
        (month,),
    ).fetchone()[0]
    payers = conn.execute(
        "SELECT COUNT(DISTINCT user_id) FROM payments WHERE status IN ('paid', 'partially_refunded')"
    ).fetchone()[0]
    return {"payments": [dict(r) for r in rows], "revenue_month_paise": total, "paying_users": payers}


@router.post("/payments/{order_id}/refunded")
def mark_refunded(order_id: str, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    from .. import billing

    row = conn.execute("SELECT user_id, status FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Payment not found")
    if row["status"] not in ("paid", "partially_refunded"):
        raise HTTPException(400, f"This payment is {row['status']}, not paid.")
    billing._refund(conn, order_id, full=True)
    audit(conn, admin_id, "refund_recorded", row["user_id"], order_id)
    return {"ok": True}


def _month_bounds(month: str) -> tuple[str, str]:
    clean = (month or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}", clean):
        y, m = int(clean[:4]), int(clean[5:7])
        if 1 <= m <= 12:
            ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
            return f"{y:04d}-{m:02d}-01", f"{ny:04d}-{nm:02d}-01"
    cur = datetime.now()
    ny, nm = (cur.year + 1, 1) if cur.month == 12 else (cur.year, cur.month + 1)
    return cur.strftime("%Y-%m-01"), f"{ny:04d}-{nm:02d}-01"


@router.get("/revenue")
def revenue(days: int = 30, month: str = "", _: int = Depends(require_admin), conn=Depends(get_conn)):
    days = max(7, min(90, days))
    m_start, m_end = _month_bounds(month)
    now = now_iso()

    def one(q, *a):
        return conn.execute(q, a).fetchone()[0] or 0

    paid_month = (
        one(
            "SELECT SUM(amount_paise) FROM payments WHERE status IN ('paid', 'partially_refunded', 'refunded') "
            "AND paid_at >= ? AND paid_at < ?",
            m_start,
            m_end,
        )
        / 100
    )
    refunded_month = (
        one(
            "SELECT SUM(refunded_paise) FROM payments WHERE refunded_at >= ? AND refunded_at < ?",
            m_start,
            m_end,
        )
        / 100
    )
    fees = round(paid_month * RAZORPAY_FEE, 2)
    ai_usd = one(
        "SELECT SUM(cost_usd) FROM usage WHERE billing = 'platform' AND created_at >= ? AND created_at < ?",
        m_start,
        m_end,
    )
    ai_inr = round(ai_usd * USD_TO_INR, 2)
    other_inr = one("SELECT SUM(amount_paise) FROM expenses WHERE spent_on >= ? AND spent_on < ?", m_start, m_end) / 100
    by_item = [
        dict(r)
        for r in conn.execute(
            "SELECT COALESCE(item, 'month') AS item, COUNT(*) AS sold, SUM(amount_paise) / 100.0 AS revenue "
            "FROM payments WHERE status IN ('paid', 'partially_refunded', 'refunded') AND paid_at >= ? AND paid_at < ? "
            "GROUP BY COALESCE(item, 'month') ORDER BY revenue DESC",
            (m_start, m_end),
        )
    ]
    packs = coins.config(conn)["packs"]
    for r in by_item:
        pack = packs.get(r["item"])
        r["kind"] = "coins"
        r["name"] = (
            f"{pack.name} ({coins.unit(pack.coins)})"
            if pack
            else "Custom amount"
            if r["item"] == "custom"
            else str(r["item"])
        )
    users_total = one("SELECT COUNT(*) FROM users WHERE role != 'admin'")
    paying_ever = one("SELECT COUNT(DISTINCT user_id) FROM payments WHERE status IN ('paid', 'partially_refunded')")
    renewing = one(
        "SELECT COUNT(*) FROM (SELECT user_id FROM payments WHERE status IN ('paid', 'partially_refunded') "
        "GROUP BY user_id HAVING COUNT(*) >= 2) AS t"
    )
    payers_month = one(
        "SELECT COUNT(DISTINCT user_id) FROM payments WHERE status IN ('paid', 'partially_refunded') "
        "AND paid_at >= ? AND paid_at < ?",
        m_start,
        m_end,
    )
    new_payers_month = one(
        "SELECT COUNT(*) FROM (SELECT user_id, MIN(paid_at) AS first FROM payments WHERE status "
        f"IN {PAID_STATUSES} AND user_id IS NOT NULL GROUP BY user_id) AS t "
        "WHERE first >= ? AND first < ?",
        m_start,
        m_end,
    )
    coins_out = one(
        "SELECT SUM(remaining) FROM coin_lots WHERE source = 'purchase' AND remaining > 0 AND expires_at > ?",
        now,
    )
    coins_spent_month = one(
        "SELECT -SUM(delta) FROM coin_ledger WHERE delta < 0 AND refunded = 0 AND kind NOT IN "
        "('revoked', 'admin_deduct') AND created_at >= ? AND created_at < ?",
        m_start,
        m_end,
    )
    start = (datetime.now() - timedelta(days=days - 1)).strftime("%Y-%m-%d")
    rev = dict(
        conn.execute(
            "SELECT substr(paid_at, 1, 10), SUM(amount_paise) / 100.0 FROM payments WHERE status IN "
            "('paid', 'partially_refunded') AND paid_at >= ? GROUP BY 1",
            (start,),
        ).fetchall()
    )
    cost = dict(
        conn.execute(
            "SELECT substr(created_at, 1, 10), SUM(cost_usd) FROM usage WHERE billing = 'platform' "
            "AND created_at >= ? GROUP BY 1",
            (start,),
        ).fetchall()
    )
    signups = dict(
        conn.execute(
            "SELECT substr(created_at, 1, 10), COUNT(*) FROM users WHERE created_at >= ? "
            "AND role != 'admin' GROUP BY 1",
            (start,),
        ).fetchall()
    )
    series = []
    for i in range(days):
        d = (datetime.now() - timedelta(days=days - 1 - i)).strftime("%Y-%m-%d")
        series.append(
            {
                "day": d,
                "revenue": round(rev.get(d, 0) or 0, 2),
                "ai_cost": round((cost.get(d, 0) or 0) * USD_TO_INR, 2),
                "signups": signups.get(d, 0),
            }
        )
    return {
        "month": {
            "sales": round(paid_month, 2),
            "refunds": round(refunded_month, 2),
            "razorpay_fees": fees,
            "ai_cost": ai_inr,
            "expenses": round(other_inr, 2),
            "profit": round(paid_month - refunded_month - fees - ai_inr - other_inr, 2),
            "payers": payers_month,
            "new_payers": new_payers_month,
            "arpu": round(paid_month / payers_month, 2) if payers_month else 0,
        },
        "by_item": by_item,
        "coins_outstanding": int(coins_out),
        "coins_spent_month": int(coins_spent_month),
        "users": users_total,
        "paying_ever": paying_ever,
        "conversion_pct": round(100 * paying_ever / users_total, 1) if users_total else 0,
        "renewal_pct": round(100 * renewing / paying_ever, 1) if paying_ever else 0,
        "usd_to_inr": USD_TO_INR,
        "series": series,
        "note": "Sales include GST if your prices do. Other costs (domain, email, marketing...) count once you add "
        "them under Expenses.",
    }


class ExpenseAdd(BaseModel):
    spent_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    category: str = Field(min_length=1, max_length=60)
    note: str = Field(default="", max_length=200)
    amount: float = Field(gt=0, le=10_000_000)


@router.get("/expenses")
def expenses_list(month: str | None = None, _: int = Depends(require_admin), conn=Depends(get_conn)):
    month = month or datetime.now().strftime("%Y-%m")
    try:
        datetime.strptime(month, "%Y-%m")
    except ValueError as e:
        raise HTTPException(400, "month must look like 2026-12") from e
    rows = conn.execute(
        "SELECT id, spent_on, category, note, amount_paise, created_at FROM expenses WHERE spent_on LIKE ? "
        "ORDER BY spent_on DESC, id DESC",
        (f"{month}-%",),
    ).fetchall()
    items = [
        {
            "id": r["id"],
            "spent_on": r["spent_on"],
            "category": r["category"],
            "note": r["note"],
            "amount": r["amount_paise"] / 100,
            "created_at": r["created_at"],
        }
        for r in rows
    ]
    by_category: dict[str, float] = {}
    for e in items:
        by_category[e["category"]] = round(by_category.get(e["category"], 0) + e["amount"], 2)
    used = [
        r[0]
        for r in conn.execute(
            "SELECT category FROM expenses GROUP BY category ORDER BY COUNT(*) DESC, category LIMIT 30"
        ).fetchall()
    ]
    return {
        "month": month,
        "expenses": items,
        "total": round(sum(e["amount"] for e in items), 2),
        "by_category": by_category,
        "categories": used,
    }


@router.post("/expenses")
def expenses_add(body: ExpenseAdd, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        datetime.strptime(body.spent_on, "%Y-%m-%d")
    except ValueError as e:
        raise HTTPException(400, "Not a real date") from e
    paise = round(body.amount * 100)
    category = " ".join(body.category.split())
    if not category:
        raise HTTPException(422, "Enter a category")
    row = conn.execute(
        "INSERT INTO expenses (spent_on, category, note, amount_paise, created_by, created_at) "
        "VALUES (?,?,?,?,?,?) RETURNING id",
        (body.spent_on, category, body.note.strip(), paise, admin_id, now_iso()),
    ).fetchone()
    conn.commit()
    audit(conn, admin_id, "expense_add", None, f"{body.spent_on} {category} Rs {paise / 100:g} {body.note.strip()}"[:200])
    return {"id": row["id"], "spent_on": body.spent_on, "category": category, "note": body.note.strip(), "amount": paise / 100}


@router.delete("/expenses/{expense_id}")
def expenses_delete(expense_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    row = conn.execute("SELECT spent_on, category, amount_paise FROM expenses WHERE id = ?", (expense_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Expense not found")
    conn.execute("DELETE FROM expenses WHERE id = ?", (expense_id,))
    conn.commit()
    audit(conn, admin_id, "expense_delete", None, f"{row['spent_on']} {row['category']} Rs {row['amount_paise'] / 100:g}")
    return {"ok": True}


def _coin_config(conn) -> dict:
    cfg = coins.config(conn)
    return {
        "rates": [
            {"kind": k, "label": coins.LABELS[k], "coins": v, "default": coins.DEFAULT_RATES[k]}
            for k, v in cfg["rates"].items()
        ],
        "packs": [
            {
                "code": p.code,
                "name": p.name,
                "price_inr": p.price_inr,
                "coins": p.coins,
                "default_price_inr": coins.DEFAULT_PACKS[p.code].price_inr,
                "default_coins": coins.DEFAULT_PACKS[p.code].coins,
            }
            for p in cfg["packs"].values()
        ],
        "signup_coins": cfg["signup_coins"],
        "signup_days": cfg["signup_days"],
        "purchase_days": cfg["purchase_days"],
        **{k: cfg[k] for k in coins.EXTRA_DEFAULTS},
        "defaults": {
            "signup_coins": coins.DEFAULT_SIGNUP_COINS,
            "signup_days": coins.DEFAULT_SIGNUP_DAYS,
            "purchase_days": coins.DEFAULT_PURCHASE_DAYS,
            **coins.EXTRA_DEFAULTS,
        },
        "economics": coins.economics(conn, factor=claude_bill.factor(conn)),
    }


@router.get("/coins")
def get_coin_config(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return _coin_config(conn)


@router.put("/coins")
def put_coin_config(patch: dict, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    try:
        coins.save_config(conn, patch)
    except coins.CoinError as e:
        raise HTTPException(400, str(e)) from e
    audit(conn, admin_id, "coins", None, json.dumps(patch)[:500])
    return _coin_config(conn)
