import hashlib
import hmac
import json
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, billing, db, platform_settings, security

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


def turn_on(admin, price=199):
    s = admin.get("/api/admin/settings").json()
    s.update(billing_enabled=True, pro_price_inr=price, pro_days=30)
    assert admin.put("/api/admin/settings", json=s).status_code == 200
    assert admin.put("/api/admin/keys", json={"razorpay_key_id": KEY_ID, "razorpay_key_secret": SECRET}).status_code == 200


def sig(order, pay):
    return hmac.new(SECRET.encode(), f"{order}|{pay}".encode(), hashlib.sha256).hexdigest()


def uid(email="u@x.com"):
    return db.user_by_email(db.connect(), email)["id"]


def test_off_until_enabled_with_keys(env):
    admin, user, _ = env
    assert user.get("/api/billing").json()["enabled"] is False
    assert user.post("/api/billing/order").status_code == 400
    assert admin.put("/api/admin/keys", json={"razorpay_key_id": "abc"}).status_code == 400  # not an rzp_ key
    turn_on(admin)
    b = user.get("/api/billing").json()
    assert b["enabled"] and b["price_inr"] == 199 and not b["pro"] and b["pro_limits"]["runs"] == 10


def test_pay_verify_and_limits(env):
    admin, user, sent = env
    turn_on(admin)
    o = user.post("/api/billing/order").json()
    assert (o["amount"], o["key_id"], o["days"]) == (19900, KEY_ID, 30)
    assert sent[0]["json"]["amount"] == 19900 and sent[0]["auth"] == (KEY_ID, SECRET)  # price set by the server
    bad = user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_1",
                                                 "razorpay_signature": "forged"})
    assert bad.status_code == 400 and not user.get("/api/billing").json()["pro"]
    ok = user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_1",
                                                "razorpay_signature": sig(o["order_id"], "pay_1")}).json()
    assert ok["pro"]
    until = datetime.fromisoformat(ok["pro_until"])
    assert timedelta(days=29) < until - datetime.now() <= timedelta(days=30)
    # paying the same order again (double click / webhook) doesn't add days twice
    again = user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_1",
                                                   "razorpay_signature": sig(o["order_id"], "pay_1")}).json()
    assert again["pro_until"] == ok["pro_until"]
    from agent import account, providers
    conn = db.connect()
    lim = providers.limits(conn, account.context(conn, uid()))
    assert lim["pro"] and lim["run_limit"] == 10 and lim["kit_limit"] == 30


def test_someone_elses_order_is_refused(env):
    admin, user, _ = env
    turn_on(admin)
    o = user.post("/api/billing/order").json()
    r = admin.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "p",
                                                "razorpay_signature": sig(o["order_id"], "p")})
    assert r.status_code == 400


def test_webhook_activates_once(env):
    admin, user, _ = env
    turn_on(admin)
    o = user.post("/api/billing/order").json()
    body = json.dumps({"event": "order.paid", "payload": {"payment": {"entity": {"id": "pay_9", "order_id": o["order_id"]}}}}).encode()
    good = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
    anon = TestClient(api.app)
    assert anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": "nope"}).status_code == 400
    assert anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good}).json()["activated"]
    first = user.get("/api/billing").json()["pro_until"]
    anon.post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good})
    assert user.get("/api/billing").json()["pro_until"] == first
    # and the browser's verify after the webhook doesn't add more
    user.post("/api/billing/verify", json={"razorpay_order_id": o["order_id"], "razorpay_payment_id": "pay_9",
                                           "razorpay_signature": sig(o["order_id"], "pay_9")})
    assert user.get("/api/billing").json()["pro_until"] == first
    pays = admin.get("/api/admin/payments").json()
    assert pays["revenue_month_paise"] == 19900 and pays["active_pro"] == 1 and pays["payments"][0]["email"] == "u@x.com"


def test_renewing_adds_to_remaining_time(env):
    conn = db.connect()
    now = datetime(2026, 12, 1, 10, 0)
    billing.extend_pro(conn, uid(), 30, now)
    until = billing.extend_pro(conn, uid(), 30, now + timedelta(days=10))
    assert until == now + timedelta(days=60)


def test_admin_grant_and_people_limit(env):
    admin, user, _ = env
    r = admin.post(f"/api/admin/users/{uid()}/pro", json={"days": 14}).json()
    assert datetime.fromisoformat(r["pro_until"]) > datetime.now() + timedelta(days=13)
    assert user.post(f"/api/admin/users/{uid()}/pro", json={"days": 14}).status_code == 403
    from agent import account
    conn = db.connect()
    assert api._people_cap(conn, account.context(conn, uid())) == 40


def test_order_service_down(env, monkeypatch):
    admin, user, _ = env
    turn_on(admin)
    monkeypatch.setattr(billing.requests, "post", lambda *a, **k: R(401, {}))
    r = user.post("/api/billing/order")
    assert r.status_code == 502 and "refused" in r.json()["detail"]


# ------------------------------------------------------------------ refunds (M3 of the 27 Nov launch audit)
def _hook(event: str, order_id: str, **payment):
    body = json.dumps({"event": event, "payload": {"payment": {"entity": {"id": "pay_1", "order_id": order_id,
                                                                            **payment}}}}).encode()
    good = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
    return TestClient(api.app).post("/api/billing/webhook", content=body, headers={"x-razorpay-signature": good})


def _paid_order(admin, user):
    turn_on(admin)
    o = user.post("/api/billing/order").json()
    assert _hook("order.paid", o["order_id"]).status_code == 200
    assert user.get("/api/billing").json()["pro"]
    return o["order_id"]


def test_full_refund_takes_pro_back_once(env):
    admin, user, _ = env
    order = _paid_order(admin, user)
    for _ in range(2):  # Razorpay may deliver the same event twice
        _hook("refund.processed", order, amount=19900, amount_refunded=19900, status="refunded")
    assert user.get("/api/billing").json()["pro"] is False
    row = db.connect().execute("SELECT status FROM payments WHERE order_id = ?", (order,)).fetchone()
    assert row["status"] == "refunded"


def test_refund_only_removes_that_pass(env):
    admin, user, _ = env
    order = _paid_order(admin, user)                       # pass 1: 30 days
    conn = db.connect()
    billing.extend_pro(conn, uid(), 30)                     # pass 2 bought later: 60 days in total
    before = billing.pro_until(conn, uid())
    _hook("refund.processed", order, amount=19900, amount_refunded=19900, status="refunded")
    after = billing.pro_until(db.connect(), uid())
    assert timedelta(days=29) < before - after <= timedelta(days=30, seconds=5)
    assert user.get("/api/billing").json()["pro"]            # still has the other pass


def test_partial_refund_keeps_pro(env):
    admin, user, _ = env
    order = _paid_order(admin, user)
    _hook("refund.processed", order, amount=19900, amount_refunded=5000, status="captured")
    assert user.get("/api/billing").json()["pro"]
    row = db.connect().execute("SELECT status FROM payments WHERE order_id = ?", (order,)).fetchone()
    assert row["status"] == "partially_refunded"


def test_refund_for_unknown_order_is_ignored(env):
    r = _hook("refund.processed", "order_not_ours", amount=100, amount_refunded=100, status="refunded")
    assert r.status_code == 200
