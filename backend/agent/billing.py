"""Paid plan: a Pro pass for N days (default 30), paid once through Razorpay (UPI, cards, netbanking).

Why a pass and not a subscription: in India most people pay by UPI, and one-time UPI payments are simple and
trusted; nothing renews or is charged again without the user choosing to. Pro raises the daily limits.

Flow (Razorpay Standard Checkout):
  1. create_order()  -> our server asks Razorpay for an order (amount fixed here, never taken from the browser)
  2. the browser opens Razorpay Checkout; the user pays
  3. verify_payment() checks Razorpay's signature HMAC(order_id|payment_id, key_secret) and activates Pro
  4. the webhook (order.paid / payment.captured, signed with the webhook secret) activates it too, so closing
     the tab right after paying still works. Activation is idempotent: a payment extends Pro once.
"""
from __future__ import annotations

import hashlib
import hmac
from datetime import datetime, timedelta

import requests

from . import db

RAZORPAY_ORDERS = "https://api.razorpay.com/v1/orders"


class BillingError(Exception):
    pass


def keys(platform_keys: dict) -> tuple[str, str]:
    return (platform_keys.get("razorpay_key_id") or "").strip(), (platform_keys.get("razorpay_key_secret") or "").strip()


def enabled(settings: dict, platform_keys: dict) -> bool:
    return bool(settings.get("billing_enabled")) and all(keys(platform_keys))


def pro_until(conn, uid: int) -> datetime | None:
    row = conn.execute("SELECT pro_until FROM users WHERE id = ?", (uid,)).fetchone()
    try:
        return datetime.fromisoformat(row["pro_until"]) if row and row["pro_until"] else None
    except ValueError:
        return None


def is_pro(conn, uid: int, now: datetime | None = None) -> bool:
    until = pro_until(conn, uid)
    return bool(until and until > (now or datetime.now()))


def extend_pro(conn, uid: int, days: int, now: datetime | None = None) -> datetime:
    """Add days to Pro: from today, or from the current end date if Pro is still running."""
    now = now or datetime.now()
    start = max(now, pro_until(conn, uid) or now)
    until = start + timedelta(days=days)
    conn.execute("UPDATE users SET pro_until = ? WHERE id = ?", (until.isoformat(timespec="seconds"), uid))
    conn.commit()
    return until


def create_order(conn, uid: int, settings: dict, platform_keys: dict) -> dict:
    key_id, secret = keys(platform_keys)
    amount = int(settings.get("pro_price_inr") or 0) * 100  # paise
    days = int(settings.get("pro_days") or 30)
    if amount < 100:
        raise BillingError("The price isn't set up yet.")
    receipt = f"u{uid}-{datetime.now():%Y%m%d%H%M%S}"
    try:
        r = requests.post(RAZORPAY_ORDERS, auth=(key_id, secret), timeout=20,
                          json={"amount": amount, "currency": "INR", "receipt": receipt,
                                "notes": {"user_id": str(uid), "days": str(days)}})
    except requests.RequestException as e:
        raise BillingError("The payment service isn't reachable. Try again in a minute.") from e
    if r.status_code != 200:
        raise BillingError(f"The payment service refused the order ({r.status_code}). Please contact support.")
    order = r.json()
    conn.execute(
        """INSERT INTO payments (user_id, order_id, amount_paise, days, status, created_at)
           VALUES (?,?,?,?, 'created', ?)""",
        (uid, order["id"], amount, days, datetime.now().isoformat(timespec="seconds")))
    conn.commit()
    return {"order_id": order["id"], "amount": amount, "currency": "INR", "key_id": key_id, "days": days}


def _sign(secret: str, message: str) -> str:
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def _activate(conn, order_id: str, payment_id: str) -> dict | None:
    """Mark an order paid and extend Pro, once. Returns the payment row, or None for an unknown order."""
    row = conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        return None
    if row["status"] != "paid":
        cur = conn.execute(
            "UPDATE payments SET status = 'paid', payment_id = ?, paid_at = ? WHERE order_id = ? AND status != 'paid'",
            (payment_id, datetime.now().isoformat(timespec="seconds"), order_id))
        conn.commit()
        if cur.rowcount:  # this call won the race: extend exactly once
            extend_pro(conn, row["user_id"], row["days"])
    return dict(conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone())


def verify_payment(conn, uid: int, platform_keys: dict, order_id: str, payment_id: str, signature: str) -> dict:
    _, secret = keys(platform_keys)
    row = conn.execute("SELECT user_id FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row or row["user_id"] != uid:
        raise BillingError("Unknown order.")
    if not secret or not hmac.compare_digest(_sign(secret, f"{order_id}|{payment_id}"), signature or ""):
        raise BillingError("Payment could not be verified. If money was taken, it is refunded automatically "
                           "by Razorpay, or contact support.")
    return _activate(conn, order_id, payment_id)


def _refund(conn, order_id: str, full: bool) -> dict | None:
    """A refund for one of our orders. A full refund takes that pass's days back off Pro, once.
    A partial refund is only recorded: the admin decides (it is usually a goodwill gesture)."""
    row = conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        return None
    if not full:
        conn.execute("UPDATE payments SET status = 'partially_refunded' WHERE order_id = ? AND status = 'paid'",
                     (order_id,))
        conn.commit()
    else:
        cur = conn.execute("UPDATE payments SET status = 'refunded' WHERE order_id = ? AND status IN "
                           "('paid', 'partially_refunded')", (order_id,))
        conn.commit()
        if cur.rowcount:  # first time we see this refund: take the days back exactly once
            now = datetime.now()
            until = pro_until(conn, row["user_id"])
            if until:
                new_until = max(now, until - timedelta(days=row["days"]))
                conn.execute("UPDATE users SET pro_until = ? WHERE id = ?",
                             (new_until.isoformat(timespec="seconds"), row["user_id"]))
                conn.commit()
    return dict(conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone())


def webhook(conn, body: bytes, signature: str, webhook_secret: str) -> bool:
    """Razorpay webhook. order.paid / payment.captured activate Pro; refund.processed (also sent for
    auto-refunds) takes it back after a full refund. True when it changed or confirmed one of our payments."""
    import json

    if not webhook_secret or not hmac.compare_digest(
            hmac.new(webhook_secret.encode(), body, hashlib.sha256).hexdigest(), signature or ""):
        raise BillingError("bad signature")
    event = json.loads(body or b"{}")
    pay = (((event.get("payload") or {}).get("payment") or {}).get("entity")) or {}
    if not pay.get("order_id"):
        return False
    kind = event.get("event")
    if kind in ("order.paid", "payment.captured"):
        return _activate(conn, pay["order_id"], pay.get("id") or "") is not None
    if kind == "refund.processed":
        amount, refunded = int(pay.get("amount") or 0), int(pay.get("amount_refunded") or 0)
        full = pay.get("status") == "refunded" or (amount > 0 and refunded >= amount)
        return _refund(conn, pay["order_id"], full) is not None
    return False
