"""Payments for passes and add-on packs, paid once through Razorpay (UPI, cards, netbanking).

Why a pass and not a subscription: in India most people pay by UPI, and one-time UPI payments are simple and
trusted; nothing renews or is charged again without the user choosing to. What each plan and pack includes,
and how passes start, stack and upgrade, is in agent/plans.py.

Flow (Razorpay Standard Checkout):
  1. create_order()  -> our server asks Razorpay for an order. The amount comes from plans.quote() here
                        (plan price, renewal discount, upgrade credit), never from the browser
  2. the browser opens Razorpay Checkout; the user pays
  3. verify_payment() checks Razorpay's signature HMAC(order_id|payment_id, key_secret) and activates the item
  4. the webhook (order.paid / payment.captured, signed with the webhook secret) activates it too, so closing
     the tab right after paying still works. Activation is idempotent: a payment activates its item once.
"""
from __future__ import annotations

import hashlib
import hmac
from datetime import datetime

import requests

from . import db, plans

RAZORPAY_ORDERS = "https://api.razorpay.com/v1/orders"


class BillingError(Exception):
    pass


def keys(platform_keys: dict) -> tuple[str, str]:
    return (platform_keys.get("razorpay_key_id") or "").strip(), (platform_keys.get("razorpay_key_secret") or "").strip()


def enabled(settings: dict, platform_keys: dict) -> bool:
    return bool(settings.get("billing_enabled")) and all(keys(platform_keys))


def create_order(conn, uid: int, item: str, settings: dict, platform_keys: dict) -> dict:
    """An order for a plan (base/max/sprint/month) or a pack (score10, apps10...)."""
    key_id, secret = keys(platform_keys)
    replaces = pass_id = None
    try:
        if item in plans.PACKS:
            pass_id = plans.check_pack(conn, uid, item)["id"]
            amount, days, label = plans.PACKS[item].price_inr * 100, 0, plans.PACKS[item].name
        else:
            q = plans.quote(conn, uid, item)
            amount, days, replaces, label = q["amount_paise"], q["days"], q["replaces_pass"], plans.PLANS[item].name
    except plans.QuotaError as e:
        raise BillingError(str(e)) from e
    receipt = f"u{uid}-{datetime.now():%Y%m%d%H%M%S}"
    try:
        r = requests.post(RAZORPAY_ORDERS, auth=(key_id, secret), timeout=20,
                          json={"amount": amount, "currency": "INR", "receipt": receipt,
                                "notes": {"user_id": str(uid), "item": item}})
    except requests.RequestException as e:
        raise BillingError("The payment service isn't reachable. Try again in a minute.") from e
    if r.status_code != 200:
        raise BillingError(f"The payment service refused the order ({r.status_code}). Please contact support.")
    order = r.json()
    conn.execute(
        """INSERT INTO payments (user_id, order_id, amount_paise, days, status, created_at, item, replaces_pass, pass_id)
           VALUES (?,?,?,?, 'created', ?,?,?,?)""",
        (uid, order["id"], amount, days, datetime.now().isoformat(timespec="seconds"), item, replaces, pass_id))
    conn.commit()
    return {"order_id": order["id"], "amount": amount, "currency": "INR", "key_id": key_id, "days": days,
            "item": item, "label": label}


def _sign(secret: str, message: str) -> str:
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def _activate(conn, order_id: str, payment_id: str) -> dict | None:
    """Mark an order paid and activate its pass or pack, once. Returns the payment row, or None for an unknown
    order."""
    row = conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        return None
    if row["status"] != "paid":
        cur = conn.execute(
            "UPDATE payments SET status = 'paid', payment_id = ?, paid_at = ? WHERE order_id = ? AND status != 'paid'",
            (payment_id, datetime.now().isoformat(timespec="seconds"), order_id))
        conn.commit()
        if cur.rowcount:  # this call won the race: activate exactly once
            _grant(conn, row)
    return dict(conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone())


def _grant(conn, row) -> None:
    db.update_user(conn, row["user_id"], plan_chosen=1)  # buying a plan is choosing one (see account.gate)
    item = row["item"] or "month"  # orders from before plans existed were 30-day passes
    if item in plans.PACKS:
        if row["pass_id"]:
            plans.add_pack(conn, row["user_id"], row["pass_id"], item, row["order_id"], row["amount_paise"])
        return
    plans.add_pass(conn, row["user_id"], item if item in plans.PLANS else "month", source="payment",
                   amount_paise=row["amount_paise"], order_id=row["order_id"], replaces=row["replaces_pass"])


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
    """A refund for one of our orders. A full refund ends that pass (or removes that pack), once.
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
        if cur.rowcount:  # first time we see this refund: end the pass exactly once
            plans.end_pass(conn, order_id)
    return dict(conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone())


def webhook(conn, body: bytes, signature: str, webhook_secret: str) -> bool:
    """Razorpay webhook. order.paid / payment.captured activate the pass or pack; refund.processed (also sent
    for auto-refunds) ends it after a full refund. True when it changed or confirmed one of our payments."""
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
