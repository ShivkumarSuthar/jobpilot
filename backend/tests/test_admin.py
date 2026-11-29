"""Admin tools: users search and detail, pass actions, revenue, plan editing, audit log, announcements.
No network: AI key checks and Razorpay are not called."""
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, db, mailer, plans, security


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(api, "verify_api_key", lambda k: None)
    monkeypatch.setattr(plans, "_applied", None)
    monkeypatch.setattr(plans, "PLANS", dict(plans.DEFAULT_PLANS))
    monkeypatch.setattr(plans, "PACKS", dict(plans.DEFAULT_PACKS))
    api.LIMITER.fails.clear()
    admin = signup("boss@x.com")
    return admin


def signup(email: str) -> TestClient:
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": email.split("@")[0].title(), "email": email,
                                             "password": "password123"}).status_code == 200
    return c


def make_user(email: str) -> None:
    """Straight into the database (many sign-ups from one address would hit the sign-up rate limit)."""
    from agent import account
    account.signup(db.connect(), email, email.split("@")[0].title(), "password123")


def uid(email: str) -> int:
    return db.user_by_email(db.connect(), email)["id"]


def test_users_search_filter_and_paging(env):
    for i in range(5):
        make_user(f"user{i}@x.com")
    make_user("asha@acme.in")
    conn = db.connect()
    plans.add_pass(conn, uid("user1@x.com"), "max")
    plans.add_pass(conn, uid("user2@x.com"), "sprint")
    r = env.get("/api/admin/users?limit=3").json()
    assert r["total"] == 7 and len(r["users"]) == 3 and r["users"][0]["email"] == "asha@acme.in"  # newest first
    assert env.get("/api/admin/users?limit=3&offset=6").json()["users"][0]["email"] == "boss@x.com"
    assert [u["email"] for u in env.get("/api/admin/users?q=acme").json()["users"]] == ["asha@acme.in"]
    assert {u["email"] for u in env.get("/api/admin/users?status=paid").json()["users"]} == {"user1@x.com", "user2@x.com"}
    assert [u["email"] for u in env.get("/api/admin/users?plan=sprint").json()["users"]] == ["user2@x.com"]
    assert env.get("/api/admin/users?plan=free").json()["total"] == 5
    assert [u["email"] for u in env.get("/api/admin/users?status=admin").json()["users"]] == ["boss@x.com"]


def test_user_detail_and_support_actions(env):
    signup("u@x.com")
    u = uid("u@x.com")
    plans.add_pass(db.connect(), u, "base")
    d = env.get(f"/api/admin/users/{u}").json()
    assert d["user"]["plan"] == "base" and d["usage"]["plan"]["code"] == "base" and len(d["passes"]) == 1
    mailer.OUTBOX.clear()
    assert env.post(f"/api/admin/users/{u}/resend-verification").json()["ok"]
    assert "Confirm your email" in mailer.OUTBOX[-1]["Subject"]
    assert env.post(f"/api/admin/users/{u}/verify").json()["email_verified"] is True
    assert env.post(f"/api/admin/users/{u}/resend-verification").status_code == 400
    assert env.post(f"/api/admin/users/{u}/reset-password").json()["ok"]
    assert "Reset your ApplyAlter password" in mailer.OUTBOX[-1]["Subject"]
    actions = [a["action"] for a in env.get(f"/api/admin/users/{u}").json()["audit"]]
    assert actions == ["send_password_reset", "verify_email", "resend_verification"]


def test_delete_user_needs_the_email(env):
    signup("gone@x.com")
    g = uid("gone@x.com")
    r = env.request("DELETE", f"/api/admin/users/{g}", json={"confirm_email": "wrong@x.com"})
    assert r.status_code == 400
    assert env.request("DELETE", f"/api/admin/users/{g}", json={"confirm_email": "GONE@x.com"}).json()["ok"]
    assert db.user_by_id(db.connect(), g) is None
    me = uid("boss@x.com")
    assert env.request("DELETE", f"/api/admin/users/{me}", json={"confirm_email": "boss@x.com"}).status_code == 400
    assert env.get("/api/admin/audit").json()[0]["action"] == "delete_user"


def test_end_and_extend_pass_keep_later_passes_back_to_back(env):
    signup("u@x.com")
    u = uid("u@x.com")
    conn = db.connect()
    first = plans.add_pass(conn, u, "max")
    second = plans.add_pass(conn, u, "max")                       # starts when the first ends
    assert env.post(f"/api/admin/passes/{first['id']}/extend", json={"days": 3}).status_code == 200
    rows = {r["id"]: r for r in db.connect().execute("SELECT * FROM passes")}
    assert rows[second["id"]]["starts_at"] == rows[first["id"]]["ends_at"]
    gap = datetime.fromisoformat(rows[first["id"]]["ends_at"]) - datetime.now()
    assert timedelta(days=9, hours=23) < gap <= timedelta(days=10)
    assert env.post(f"/api/admin/passes/{first['id']}/end").status_code == 200
    cur = plans.current_pass(db.connect(), u)
    assert cur["id"] == second["id"]                              # the next pass moved up to start now
    assert env.post(f"/api/admin/passes/{first['id']}/end").status_code == 404


def test_record_a_refund_made_in_razorpay(env):
    signup("u@x.com")
    u = uid("u@x.com")
    conn = db.connect()
    conn.execute("INSERT INTO payments (user_id, order_id, amount_paise, days, status, created_at, paid_at, item) "
                 "VALUES (?, 'order_1', 34900, 7, 'paid', ?, ?, 'max')", (u, "2026-11-28T10:00:00", "2026-11-28T10:00:00"))
    conn.commit()
    plans.add_pass(conn, u, "max", amount_paise=34900, order_id="order_1")
    assert env.post("/api/admin/payments/order_1/refunded").json()["ok"]
    assert plans.current_pass(db.connect(), u) is None
    assert env.post("/api/admin/payments/order_1/refunded").status_code == 400


def test_revenue_numbers(env):
    make_user("ana@x.com")
    make_user("bob@x.com")
    a, b = uid("ana@x.com"), uid("bob@x.com")
    conn = db.connect()
    now = datetime.now().isoformat(timespec="seconds")
    for user, order, paise, item in ((a, "o1", 59900, "sprint"), (a, "o2", 59900, "sprint"), (b, "o3", 1900, "score10")):
        conn.execute("INSERT INTO payments (user_id, order_id, amount_paise, days, status, created_at, paid_at, item) "
                     "VALUES (?,?,?,14,'paid',?,?,?)", (user, order, paise, now, now, item))
    conn.commit()
    plans.add_pass(conn, a, "sprint", amount_paise=59900)
    plans.add_pass(conn, a, "sprint", amount_paise=59900)

    class Cost:
        calls, input_tokens, output_tokens, usd = 1, 1, 1, 1.0

    db.record_usage(conn, a, "resume", "platform", cost=Cost())
    r = env.get("/api/admin/revenue").json()
    m = r["month"]
    assert m["sales"] == 1217.0 and m["ai_cost"] == 94.0
    assert m["razorpay_fees"] == round(1217 * 0.0236, 2)
    assert m["profit"] == round(1217 - m["razorpay_fees"] - 94, 2)
    assert {x["item"]: x["sold"] for x in r["by_item"]} == {"sprint": 2, "score10": 1}
    assert r["users"] == 2 and r["paying_ever"] == 1 and r["conversion_pct"] == 50.0 and r["renewal_pct"] == 100.0
    assert len(r["series"]) == 30 and r["series"][-1]["revenue"] == 1217.0


def test_admin_edits_plans_and_it_applies(env):
    signup("u@x.com")
    r = env.put("/api/admin/plans", json={"plans": {"max": {"price_inr": 399, "applications": 30},
                                                    "free": {"score_per_day": 2}},
                                          "packs": {"score10": {"price_inr": 29}}})
    assert r.status_code == 200
    row = next(p for p in r.json()["plans"] if p["code"] == "max")
    assert row["values"]["price_inr"] == 399 and row["defaults"]["price_inr"] == 349
    conn = db.connect()
    assert plans.quote(conn, uid("u@x.com"), "max")["amount_paise"] == 39900
    assert plans.usage(conn, uid("u@x.com"))["score"]["per_day"] == 2
    legal = env.get("/api/public/legal").json()["billing"]
    assert next(p for p in legal["plans"] if p["code"] == "max")["price_inr"] == 399
    # back to the default: the override is dropped
    env.put("/api/admin/plans", json={"plans": {"max": {"price_inr": 349}}})
    assert db.get_setting(db.connect(), plans.CONFIG_KEY)["plans"]["max"] == {"applications": 30}
    assert env.put("/api/admin/plans", json={"plans": {"max": {"price_inr": 0}}}).status_code == 400
    assert env.put("/api/admin/plans", json={"plans": {"max": {"name": "X"}}}).status_code == 400
    assert env.get("/api/admin/audit").json()[0]["action"] == "plans"


def test_selling_needs_the_webhook_secret(env, monkeypatch):
    monkeypatch.delenv("RAZORPAY_WEBHOOK_SECRET", raising=False)
    r = env.put("/api/admin/settings", json={"billing_enabled": True})
    assert r.status_code == 400 and "webhook secret" in r.json()["detail"]
    assert env.put("/api/admin/keys", json={"razorpay_webhook_secret": "whsec_123"}).status_code == 200
    assert env.put("/api/admin/settings", json={"billing_enabled": True}).status_code == 200
    a = env.get("/api/admin/audit").json()[0]
    assert a["action"] == "settings" and "billing_enabled" in a["detail"]


def test_expensive_model_warning(env):
    env.put("/api/admin/keys", json={"anthropic_key": "sk-ant-api03-PLATFORMKEY99"})
    env.put("/api/admin/settings", json={"scoring_model": "claude-haiku-5-5", "writing_model": "claude-sonnet-5-5"})
    w = env.get("/api/admin/overview").json()["setup_warnings"]
    assert any("not Haiku 5.5" in x and "resumes and letters" in x for x in w)
    env.put("/api/admin/settings", json={"writing_model": "claude-haiku-5-5"})
    assert not any("not Haiku" in x for x in env.get("/api/admin/overview").json()["setup_warnings"])
    key_audit = [a for a in env.get("/api/admin/audit").json() if a["action"] == "key_set"]
    assert key_audit and key_audit[0]["detail"] == "anthropic_key" and "PLATFORMKEY" not in str(key_audit)


def test_announcement_banner_and_email(env):
    free = signup("free@x.com")
    paid = signup("paid@x.com")
    conn = db.connect()
    conn.execute("UPDATE users SET email_verified = 1")
    conn.commit()
    plans.add_pass(conn, uid("paid@x.com"), "max")
    mailer.OUTBOX.clear()
    r = env.post("/api/admin/announce", json={"text": "Launch offer: Max Sprint ₹449 this week", "link": "/settings#billing",
                                              "audience": "free", "email": True, "days": 3}).json()
    assert r["emails"] == 2                                       # free plan users: free@ and the admin, not paid@
    import time
    for _ in range(100):
        if len(mailer.OUTBOX) >= 2:
            break
        time.sleep(0.02)
    assert {m["To"] for m in mailer.OUTBOX} == {"free@x.com", "boss@x.com"}
    assert free.get("/api/announcement").json()["announcement"]["text"].startswith("Launch offer")
    assert paid.get("/api/announcement").json()["announcement"] is None   # audience: free plan only
    assert env.request("DELETE", "/api/admin/announce").json()["ok"]
    assert free.get("/api/announcement").json()["announcement"] is None
    assert env.post("/api/admin/announce", json={"text": "x x x", "link": "javascript:x"}).status_code == 400


def test_new_admin_routes_are_admin_only(env):
    u = signup("u@x.com")
    for method, path in (("GET", "/api/admin/revenue"), ("GET", "/api/admin/plans"), ("GET", "/api/admin/audit"),
                         ("GET", f"/api/admin/users/{uid('u@x.com')}"), ("POST", "/api/admin/announce")):
        assert u.request(method, path, json={}).status_code == 403



# ------------------------------------------------------------------ keys and email from the admin panel (no .env)
def test_email_and_secrets_come_from_the_admin_panel(env, monkeypatch):
    import hashlib
    import hmac
    import json
    from agent import platform_settings
    for var in ("SMTP_HOST", "APP_URL", "RAZORPAY_WEBHOOK_SECRET", "INBOUND_EMAIL_DOMAIN", "INBOUND_EMAIL_SECRET"):
        monkeypatch.delenv(var, raising=False)
    mailer.reset_cache()
    assert not mailer.is_configured() and mailer.app_url() == "http://localhost:3000"
    r = env.put("/api/admin/settings", json={"smtp_host": "smtp.resend.com", "smtp_port": 465, "smtp_user": "resend",
                                             "smtp_from": "ApplyAlter <hi@applyalter.in>",
                                             "inbound_email_domain": "Jobs.ApplyAlter.in"})
    assert r.status_code == 200 and r.json()["inbound_email_domain"] == "jobs.applyalter.in"
    assert env.put("/api/admin/keys", json={"smtp_password": "re_secret", "razorpay_webhook_secret": "whsec",
                                            "inbound_email_secret": "in_secret"}).status_code == 200
    status = env.get("/api/admin/keys").json()
    assert status["smtp_password"]["set"] and "re_secret" not in str(status)
    assert mailer.is_configured() and mailer._conf()["port"] == 465 and mailer._conf()["password"] == "re_secret"
    sent = []
    monkeypatch.setattr(mailer, "_deliver", lambda msg: sent.append(msg) or None)
    assert env.post("/api/admin/email/test").json() == {"ok": True, "to": "boss@x.com"}
    assert sent[0]["From"] == "ApplyAlter <hi@applyalter.in>"
    monkeypatch.setattr(mailer, "_deliver", lambda msg: "SMTPAuthenticationError: bad password")
    r = env.post("/api/admin/email/test")
    assert r.status_code == 400 and "bad password" in r.json()["detail"]
    assert env.put("/api/admin/settings", json={"app_url": "not a url"}).status_code == 400
    # the Razorpay webhook checks the secret saved in the admin panel
    body = json.dumps({"event": "order.paid", "payload": {"payment": {"entity": {"order_id": "nope"}}}}).encode()
    good = hmac.new(b"whsec", body, hashlib.sha256).hexdigest()
    assert TestClient(api.app).post("/api/billing/webhook", content=body,
                                    headers={"x-razorpay-signature": good}).status_code == 200
    # job-alert forwarding uses the domain and secret from the admin panel
    u = signup("u@x.com")
    # email is set up now, so the app waits for the confirmation link first
    assert u.get("/api/alerts").status_code == 403
    conn = db.connect()
    conn.execute("UPDATE users SET email_verified = 1 WHERE email = 'u@x.com'")
    conn.commit()
    conn.close()
    assert u.get("/api/alerts").json()["address"].endswith("@jobs.applyalter.in")
    assert TestClient(api.app).post("/api/alerts/inbound", headers={"x-inbound-secret": "wrong"},
                                    content=b"x").status_code == 403
    assert platform_settings.keys(db.connect())["inbound_email_secret"] == "in_secret"


# ------------------------------------------------------------------ first steps: confirm email, then choose a plan
@pytest.mark.plan_gate
def test_new_user_must_choose_a_plan_before_using_the_app():
    u = signup("newbie@x.com")
    assert u.get("/api/auth/me").json()["next_step"] == "choose_plan"
    r = u.get("/api/jobs")
    assert r.status_code == 403 and r.headers["x-next-step"] == "choose_plan"
    assert u.get("/api/billing").status_code == 200  # the plan page itself stays reachable
    assert u.post("/api/account/choose-free").json()["next_step"] is None
    assert u.get("/api/jobs").status_code == 200
    boss = signup("boss@x.com")  # admins are never stopped
    assert boss.get("/api/auth/me").json()["next_step"] is None
