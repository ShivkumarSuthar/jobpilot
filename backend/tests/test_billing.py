"""Buying coin packs through Razorpay (no network: Razorpay's order API is faked)."""
import hashlib
import hmac
import json
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, billing, coins, db, security

KEY_ID, SECRET, HOOK = "rzp_test_abc", "test_secret", "hook_secret"


class R:
    def __init__(self, status, payload):
        self.status_code, self._p = status, payload

    def json(self):
        return self._p


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", HOOK)
    admin = TestClient(api.app)
    admin.post("/api/auth/signup", json={"name": "Boss", "email": "admin@x.com", "password": "password123"})
    user = TestClient(api.app)
    user.post("/api/auth/signup", json={"name": "U", "email": "u@x.com", "password": "password123"})
    sent = []

    def fake_post(url, **k):
        sent.append(k)
        return R(200, {"id": f"order_{len(sent)}", "amount": k["json"]["amount"]})

    monkeypatch.setattr(billing.requests, "post", fake_post)
    return admin, user, sent


def turn_on(admin):
    assert admin.put("/api/admin/settings", json={"billing_enabled": True}).status_code == 200
    assert admin.put("/api/admin/keys", json={"razorpay_key_id": KEY_ID, "razorpay_key_secret": SECRET}).status_code == 200


def sig(order, pay):
    return hmac.new(SECRET.encode(), f"{order}|{pay}".encode(), hashlib.sha256).hexdigest()


def uid(email="u@x.com"):
    return db.user_by_email(db.connect(), email)["id"]


def pay(user, item="c199", pay_id="pay_1"):
    o = user.post("/api/billing/order", json={"item": item})
    assert o.status_code == 200, o.text
    o = o.json()
    r = user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": pay_id,
                                               "razorpay_signature": sig(o["order_id"], pay_id)})
    assert r.status_code == 200, r.text
    return o, r.json()


def bought(user) -> int:
    """Coins from purchases the user still has."""
    return sum(l["remaining"] for l in user.get("/api/billing").json()["lots"] if l["source"] == "purchase")


def test_off_until_enabled_with_keys(env):
    admin, user, _ = env
    assert user.get("/api/billing").json()["enabled"] is False
    assert user.post("/api/billing/order", json={"item": "c199"}).status_code == 400
    assert admin.put("/api/admin/keys", json={"razorpay_key_id": "abc"}).status_code == 400  # not an rzp_ key
    turn_on(admin)
    b = user.get("/api/billing").json()
    assert b["enabled"]
    assert [(p["code"], p["price_inr"], p["coins"]) for p in b["packs"]] == [
        ("c99", 99, 450), ("c199", 199, 1000), ("c499", 499, 2700)]
    assert b["coins"]["balance"] == coins.DEFAULT_SIGNUP_COINS            # welcome coins
    assert b["coins"]["rates"]["resume"] == 3 and b["coins"]["labels"]["resume"] == "Tailored resume"


def test_pay_verify_adds_coins_once(env):
    admin, user, sent = env
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": "c199"}).json()
    assert (o["amount"], o["key_id"], o["coins"]) == (19900, KEY_ID, 1000)
    assert sent[0]["json"]["amount"] == 19900 and sent[0]["auth"] == (KEY_ID, SECRET)  # price set by the server
    bad = user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_1",
                                                 "razorpay_signature": "forged"})
    assert bad.status_code == 400 and bought(user) == 0
    good = {"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_1",
            "razorpay_signature": sig(o["order_id"], "pay_1")}
    b = user.post("/api/billing/verify", json=good).json()
    assert b["coins"]["balance"] == coins.DEFAULT_SIGNUP_COINS + 1000
    assert any(l["source"] == "purchase" for l in b["lots"])
    expiry = db.connect().execute("SELECT expires_at FROM coin_lots WHERE source = 'purchase'").fetchone()[0]
    assert expiry == coins.NEVER                                           # default: bought coins never expire
    user.post("/api/billing/verify", json=good)  # double click / webhook: still one batch
    assert db.connect().execute("SELECT COUNT(*) FROM coin_lots WHERE source = 'purchase'").fetchone()[0] == 1
    assert b["payments"][0]["coins"] == 1000 and b["payments"][0]["status"] == "paid"


def test_price_change_after_ordering_keeps_the_order(env):
    admin, user, _ = env
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": "c199"}).json()
    assert admin.put("/api/admin/coins", json={"packs": {"c199": {"coins": 800}}}).status_code == 200
    user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "p",
                                           "razorpay_signature": sig(o["order_id"], "p")})
    assert bought(user) == 1000                                            # what the user was shown


def test_someone_elses_order_is_refused(env):
    admin, user, _ = env
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": "c99"}).json()
    r = admin.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "p",
                                                "razorpay_signature": sig(o["order_id"], "p")})
    assert r.status_code == 400


def test_unknown_pack_is_refused(env):
    admin, user, _ = env
    turn_on(admin)
    for item in ("gold", "max", "month", "score10"):                      # old plan and pack codes too
        assert user.post("/api/billing/order", json={"item": item}).status_code == 400, item


def test_webhook_adds_coins_once(env):
    admin, user, _ = env
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": "c499"}).json()
    body = json.dumps({"event": "order.paid", "payload": {"payment": {"entity": {"id": "pay_9", "order_id": o["order_id"]}}}}).encode()
    good = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
    anon = TestClient(api.app)
    assert anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": "nope"}).status_code == 400
    assert anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good}).json()["activated"]
    anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good})
    user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_9",
                                           "razorpay_signature": sig(o["order_id"], "pay_9")})
    assert bought(user) == 2700
    pays = admin.get("/api/admin/payments").json()
    assert pays["revenue_month_paise"] == 49900 and pays["paying_users"] == 1
    assert pays["payments"][0]["email"] == "u@x.com" and pays["payments"][0]["coins"] == 2700


def test_two_packs_add_up_and_spend_oldest_first(env):
    admin, user, _ = env
    turn_on(admin)
    pay(user, "c99", "p1")
    pay(user, "c199", "p2")
    conn = db.connect()
    assert coins.balance(conn, uid()) == coins.DEFAULT_SIGNUP_COINS + 1450
    coins.spend(conn, uid(), "resume")                                    # the oldest lot (welcome) first
    lots = {l["source"]: l["remaining"] for l in coins.lots(conn, uid())}
    assert lots["signup"] == coins.DEFAULT_SIGNUP_COINS - 3


def test_admin_gives_coins(env):
    admin, user, _ = env
    r = admin.post(f"/api/admin/users/{uid()}/coins", json={"coins": 500, "note": "Store reviewer"})
    assert r.status_code == 200 and r.json()["balance"] == coins.DEFAULT_SIGNUP_COINS + 500
    assert user.post(f"/api/admin/users/{uid()}/coins", json={"coins": 5}).status_code == 403
    d = admin.get(f"/api/admin/users/{uid()}").json()
    assert d["coins"]["balance"] == coins.DEFAULT_SIGNUP_COINS + 500
    assert any(l["source"] == "admin" and l["note"] == "Store reviewer" for l in d["lots"])
    rows = {u["email"]: u for u in admin.get("/api/admin/users").json()["users"]}
    assert rows["u@x.com"]["coins"] == coins.DEFAULT_SIGNUP_COINS + 500 and rows["u@x.com"]["paid"] is False
    assert admin.get("/api/admin/audit").json()[0]["action"] == "grant_coins"


def test_order_service_down(env, monkeypatch):
    admin, user, _ = env
    turn_on(admin)
    monkeypatch.setattr(billing.requests, "post", lambda *a, **k: R(401, {}))
    r = user.post("/api/billing/order", json={"item": "c199"})
    # The user gets a plain message (no provider details); the admin gets Razorpay's reason under Admin -> Errors.
    assert r.status_code == 502 and "nothing was charged" in r.json()["detail"]
    assert any(e["place"] == "Razorpay refused the order" and e["message"].startswith("401")
               and "Sparks & Payments" in e["message"] for e in admin.get("/api/admin/errors").json())


def test_old_pro_pass_migration_still_runs(old_database):
    """Very old databases (users.pro_until) still open; the old pass is kept on record."""
    until = (datetime.now() + timedelta(days=12)).isoformat(timespec="seconds")
    old_database(f"""
        CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, name TEXT, password_hash TEXT, created_at TEXT,
                            pro_until TEXT);
        INSERT INTO users VALUES (1, 'a@x.com', 'A', 'h', '2026-01-01', '{until}');
    """)
    conn = db.connect()
    p = conn.execute("SELECT * FROM passes WHERE user_id = 1").fetchone()
    assert p["plan"] == "month" and p["ends_at"] == until and p["source"] == "legacy"


# ------------------------------------------------------------------ refunds
def _hook(event: str, order_id: str, **payment):
    body = json.dumps({"event": event, "payload": {"payment": {"entity": {"id": "pay_1", "order_id": order_id,
                                                                            **payment}}}}).encode()
    good = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
    return TestClient(api.app).post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good})


def _paid_order(admin, user, item="c199"):
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": item}).json()
    assert _hook("order.paid", o["order_id"]).status_code == 200
    assert bought(user) == o["coins"]
    return o["order_id"]


def test_full_refund_takes_back_the_unused_coins_once(env):
    admin, user, _ = env
    order = _paid_order(admin, user)
    for _ in range(2):  # Razorpay may deliver the same event twice
        _hook("refund.processed", order, amount=19900, amount_refunded=19900, status="refunded")
    assert bought(user) == 0
    assert user.get("/api/billing").json()["coins"]["balance"] == coins.DEFAULT_SIGNUP_COINS  # welcome coins stay
    row = db.connect().execute("SELECT status FROM payments WHERE order_id = ?", (order,)).fetchone()
    assert row["status"] == "refunded"
    kinds = [h["kind"] for h in user.get("/api/billing").json()["history"]]
    assert kinds.count("revoked") == 1


def test_refunded_order_is_never_paid_again(env):
    """Replaying the verify call or a late webhook after a refund must not give the Sparks back."""
    admin, user, _ = env
    order = _paid_order(admin, user)
    _hook("refund.processed", order, amount=19900, amount_refunded=19900, status="refunded")
    assert bought(user) == 0
    _hook("order.paid", order)
    _hook("payment.captured", order)
    user.post("/api/billing/verify", json={"razorpay_order_id": order, "razorpay_payment_id": "pay_1",
                                           "razorpay_signature": sig(order, "pay_1")})
    assert bought(user) == 0
    row = db.connect().execute("SELECT status FROM payments WHERE order_id = ?", (order,)).fetchone()
    assert row["status"] == "refunded"


def test_refund_only_removes_that_order(env):
    admin, user, _ = env
    first = _paid_order(admin, user)
    pay(user, "c99", "p2")
    _hook("refund.processed", first, amount=19900, amount_refunded=19900, status="refunded")
    assert bought(user) == 450


def test_partial_refund_keeps_the_coins(env):
    admin, user, _ = env
    order = _paid_order(admin, user)
    _hook("refund.processed", order, amount=19900, amount_refunded=5000, status="captured")
    assert bought(user) == 1000
    row = db.connect().execute("SELECT status FROM payments WHERE order_id = ?", (order,)).fetchone()
    assert row["status"] == "partially_refunded"


def test_refund_for_unknown_order_is_ignored(env):
    r = _hook("refund.processed", "order_not_ours", amount=100, amount_refunded=100, status="refunded")
    assert r.status_code == 200


def test_refund_rule(env):
    conn = db.connect()
    now = datetime.now()
    coins.grant(conn, uid(), 1000, "purchase", order_id="order_r", now=now)
    assert coins.refundable(conn, "order_r", now + timedelta(hours=2))
    assert not coins.refundable(conn, "order_r", now + timedelta(hours=25))   # after 24 hours
    conn.execute("UPDATE coin_lots SET remaining = 890 WHERE order_id = 'order_r'")  # 11% used
    conn.commit()
    assert not coins.refundable(conn, "order_r", now + timedelta(hours=2))


def test_validity_set_by_admin_each_lot_its_own(env):
    """Validity like a mobile data pack: the admin sets free and bought coins' days (0 = never expire, the
    default); each lot keeps its own expiry, a top-up doesn't change the others, and the soonest is spent first."""
    admin, user, _ = env
    conn = db.connect()
    u = uid()
    user.get("/api/billing")                                              # welcome coins, never expire by default
    signup = conn.execute("SELECT expires_at FROM coin_lots WHERE user_id = ? AND source = 'signup'", (u,)).fetchone()
    assert signup[0] == coins.NEVER
    r = admin.put("/api/admin/coins", json={"signup_days": 30, "purchase_days": 365})
    assert r.status_code == 200 and (r.json()["signup_days"], r.json()["purchase_days"]) == (30, 365)
    assert admin.put("/api/admin/coins", json={"purchase_days": -1}).status_code == 400
    assert admin.put("/api/admin/coins", json={"purchase_days": 3651}).status_code == 400
    now = datetime(2026, 12, 1, 10, 0)
    free = coins.grant(conn, u, 50, "signup", days=coins.config(conn)["signup_days"], now=now)
    paid = coins.grant(conn, u, 1000, "purchase", days=coins.config(conn)["purchase_days"], now=now + timedelta(days=10))
    gift = coins.grant(conn, u, 20, "admin", now=now)                       # admin coins never expire
    exp = dict(conn.execute("SELECT id, expires_at FROM coin_lots WHERE id IN (?, ?, ?)", (free, paid, gift)).fetchall())
    assert exp[free] == "2026-12-31T10:00:00"                               # the pack didn't change it
    assert exp[paid] == "2027-12-11T10:00:00" and exp[gift] == coins.NEVER
    coins.spend(conn, u, "resume", now=now + timedelta(days=11))              # soonest expiry first: the free lot
    left = {r["id"]: r["remaining"] for r in conn.execute("SELECT id, remaining FROM coin_lots WHERE user_id = ?", (u,))}
    assert left[free] == 47 and left[paid] == 1000
    lots = coins.lots(conn, u, now + timedelta(days=11))
    assert [l["id"] for l in lots][:2] == [free, paid] and lots[-1]["expires_at"] is None   # NEVER sorts last
    later = now + timedelta(days=31)                                         # the free lot is gone, the rest stay
    assert coins.balance(conn, u, later) == coins.balance(conn, u, now + timedelta(days=11)) - 47
    assert coins.summary(conn, u, now=now + timedelta(days=27))["expiring_soon"] == 47
    assert admin.put("/api/admin/coins", json={"signup_days": 0, "purchase_days": 0}).json()["purchase_days"] == 0
    assert set(db.get_setting(conn, coins.CONFIG_KEY)) == {"rates", "packs"}  # back to the defaults


def test_bought_coins_follow_purchase_days(env):
    admin, user, _ = env
    turn_on(admin)
    admin.put("/api/admin/coins", json={"purchase_days": 90})
    pay(user, "c99", "p9")
    exp = db.connect().execute("SELECT expires_at FROM coin_lots WHERE source = 'purchase'").fetchone()[0]
    left = datetime.fromisoformat(exp) - datetime.now()
    assert timedelta(days=89) < left <= timedelta(days=90)


def test_expiry_reminders_skip_coins_that_never_expire(env):
    conn = db.connect()
    u = uid()
    now = datetime(2026, 12, 1, 10, 0)
    coins.grant(conn, u, 30, "purchase", days=2, now=now)
    coins.grant(conn, u, 40, "admin", now=now)
    assert coins.due_expiry_reminders(conn, now) == [(u, 30, "2026-12-03T10:00:00")]
    assert coins.due_expiry_reminders(conn, now) == []                       # once per lot


def test_free_coins_default_and_coming_soon(env):
    """New accounts get 100 free coins (about 14 full applications); with payments off the packs still show."""
    admin, user, _ = env
    b = user.get("/api/billing").json()
    assert coins.DEFAULT_SIGNUP_COINS == 100 and b["signup_coins"] == 100 and b["coins"]["balance"] == 100
    assert b["enabled"] is False and len(b["packs"]) == 3
    assert (b["signup_days"], b["purchase_days"]) == (0, 0) and b["coins"]["expiring_soon"] == 0


# ------------------------------------------------------------------ custom number of sparks
def test_custom_sparks_priced_by_the_server_at_pack_rates(env):
    admin, user, sent = env
    turn_on(admin)
    lim = user.get("/api/billing").json()["custom"]
    assert lim == {"enabled": True, "min_inr": 50, "min_coins": 223, "max_coins": 25_000}
    # Below 1000: the Starter rate (450 for ₹99), from 1000 the Popular rate, from 2700 the Pro rate; rounded up.
    assert user.get("/api/billing/quote?sparks=500").json()["price_inr"] == 110
    assert user.get("/api/billing/quote?sparks=1500").json()["price_inr"] == 299
    assert user.get("/api/billing/quote?sparks=5000").json()["price_inr"] == 925
    # 950 costs more than the 1000 pack: the quote points to that pack.
    q = user.get("/api/billing/quote?sparks=950").json()
    assert q["price_inr"] == 209 and q["better"]["code"] == "c199"
    assert user.get("/api/billing/quote?sparks=222").status_code == 400   # under ₹50
    assert user.get("/api/billing/quote?sparks=25001").status_code == 400

    o = user.post("/api/billing/order", json={"item": "custom", "sparks": 1500}).json()
    assert (o["amount"], o["coins"]) == (29900, 1500) and sent[-1]["json"]["amount"] == 29900
    user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_c",
                                           "razorpay_signature": sig(o["order_id"], "pay_c")})
    assert bought(user) == 1500
    assert user.post("/api/billing/order", json={"item": "custom", "sparks": 10}).status_code == 400
    assert user.post("/api/billing/order", json={"item": "custom"}).status_code == 400


def test_admin_sets_custom_minimum_and_can_switch_it_off(env):
    admin, user, _ = env
    turn_on(admin)
    cfg = admin.put("/api/admin/coins", json={"custom_min_inr": 100, "custom_max_coins": 5000}).json()
    assert (cfg["custom_min_inr"], cfg["custom_max_coins"], cfg["defaults"]["custom_min_inr"]) == (100, 5000, 50)
    assert user.get("/api/billing").json()["custom"]["min_coins"] == 451
    assert user.get("/api/billing/quote?sparks=300").status_code == 400
    admin.put("/api/admin/coins", json={"custom_enabled": 0})
    assert user.get("/api/billing").json()["custom"]["enabled"] is False
    assert user.post("/api/billing/order", json={"item": "custom", "sparks": 1000}).status_code == 400


def test_settle_extra_caps_at_balance_and_keeps_minimum(env):
    """At least `rate` sparks are taken upfront; extra token cost deducts only up to available balance
    (never negative) and absorbs the remainder."""
    conn = db.connect()
    u = db.create_user(conn, "extra@x.com", "Extra", "pw_hash", {})
    now = datetime(2026, 12, 1, 10, 0)
    coins.grant(conn, u, 4, "admin", now=now)
    # Must have at least 3 sparks for resume
    charge = coins.spend(conn, u, "resume", now=now)
    assert coins.balance(conn, u, now) == 1

    # Small cost (0.0014 USD -> ~13p -> 2 sparks <= 3 minimum): no extra taken
    s1 = coins.settle_extra(conn, u, "resume", usd=0.0014, ledger_id=charge, now=now)
    assert {k: s1[k] for k in ("charged", "extra", "needed", "absorbed")} == {"charged": 3, "extra": 0, "needed": 3, "absorbed": 0}
    assert coins.balance(conn, u, now) == 1

    # Heavy cost (0.007 USD -> ~66p -> 7 sparks, needs 4 extra): takes only remaining 1, absorbs 3
    s2 = coins.settle_extra(conn, u, "resume", usd=0.007, ledger_id=charge, now=now)
    assert {k: s2[k] for k in ("charged", "extra", "needed", "absorbed")} == {"charged": 4, "extra": 1, "needed": 7, "absorbed": 3}
    assert coins.balance(conn, u, now) == 0
    # the 3 not covered are owed (paid back from daily sparks, see test_owed_sparks_paid_back_from_daily)
    assert s2["owed"] == 3 and coins.owed(conn, u) == 3

    # User with plenty of sparks pays full token-scaled cost
    coins.grant(conn, u, 20, "admin", now=now)
    charge2 = coins.spend(conn, u, "resume", now=now)
    s3 = coins.settle_extra(conn, u, "resume", usd=0.0045, ledger_id=charge2, now=now)
    assert s3["charged"] == s3["needed"] and s3["extra"] > 0 and s3["absorbed"] == 0
    assert coins.balance(conn, u, now) == 20 - s3["charged"]


def test_owed_sparks_paid_back_from_daily(env):
    """Sparks an AI action needed beyond the whole balance are owed, and come out of the next daily sparks (never
    out of bought ones) until all are paid back. The user is told (ledger lines + a notice)."""
    from datetime import date
    conn = db.connect()
    u = db.create_user(conn, "owed@x.com", "Owed", "pw_hash", {})
    now = datetime(2026, 12, 7, 10, 0)  # a Monday
    coins.grant(conn, u, 3, "admin", now=now)
    charge = coins.spend(conn, u, "resume", now=now)
    s = coins.settle_extra(conn, u, "resume", usd=0.03, ledger_id=charge, now=now)  # far more than 3 sparks
    owed = s["absorbed"]
    assert owed > 10 and coins.owed(conn, u) == owed
    assert conn.execute("SELECT 1 FROM notifications WHERE user_id = ? AND key = 'sparks_owed'", (u,)).fetchone()
    assert any(r["kind"] == "owed" and "owed" in (r["note"] or "") for r in coins.history(conn, u))

    bought = coins.grant(conn, u, 50, "purchase", now=now)  # buying doesn't pay it back
    assert coins.owed(conn, u) == owed and coins.balance(conn, u, now) == 50

    daily = coins.config(conn)["daily_coins"]
    r = coins.claim_daily(conn, u, today=date(2026, 12, 7), now=now)
    assert r["repaid"] == min(owed, daily) and r["owed"] == owed - r["repaid"]
    assert coins.balance(conn, u, now) == 50 + daily - r["repaid"]
    assert conn.execute("SELECT remaining FROM coin_lots WHERE id = ?", (bought,)).fetchone()["remaining"] == 50

    day, left = date(2026, 12, 8), r["owed"]
    while left:
        r = coins.claim_daily(conn, u, today=day, now=datetime.combine(day, datetime.min.time()).replace(hour=10))
        assert r["owed"] < left
        left = r["owed"]
        day = coins.next_weekday(day)
    assert coins.owed(conn, u) == 0
    assert not conn.execute("SELECT 1 FROM notifications WHERE user_id = ? AND key = 'sparks_owed'", (u,)).fetchone()
