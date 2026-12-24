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

The Chrome extension can't run Razorpay's checkout script (MV3 allows no outside scripts), so its Buy button opens
the website's small /pay page in a popup window, which runs this same checkout.
"""
from __future__ import annotations

import hashlib
import hmac
from datetime import datetime

import requests

from . import coins, db, notify

RAZORPAY_ORDERS = "https://api.razorpay.com/v1/orders"


class BillingError(Exception):
    pass


def keys(platform_keys: dict) -> tuple[str, str]:
    return (platform_keys.get("razorpay_key_id") or "").strip(), (platform_keys.get("razorpay_key_secret") or "").strip()


def enabled(settings: dict, platform_keys: dict) -> bool:
    return bool(settings.get("billing_enabled")) and all(keys(platform_keys))


def _price(conn, item: str, sparks: int | None) -> tuple[int, int]:
    """(sparks, amount in paise) for a pack or a custom number of sparks, always worked out here."""
    cfg = coins.config(conn)
    if item == "custom":
        try:
            quote = coins.custom_quote(cfg, sparks)
        except coins.CoinError as e:
            raise BillingError(str(e)) from e
        return quote["coins"], quote["price_inr"] * 100
    pack = cfg["packs"].get(item)
    if not pack:
        raise BillingError("Unknown spark pack.")
    return pack.coins, pack.price_inr * 100


def _post(url: str, body: dict, platform_keys: dict, uid: int) -> dict:
    """POST to Razorpay; a refusal is recorded for the admin with Razorpay's reason, the user gets a plain one."""
    key_id, secret = keys(platform_keys)
    try:
        r = requests.post(url, auth=(key_id, secret), timeout=20, json=body)
    except requests.RequestException as e:
        from . import errors
        errors.record("billing", "Razorpay unreachable", e, user_id=uid)
        raise BillingError("The payment service isn't reachable. Try again in a minute.") from e
    if r.status_code != 200:
        from . import errors
        try:
            reason = (r.json().get("error") or {}).get("description") or ""
        except ValueError:
            reason = r.text[:200]
        hint = " Check the Razorpay key ID and secret in Admin -> Sparks & Payments." if r.status_code == 401 else ""
        errors.record("billing", "Razorpay refused the order", kind="BillingError", user_id=uid,
                      message=f"{r.status_code}: {reason}{hint}")
        raise BillingError(f"Payments aren't working right now (error {r.status_code}), so nothing was charged. "
                           "We've been told and are fixing it. Please try again later.")
    return r.json()


def _save(conn, uid: int, order_id: str, amount: int, item: str, n: int) -> None:
    conn.execute(
        """INSERT INTO payments (user_id, order_id, amount_paise, days, status, created_at, item, coins)
           VALUES (?,?,?,0, 'created', ?,?,?)""",
        (uid, order_id, amount, datetime.now().isoformat(timespec="seconds"), item, n))
    conn.commit()


def create_order(conn, uid: int, item: str, settings: dict, platform_keys: dict, sparks: int | None = None) -> dict:
    """An order for a coin pack (c99 / c199 / c499), or item "custom" for `sparks` sparks priced here
    (coins.custom_quote), never by the browser. The coins are fixed now, so a later price change doesn't change
    what this order gives."""
    key_id, _ = keys(platform_keys)
    n, amount = _price(conn, item, sparks)
    receipt = f"u{uid}-{datetime.now():%Y%m%d%H%M%S}"
    order = _post(RAZORPAY_ORDERS, {"amount": amount, "currency": "INR", "receipt": receipt,
                                    "notes": {"user_id": str(uid), "item": item, "coins": str(n)}}, platform_keys, uid)
    _save(conn, uid, order["id"], amount, item, n)
    return {"order_id": order["id"], "amount": amount, "currency": "INR", "key_id": key_id, "item": item,
            "coins": n, "label": coins.unit(n)}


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
    if row["user_id"] is None:  # the account was deleted before the payment came through: nobody to give them to
        conn.commit()
        return
    pack = coins.config(conn)["packs"].get(row["item"] or "")
    n = row["coins"] or (pack.coins if pack else 0)
    # grant() commits: the order's 'paid' status and its Sparks land in the same commit.
    if n:
        coins.grant(conn, row["user_id"], n, "purchase", days=coins.config(conn)["purchase_days"],
                    order_id=row["order_id"], note=f"{coins.unit(n)} (₹{round(row['amount_paise'] / 100)})")
    db.update_user(conn, row["user_id"], plan_chosen=1)
    rupees = round(row["amount_paise"] / 100)
    notify.resolve(conn, row["user_id"], "low_sparks")
    notify.push(conn, row["user_id"], "billing_paid", f"pay:{row['order_id']}", f"Payment received: ₹{rupees}",
                f"{coins.unit(n)} added to your balance." if n else "", "/account")
    notify.push_admins(conn, "admin_payment", f"pay:{row['order_id']}", f"₹{rupees} payment",
                       f"User #{row['user_id']} bought {coins.unit(n)}." if n else f"User #{row['user_id']}",
                       "/admin/revenue")


def verify_payment(conn, uid: int, platform_keys: dict, order_id: str, payment_id: str, signature: str) -> dict:
    """The browser's "I paid" (Checkout's handler). Razorpay's signature proves the payment was authorized for
    this order, not that the money was captured: the sparks are given here on the understanding that the Razorpay
    account keeps automatic capture ON (Dashboard -> Settings -> Payment capture), which captures every authorized
    payment. If auto-capture is ever turned off, credit only from the webhook's payment.captured / order.paid (or
    fetch the payment here and check status == 'captured') instead."""
    _, secret = keys(platform_keys)
    row = conn.execute("SELECT user_id FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row or row["user_id"] != uid:
        raise BillingError("Unknown order.")
    if not secret or not hmac.compare_digest(_sign(secret, f"{order_id}|{payment_id}"), signature or ""):
        raise BillingError("Payment could not be verified. If money was taken, it is refunded automatically "
                           "by Razorpay, or contact support.")
    return _activate(conn, order_id, payment_id)


def _refund(conn, order_id: str, full: bool, refunded_paise: int | None = None) -> dict | None:
    """A refund for one of our orders. A full refund removes that order's unused coins, once.
    A partial refund is only recorded: the admin decides (it is usually a goodwill gesture).
    `refunded_paise`: the total given back so far (Razorpay's amount_refunded); a full refund without it is the
    whole amount. Kept with the time, so Revenue counts refunds in the month they happened."""
    row = conn.execute("SELECT * FROM payments WHERE order_id = ?", (order_id,)).fetchone()
    if not row:
        return None
    back = row["amount_paise"] if full and not refunded_paise else int(refunded_paise or 0)
    if back and back != (row["refunded_paise"] or 0):
        conn.execute("UPDATE payments SET refunded_paise = ?, refunded_at = ? WHERE order_id = ?",
                     (min(back, row["amount_paise"]), datetime.now().isoformat(timespec="seconds"), order_id))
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
    if back and back != (row["refunded_paise"] or 0):  # a new refund amount: tell the buyer and the admins
        rupees = round(min(back, row["amount_paise"]) / 100)
        notify.push(conn, row["user_id"], "billing_refund", f"refund:{order_id}", f"Refund of ₹{rupees} processed",
                    "It reaches your account in 5-7 working days.", "/account")
        notify.push_admins(conn, "admin_refund", f"refund:{order_id}", f"₹{rupees} refunded",
                           f"Order {order_id} (user #{row['user_id']}).", "/admin/revenue")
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
        return _refund(conn, pay["order_id"], full, refunded or None) is not None
    return False
