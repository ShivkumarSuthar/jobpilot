"""Payments for coin packs, paid once through Razorpay (UPI, cards, netbanking).

Why coins and not a subscription: in India most people pay by UPI, and one-time UPI payments are simple and
trusted; nothing renews or is charged again without the user choosing to. What each pack gives and what each AI
action costs is in agent/coins.py.

Flow (Razorpay Standard Checkout):
  1. create_order()  -> our server asks Razorpay for an order. The amount comes from the coin pack's price here
                        (agent/coins.py), never from the browser
  2. the browser opens Razorpay Checkout; the user pays
  3. verify_payment() checks Razorpay's signature HMAC(order_id|payment_id, key_secret) and adds the coins
  4. the webhook (order.paid / payment.captured, signed with the webhook secret) adds them too, so closing
     the tab right after paying still works. Activation is idempotent: a payment activates its item once.
"""
from __future__ import annotations

import hashlib
import hmac
from datetime import datetime

import requests

from . import coins, db

RAZORPAY_ORDERS = "https://api.razorpay.com/v1/orders"


class BillingError(Exception):
    pass


def keys(platform_keys: dict) -> tuple[str, str]:
    return (platform_keys.get("razorpay_key_id") or "").strip(), (platform_keys.get("razorpay_key_secret") or "").strip()


def enabled(settings: dict, platform_keys: dict) -> bool:
    return bool(settings.get("billing_enabled")) and all(keys(platform_keys))


def create_order(conn, uid: int, item: str, settings: dict, platform_keys: dict) -> dict:
    """An order for a coin pack (c99 / c199 / c499). The coins are fixed now, so a later price change doesn't
    change what this order gives."""
    key_id, secret = keys(platform_keys)
    pack = coins.config(conn)["packs"].get(item)
    if not pack:
        raise BillingError("Unknown spark pack.")
    amount = pack.price_inr * 100
    receipt = f"u{uid}-{datetime.now():%Y%m%d%H%M%S}"
    try:
        r = requests.post(RAZORPAY_ORDERS, auth=(key_id, secret), timeout=20,
                          json={"amount": amount, "currency": "INR", "receipt": receipt,
                                "notes": {"user_id": str(uid), "item": item, "coins": str(pack.coins)}})
    except requests.RequestException as e:
        from . import errors
        errors.record("billing", "Razorpay unreachable", e, user_id=uid)
        raise BillingError("The payment service isn't reachable. Try again in a minute.") from e
    if r.status_code != 200:
        from . import errors  # the admin gets Razorpay's own reason; the user gets a plain one
        try:
            reason = (r.json().get("error") or {}).get("description") or ""
        except ValueError:
            reason = r.text[:200]
        hint = " Check the Razorpay key ID and secret in Admin -> Sparks & Payments." if r.status_code == 401 else ""
        errors.record("billing", "Razorpay refused the order", kind="BillingError", user_id=uid,
                      message=f"{r.status_code}: {reason}{hint}")
        raise BillingError(f"Payments aren't working right now (error {r.status_code}), so nothing was charged. "
                           "We've been told and are fixing it. Please try again later.")
    order = r.json()
    conn.execute(
        """INSERT INTO payments (user_id, order_id, amount_paise, days, status, created_at, item, coins)
           VALUES (?,?,?,0, 'created', ?,?,?)""",
        (uid, order["id"], amount, datetime.now().isoformat(timespec="seconds"), item, pack.coins))
    conn.commit()
    return {"order_id": order["id"], "amount": amount, "currency": "INR", "key_id": key_id, "item": item,
            "coins": pack.coins, "label": coins.unit(pack.coins)}


def _sign(secret: str, message: str) -> str:
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def _activate(conn, order_id: str, payment_id: str) -> dict | None:
    """Mark an order paid and add its coins, once. Returns the payment row, or None for an unknown
    order."""
    row = conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        return None
    # Only a new order can become paid. A refunded order must never be re-activated by replaying the
    # client's verify call or a late webhook.
    if row["status"] == "created":
        cur = conn.execute(
            "UPDATE payments SET status = 'paid', payment_id = ?, paid_at = ? WHERE order_id = ? AND status = 'created'",
            (payment_id, datetime.now().isoformat(timespec="seconds"), order_id))
        if cur.rowcount:  # this call won the race: activate exactly once
            try:
                _grant(conn, row)  # commits the status change and the Sparks together
            except Exception:
                conn.rollback()    # status stays 'created', so the webhook or a retry can activate it
                raise
        conn.commit()
    return dict(conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone())


def _grant(conn, row) -> None:
    """Add the paid order's coins (orders from the old plans give nothing: none were sold)."""
    pack = coins.config(conn)["packs"].get(row["item"] or "")
    n = row["coins"] or (pack.coins if pack else 0)
    # grant() commits: the order's 'paid' status and its Sparks land in the same commit.
    if n:
        coins.grant(conn, row["user_id"], n, "purchase", days=coins.config(conn)["purchase_days"],
                    order_id=row["order_id"], note=f"{coins.unit(n)} (₹{round(row['amount_paise'] / 100)})")
    db.update_user(conn, row["user_id"], plan_chosen=1)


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
    """A refund for one of our orders. A full refund removes that order's unused coins, once.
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
        if cur.rowcount:  # first time we see this refund: take back the coins exactly once
            coins.revoke_order(conn, order_id)
    return dict(conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone())


def webhook(conn, body: bytes, signature: str, webhook_secret: str) -> bool:
    """Razorpay webhook. order.paid / payment.captured add the coins; refund.processed (also sent for
    auto-refunds) takes the unused coins back after a full refund. True when it changed or confirmed one of our payments."""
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
