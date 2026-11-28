"""Buying passes and packs through Razorpay (no network: Razorpay's order API is faked)."""
import hashlib
import hmac
import json
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, billing, db, plans, security

KEY_ID, SECRET, HOOK = "rzp_test_abc", "test_secret", "hook_secret"


class R:
    def __init__(self, status, payload):
        self.status_code, self._p = status, payload

    def json(self):
        return self._p


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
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


def pay(user, item="max", pay_id="pay_1"):
    o = user.post("/api/billing/order", json={"item": item})
    assert o.status_code == 200, o.text
    o = o.json()
    r = user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": pay_id,
                                               "razorpay_signature": sig(o["order_id"], pay_id)})
    assert r.status_code == 200, r.text
    return o, r.json()


def test_off_until_enabled_with_keys(env):
    admin, user, _ = env
    assert user.get("/api/billing").json()["enabled"] is False
    assert user.post("/api/billing/order", json={"item": "max"}).status_code == 400
    assert admin.put("/api/admin/keys", json={"razorpay_key_id": "abc"}).status_code == 400  # not an rzp_ key
    turn_on(admin)
    b = user.get("/api/billing").json()
    assert b["enabled"] and b["current"]["plan"]["code"] == "free"
    assert [p["code"] for p in b["plans"]] == ["base", "max", "sprint"]      # 30 days only after 2 passes
    assert [(p["price_inr"], p["days"]) for p in b["plans"]] == [(199, 7), (349, 7), (599, 14)]
    assert b["packs"] == []                                                  # packs need a running plan


def test_pay_verify_activates_once(env):
    admin, user, sent = env
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": "max"}).json()
    assert (o["amount"], o["key_id"], o["days"]) == (34900, KEY_ID, 7)
    assert sent[0]["json"]["amount"] == 34900 and sent[0]["auth"] == (KEY_ID, SECRET)  # price set by the server
    bad = user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_1",
                                                 "razorpay_signature": "forged"})
    assert bad.status_code == 400 and user.get("/api/billing").json()["current"]["plan"]["code"] == "free"
    good = {"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_1",
            "razorpay_signature": sig(o["order_id"], "pay_1")}
    b = user.post("/api/billing/verify", json=good).json()
    assert b["current"]["plan"]["code"] == "max" and b["current"]["pass"]["days_left"] == 6
    ends = datetime.fromisoformat(b["current"]["pass"]["ends_at"])
    assert timedelta(days=6, hours=23) < ends - datetime.now() <= timedelta(days=7)
    user.post("/api/billing/verify", json=good)  # double click / webhook: still one pass
    assert db.connect().execute("SELECT COUNT(*) FROM passes").fetchone()[0] == 1


def test_someone_elses_order_is_refused(env):
    admin, user, _ = env
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": "base"}).json()
    r = admin.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "p",
                                                "razorpay_signature": sig(o["order_id"], "p")})
    assert r.status_code == 400


def test_unknown_or_hidden_plan_is_refused(env):
    admin, user, _ = env
    turn_on(admin)
    assert user.post("/api/billing/order", json={"item": "gold"}).status_code == 400
    assert user.post("/api/billing/order", json={"item": "month"}).status_code == 400   # needs 2 passes first
    assert user.post("/api/billing/order", json={"item": "score10"}).status_code == 400  # pack without a plan


def test_webhook_activates_once(env):
    admin, user, _ = env
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": "sprint"}).json()
    body = json.dumps({"event": "order.paid", "payload": {"payment": {"entity": {"id": "pay_9", "order_id": o["order_id"]}}}}).encode()
    good = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
    anon = TestClient(api.app)
    assert anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": "nope"}).status_code == 400
    assert anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good}).json()["activated"]
    first = user.get("/api/billing").json()["current"]["pass"]["ends_at"]
    anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good})
    user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_9",
                                           "razorpay_signature": sig(o["order_id"], "pay_9")})
    assert user.get("/api/billing").json()["current"]["pass"]["ends_at"] == first
    pays = admin.get("/api/admin/payments").json()
    assert pays["revenue_month_paise"] == 59900 and pays["active_by_plan"] == {"sprint": 1}
    assert pays["payments"][0]["email"] == "u@x.com" and pays["payments"][0]["item"] == "sprint"


def test_same_plan_again_starts_after_the_current_one(env):
    admin, user, _ = env
    turn_on(admin)
    pay(user, "max", "p1")
    o = user.post("/api/billing/order", json={"item": "max"}).json()
    assert o["amount"] == 34900                       # no credit: it is queued, not an upgrade
    _, b = pay(user, "max", "p2")
    cur, nxt = b["current"], b["current"]["upcoming"]
    assert cur["plan"]["code"] == "max" and len(nxt) == 1
    assert nxt[0]["starts_at"] == cur["pass"]["ends_at"]
    gap = datetime.fromisoformat(nxt[0]["ends_at"]) - datetime.now()
    assert timedelta(days=13, hours=23) < gap <= timedelta(days=14)


def test_upgrade_starts_now_with_credit(env):
    admin, user, _ = env
    turn_on(admin)
    conn = db.connect()
    now = datetime.now()
    plans.add_pass(conn, uid(), "base", amount_paise=19900, now=now - timedelta(days=3, hours=12))  # half used
    q = plans.quote(conn, uid(), "sprint", now)
    assert q["starts_now"] and q["replaces_pass"] and 9900 <= q["credit_paise"] <= 10000
    assert q["amount_paise"] == 59900 - q["credit_paise"]
    _, b = pay(user, "sprint")
    assert b["current"]["plan"]["code"] == "sprint" and b["current"]["upcoming"] == []
    old = db.connect().execute("SELECT status FROM passes WHERE plan = 'base'").fetchone()
    assert old["status"] == "replaced"


def test_smaller_plan_waits_for_the_bigger_one(env):
    conn = db.connect()
    plans.add_pass(conn, uid(), "sprint", amount_paise=59900)
    q = plans.quote(conn, uid(), "base")
    assert not q["starts_now"] and q["credit_paise"] == 0 and q["amount_paise"] == 19900


def test_30_days_and_renewal_discount_after_two_passes(env):
    admin, user, _ = env
    turn_on(admin)
    pay(user, "base", "p1")
    assert "month" not in [p["code"] for p in user.get("/api/billing").json()["plans"]]
    pay(user, "base", "p2")
    b = user.get("/api/billing").json()
    month = next(p for p in b["plans"] if p["code"] == "month")
    assert month["quote"]["discount_paise"] == 9990 and month["quote"]["amount_paise"] == 89910  # 10% streak
    # a long gap ends the streak
    conn = db.connect()
    later = datetime.now() + timedelta(days=30)
    assert plans.quote(conn, uid(), "max", later)["discount_paise"] == 0


def test_packs_add_to_the_running_pass(env):
    admin, user, _ = env
    turn_on(admin)
    pay(user, "base")
    b = user.get("/api/billing").json()
    assert {p["code"] for p in b["packs"]} == {"score10", "score30", "apps10", "practice5", "recruiter20"}
    o, b = pay(user, "apps10", "pp1")
    assert o["amount"] == 4900
    assert b["current"]["applications"]["limit"] == 7 + 10
    pay(user, "score10", "pp2")
    s = user.get("/api/billing").json()["current"]["score"]
    assert (s["per_day"], s["extra"], s["extra_left"]) == (5, 10, 10)


def test_max_only_gets_score_packs(env):
    admin, user, _ = env
    turn_on(admin)
    pay(user, "max")
    assert {p["code"] for p in user.get("/api/billing").json()["packs"]} == {"score10", "score30"}
    assert user.post("/api/billing/order", json={"item": "apps10"}).status_code == 400


def test_admin_grants_a_plan(env):
    admin, user, _ = env
    r = admin.post(f"/api/admin/users/{uid()}/plan", json={"plan": "sprint"}).json()
    assert r["plan"] == "sprint"
    assert user.get("/api/billing").json()["current"]["plan"]["code"] == "sprint"
    assert user.post(f"/api/admin/users/{uid()}/plan", json={"plan": "max"}).status_code == 403
    rows = {u["email"]: u for u in admin.get("/api/admin/users").json()["users"]}
    assert rows["u@x.com"]["plan"] == "sprint"


def test_order_service_down(env, monkeypatch):
    admin, user, _ = env
    turn_on(admin)
    monkeypatch.setattr(billing.requests, "post", lambda *a, **k: R(401, {}))
    r = user.post("/api/billing/order", json={"item": "max"})
    assert r.status_code == 502 and "refused" in r.json()["detail"]


def test_old_pro_pass_becomes_a_30_day_pass(tmp_path, monkeypatch):
    import sqlite3
    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    until = (datetime.now() + timedelta(days=12)).isoformat(timespec="seconds")
    old.executescript(f"""
        CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, name TEXT, password_hash TEXT, created_at TEXT,
                            pro_until TEXT);
        INSERT INTO users VALUES (1, 'a@x.com', 'A', 'h', '2026-01-01', '{until}');
    """)
    old.commit()
    old.close()
    monkeypatch.setattr(db, "DB_PATH", path)
    conn = db.connect()
    p = plans.current_pass(conn, 1)
    assert p["plan"] == "month" and p["ends_at"] == until and p["source"] == "legacy"


# ------------------------------------------------------------------ refunds
def _hook(event: str, order_id: str, **payment):
    body = json.dumps({"event": event, "payload": {"payment": {"entity": {"id": "pay_1", "order_id": order_id,
                                                                            **payment}}}}).encode()
    good = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
    return TestClient(api.app).post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good})


def _paid_order(admin, user, item="max"):
    turn_on(admin)
    o = user.post("/api/billing/order", json={"item": item}).json()
    assert _hook("order.paid", o["order_id"]).status_code == 200
    assert user.get("/api/billing").json()["current"]["plan"]["code"] == item
    return o["order_id"]


def test_full_refund_ends_the_pass_once(env):
    admin, user, _ = env
    order = _paid_order(admin, user)
    for _ in range(2):  # Razorpay may deliver the same event twice
        _hook("refund.processed", order, amount=34900, amount_refunded=34900, status="refunded")
    assert user.get("/api/billing").json()["current"]["plan"]["code"] == "free"
    row = db.connect().execute("SELECT status FROM payments WHERE order_id = ?", (order,)).fetchone()
    assert row["status"] == "refunded"


def test_refund_only_removes_that_pass(env):
    admin, user, _ = env
    first = _paid_order(admin, user)
    _, b = pay(user, "max", "p2")                          # second pass queued after the first
    assert len(b["current"]["upcoming"]) == 1
    o2 = db.connect().execute("SELECT order_id FROM payments WHERE order_id != ? AND status = 'paid'",
                              (first,)).fetchone()[0]
    _hook("refund.processed", o2, amount=34900, amount_refunded=34900, status="refunded")
    b = user.get("/api/billing").json()
    assert b["current"]["plan"]["code"] == "max" and b["current"]["upcoming"] == []


def test_partial_refund_keeps_the_pass(env):
    admin, user, _ = env
    order = _paid_order(admin, user)
    _hook("refund.processed", order, amount=34900, amount_refunded=5000, status="captured")
    assert user.get("/api/billing").json()["current"]["plan"]["code"] == "max"
    row = db.connect().execute("SELECT status FROM payments WHERE order_id = ?", (order,)).fetchone()
    assert row["status"] == "partially_refunded"


def test_refund_for_unknown_order_is_ignored(env):
    r = _hook("refund.processed", "order_not_ours", amount=100, amount_refunded=100, status="refunded")
    assert r.status_code == 200


def test_refund_rule(env):
    conn = db.connect()
    now = datetime.now()
    p = plans.add_pass(conn, uid(), "max", amount_paise=34900, now=now)
    assert plans.refundable(conn, p, now + timedelta(hours=2))
    assert not plans.refundable(conn, p, now + timedelta(hours=25))          # after 24 hours
    for i in range(8):                                                        # 8 of 65 = more than 10%
        db.record_usage(conn, uid(), "people", "platform", job_id=i)
    assert not plans.refundable(conn, p, now + timedelta(hours=2))
