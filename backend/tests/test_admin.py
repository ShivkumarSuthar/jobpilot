"""Admin tools: users search and detail, coins, revenue, coin prices, audit log, announcements.
No network: AI key checks and Razorpay are not called."""
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, coins, db, mailer, security


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(api, "verify_api_key", lambda k: None)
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


def buy(conn, email: str, n: int, order_id: str, paise: int = 19900) -> None:
    """A completed purchase as the app records it: the payment row and its sparks."""
    conn.execute("INSERT INTO payments (user_id, order_id, payment_id, amount_paise, days, status, created_at, paid_at, "
                 "item, coins) VALUES (?, ?, ?, ?, 0, 'paid', ?, ?, 'c199', ?)",
                 (uid(email), order_id, "pay_" + order_id, paise, db._now(), db._now(), n))
    coins.grant(conn, uid(email), n, "purchase", order_id=order_id)


def test_users_search_filter_and_paging(env):
    for i in range(5):
        make_user(f"user{i}@x.com")
    make_user("asha@acme.in")
    conn = db.connect()
    buy(conn, "user1@x.com", 1000, "o1")
    buy(conn, "user2@x.com", 450, "o2")
    r = env.get("/api/admin/users?limit=3").json()
    assert r["total"] == 7 and len(r["users"]) == 3 and r["users"][0]["email"] == "asha@acme.in"  # newest first
    assert env.get("/api/admin/users?limit=3&offset=6").json()["users"][0]["email"] == "boss@x.com"
    assert [u["email"] for u in env.get("/api/admin/users?q=acme").json()["users"]] == ["asha@acme.in"]
    assert {u["email"] for u in env.get("/api/admin/users?status=paid").json()["users"]} == {"user1@x.com", "user2@x.com"}
    assert env.get("/api/admin/users?status=free").json()["total"] == 5
    assert env.get("/api/admin/users?plan=free").json()["total"] == 5    # old links still work
    rows = {u["email"]: u for u in env.get("/api/admin/users").json()["users"]}
    assert rows["user1@x.com"]["coins"] == 1000 and rows["user1@x.com"]["paid"] is True
    assert {u["email"] for u in env.get("/api/admin/users?status=no_coins").json()["users"]} >= {"user0@x.com"}
    assert [u["email"] for u in env.get("/api/admin/users?status=admin").json()["users"]] == ["boss@x.com"]


def test_last_active_is_the_last_visit(env):
    """"Last active" is when they last used the app, not their last AI action (a browsing user has none)."""
    make_user("browser@x.com")
    conn = db.connect()
    conn.execute("UPDATE users SET last_seen_at = ? WHERE id = ?", ("2026-12-13T09:30:00", uid("browser@x.com")))
    conn.commit()
    rows = {u["email"]: u for u in env.get("/api/admin/users").json()["users"]}
    assert rows["browser@x.com"]["last_active"] == "2026-12-13T09:30:00"


def test_user_detail_and_support_actions(env):
    signup("u@x.com")
    u = uid("u@x.com")
    coins.grant(db.connect(), u, 500, "admin")
    d = env.get(f"/api/admin/users/{u}").json()
    assert d["user"]["coins"] == d["coins"]["balance"] == coins.DEFAULT_SIGNUP_COINS + 500
    assert {l["source"] for l in d["lots"]} == {"signup", "admin"} and d["history"][0]["kind"] == "admin"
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


def test_record_a_refund_made_in_razorpay(env):
    signup("u@x.com")
    u = uid("u@x.com")
    conn = db.connect()
    conn.execute("INSERT INTO payments (user_id, order_id, amount_paise, days, status, created_at, paid_at, item, "
                 "coins) VALUES (?, 'order_1', 19900, 0, 'paid', ?, ?, 'c199', 1000)",
                 (u, "2026-11-28T10:00:00", "2026-11-28T10:00:00"))
    conn.commit()
    coins.grant(conn, u, 1000, "purchase", order_id="order_1")
    assert env.post("/api/admin/payments/order_1/refunded").json()["ok"]
    assert coins.balance(db.connect(), u) == coins.DEFAULT_SIGNUP_COINS     # the bought coins are gone
    assert env.post("/api/admin/payments/order_1/refunded").status_code == 400


def test_revenue_numbers(env):
    make_user("ana@x.com")
    make_user("bob@x.com")
    a, b = uid("ana@x.com"), uid("bob@x.com")
    conn = db.connect()
    now = datetime.now().isoformat(timespec="seconds")
    for user, order, paise, item in ((a, "o1", 49900, "c499"), (a, "o2", 49900, "c499"), (b, "o3", 21900, "c199")):
        conn.execute("INSERT INTO payments (user_id, order_id, amount_paise, days, status, created_at, paid_at, item) "
                     "VALUES (?,?,?,0,'paid',?,?,?)", (user, order, paise, now, now, item))
    conn.commit()

    class Cost:
        calls, input_tokens, output_tokens, usd = 1, 1, 1, 1.0

    db.record_usage(conn, a, "resume", "platform", cost=Cost())
    r = env.get("/api/admin/revenue").json()
    m = r["month"]
    assert m["sales"] == 1217.0 and m["ai_cost"] == 94.0
    assert m["razorpay_fees"] == round(1217 * 0.0236, 2)
    assert m["profit"] == round(1217 - m["razorpay_fees"] - 94, 2)
    assert {x["item"]: x["sold"] for x in r["by_item"]} == {"c499": 2, "c199": 1}
    assert next(x for x in r["by_item"] if x["item"] == "c499")["name"] == "Pro (2,700 sparks)"
    assert r["users"] == 2 and r["paying_ever"] == 2 and r["conversion_pct"] == 100.0 and r["renewal_pct"] == 50.0
    assert len(r["series"]) == 30 and r["series"][-1]["revenue"] == 1217.0


def test_admin_edits_coin_prices_and_it_applies(env):
    u = signup("u@x.com")
    r = env.put("/api/admin/coins", json={"rates": {"resume": 5}, "packs": {"c199": {"price_inr": 249}},
                                          "signup_coins": 50})
    assert r.status_code == 200, r.text
    row = next(x for x in r.json()["rates"] if x["kind"] == "resume")
    assert row["coins"] == 5 and row["default"] == 3
    pack = next(x for x in r.json()["packs"] if x["code"] == "c199")
    assert pack["price_inr"] == 249 and pack["default_price_inr"] == 199
    assert r.json()["economics"]["rows"]                                  # real cost vs. price per action
    assert u.get("/api/billing").json()["coins"]["rates"]["resume"] == 5
    legal = env.get("/api/public/legal").json()["billing"]
    assert next(p for p in legal["packs"] if p["code"] == "c199")["price_inr"] == 249 and legal["signup_coins"] == 50
    # back to the default: the override is dropped
    env.put("/api/admin/coins", json={"rates": {"resume": 3}})
    assert "resume" not in db.get_setting(db.connect(), coins.CONFIG_KEY)["rates"]
    assert env.put("/api/admin/coins", json={"packs": {"c199": {"price_inr": 0}}}).status_code == 400
    assert env.put("/api/admin/coins", json={"rates": {"teleport": 1}}).status_code == 400
    assert env.get("/api/admin/audit").json()[0]["action"] == "coins"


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
    buy(conn, "paid@x.com", 1000, "o_paid")
    mailer.OUTBOX.clear()
    r = env.post("/api/admin/announce", json={"text": "Launch offer: Max Sprint ₹449 this week", "link": "/settings#billing",
                                              "audience": "free", "email": True, "days": 3}).json()
    assert r["emails"] == 2                                       # never bought coins: free@ and the admin
    import time
    for _ in range(100):
        if len(mailer.OUTBOX) >= 2:
            break
        time.sleep(0.02)
    assert {m["To"] for m in mailer.OUTBOX} == {"free@x.com", "boss@x.com"}
    assert {m.channel for m in mailer.OUTBOX} == {mailer.GENERAL}
    assert free.get("/api/announcement").json()["announcement"]["text"].startswith("Launch offer")
    assert paid.get("/api/announcement").json()["announcement"] is None   # audience: never bought coins
    assert env.request("DELETE", "/api/admin/announce").json()["ok"]
    assert free.get("/api/announcement").json()["announcement"] is None
    assert env.post("/api/admin/announce", json={"text": "x x x", "link": "javascript:x"}).status_code == 400


def test_new_admin_routes_are_admin_only(env):
    u = signup("u@x.com")
    for method, path in (("GET", "/api/admin/revenue"), ("GET", "/api/admin/coins"), ("GET", "/api/admin/audit"),
                         ("GET", f"/api/admin/users/{uid('u@x.com')}"), ("POST", "/api/admin/announce"),
                         ("GET", "/api/admin/expenses"), ("POST", "/api/admin/expenses"),
                         ("DELETE", "/api/admin/expenses/1")):
        assert u.request(method, path, json={}).status_code == 403


def test_manual_expenses_lower_profit(env):
    month = datetime.now().strftime("%Y-%m")
    today = datetime.now().strftime("%Y-%m-%d")
    r = env.post("/api/admin/expenses", json={"spent_on": today, "category": "  Domain ", "note": "applyalter.in",
                                              "amount": 899})
    assert r.status_code == 200 and r.json()["amount"] == 899 and r.json()["category"] == "Domain"
    env.post("/api/admin/expenses", json={"spent_on": today, "category": "Instagram ads", "amount": 1500.5})
    # bad input is refused
    assert env.post("/api/admin/expenses", json={"spent_on": today, "category": "   ", "amount": 10}).status_code == 422
    assert env.post("/api/admin/expenses", json={"spent_on": today, "category": "", "amount": 10}).status_code == 422
    assert env.post("/api/admin/expenses", json={"spent_on": "2026-02-30", "category": "other", "amount": 10}).status_code == 400
    assert env.post("/api/admin/expenses", json={"spent_on": today, "category": "other", "amount": 0}).status_code == 422

    listed = env.get(f"/api/admin/expenses?month={month}").json()
    assert listed["total"] == 2399.5 and listed["by_category"] == {"Domain": 899, "Instagram ads": 1500.5}
    assert [e["category"] for e in listed["expenses"]] == ["Instagram ads", "Domain"]  # newest first
    assert set(listed["categories"]) == {"Domain", "Instagram ads"}  # suggestions for the input

    m = env.get("/api/admin/revenue").json()["month"]
    assert m["expenses"] == 2399.5 and m["profit"] == round(-m["razorpay_fees"] - m["ai_cost"] - 2399.5, 2)

    first = listed["expenses"][-1]["id"]
    assert env.delete(f"/api/admin/expenses/{first}").status_code == 200
    assert env.delete(f"/api/admin/expenses/{first}").status_code == 404
    assert env.get("/api/admin/expenses").json()["total"] == 1500.5



# ------------------------------------------------------------------ keys and email from the admin panel (no .env)
def test_email_and_secrets_come_from_the_admin_panel(env, monkeypatch):
    import hashlib
    import hmac
    import json
    from agent import platform_settings
    for var in ("SMTP_HOST", "APP_URL", "RAZORPAY_WEBHOOK_SECRET", "INBOUND_EMAIL_DOMAIN", "INBOUND_EMAIL_SECRET"):
        monkeypatch.delenv(var, raising=False)
    mailer.reset_cache()
    assert not mailer.auth_configured() and mailer.app_url() == "http://localhost:3000"
    r = env.put("/api/admin/settings", json={"smtp_host": "smtp.resend.com", "smtp_port": 465, "smtp_user": "resend",
                                             "smtp_from": "ApplyAlter <hi@applyalter.in>",
                                             "inbound_email_domain": "Jobs.ApplyAlter.in"})
    assert r.status_code == 200 and r.json()["inbound_email_domain"] == "jobs.applyalter.in"
    assert env.put("/api/admin/keys", json={"smtp_password": "re_secret", "razorpay_webhook_secret": "whsec",
                                            "inbound_email_secret": "in_secret"}).status_code == 200
    status = env.get("/api/admin/keys").json()
    assert status["smtp_password"]["set"] and "re_secret" not in str(status)
    assert mailer.auth_configured() and mailer.general_configured() and mailer._conf()["port"] == 465 and mailer._conf()["password"] == "re_secret"
    sent = []
    monkeypatch.setattr(mailer, "_deliver", lambda msg: sent.append(msg) or None)
    r = env.post("/api/admin/email/test").json()  # no channel = the auth channel
    assert r["ok"] and r["to"] == "boss@x.com" and r["channel"] == "auth" and r["transport"] == "smtp"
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
    # email is set up now, so the forwarding address waits for the confirmation link (the page itself opens)
    r = u.get("/api/alerts")
    assert r.status_code == 200 and r.json()["address"] is None
    conn = db.connect()
    conn.execute("UPDATE users SET email_verified = 1 WHERE email = 'u@x.com'")
    conn.commit()
    conn.close()
    assert u.get("/api/alerts").json()["address"].endswith("@jobs.applyalter.in")
    assert TestClient(api.app).post("/api/alerts/inbound", headers={"x-inbound-secret": "wrong"},
                                    content=b"x").status_code == 403
    assert platform_settings.keys(db.connect())["inbound_email_secret"] == "in_secret"


# ------------------------------------------------------------------ first steps: no plan to choose
def test_new_user_goes_straight_in_with_welcome_coins():
    u = signup("newbie@x.com")
    me = u.get("/api/auth/me").json()
    assert me["next_step"] is None and me["coins"] == coins.DEFAULT_SIGNUP_COINS
    assert u.get("/api/jobs").status_code == 200
    u.get("/api/auth/me")                                         # the gift is given once
    assert coins.balance(db.connect(), uid("newbie@x.com")) == coins.DEFAULT_SIGNUP_COINS
    boss = signup("boss@x.com")  # admins are never stopped
    assert boss.get("/api/auth/me").json()["next_step"] is None


def test_admin_pays_coins_like_a_user(env, monkeypatch):
    """Admins get welcome coins and pay for AI like any user (balance, 402 when they run out), whichever home the
    "use as a normal user" switch picks, and the Admin page still works."""
    from types import SimpleNamespace

    from agent.sources import Job

    ai = SimpleNamespace(llm=SimpleNamespace(cost=SimpleNamespace(usd=0, calls=1, input_tokens=1, output_tokens=1,
                                                                  summary=lambda: "")),
                         scoring_model="m", writing_model="m", billing="platform", provider="claude")
    monkeypatch.setattr(api, "choose", lambda ctx: SimpleNamespace(provider="claude", billing="platform"))
    monkeypatch.setattr(api, "make_ai", lambda ctx: ai)
    monkeypatch.setattr(api, "score_job", lambda *a, **k: {"score": 70, "verdict": "good", "matching_skills": [],
                                                            "missing_skills": [], "reason": "", "red_flags": []})
    me = uid("boss@x.com")
    conn = db.connect()
    db.update_settings(conn, me, resume_text="Boss. React developer, 5 years, TypeScript, Node.js. " * 5)
    jobs = [db.insert_job(conn, me, Job("t", str(i), "React Dev", f"Acme {i}", "Pune", "u", "react"), [])
            for i in range(3)]

    assert env.get("/api/auth/me").json()["coins"] == coins.DEFAULT_SIGNUP_COINS   # welcome coins, like a user
    assert env.get("/api/stats").json()["coins"]["admin"] is False        # the app shows the balance, popups...
    assert env.post(f"/api/jobs/{jobs[0]}/score").status_code == 200
    assert coins.balance(db.connect(), me) == coins.DEFAULT_SIGNUP_COINS - 1   # charged

    r = env.post("/api/admin/act-as-user", json={"on": True}).json()
    assert r["act_as_user"] is True and r["coins"] == coins.DEFAULT_SIGNUP_COINS - 1   # same coins either way
    assert env.post(f"/api/jobs/{jobs[1]}/score").status_code == 200
    assert coins.balance(db.connect(), me) == coins.DEFAULT_SIGNUP_COINS - 2
    conn = db.connect()
    conn.execute("UPDATE coin_lots SET remaining = 0 WHERE user_id = ?", (me,))
    conn.commit()
    assert env.post(f"/api/jobs/{jobs[2]}/score").status_code == 402         # out of coins, like a user
    assert env.get("/api/admin/users").status_code == 200                    # the Admin page still works

    assert env.post("/api/admin/act-as-user", json={"on": False}).json()["act_as_user"] is False
    assert env.post(f"/api/jobs/{jobs[2]}/score").status_code == 402         # still paid: switch only moves home
    assert signup("u@x.com").post("/api/admin/act-as-user", json={"on": True}).status_code == 403


# ------------------------------------------------------------------ blog: scheduled posts and public pages
def test_blog_schedule_topics_and_pages(env):
    from datetime import timezone
    soon = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    for i in range(8):
        r = env.post("/api/admin/blog/posts", json={
            "title": f"Resume tip {i}", "status": "published", "content_html": "<p>Hello</p>",
            "category": "Resume Tips" if i % 2 else "Interview Prep",
            "published_at": f"2026-01-0{i + 1}T10:00:00Z"})
        assert r.status_code == 200, r.text
    later = env.post("/api/admin/blog/posts", json={"title": "Coming soon", "status": "published",
                                                    "content_html": "<p>x</p>", "published_at": soon})
    assert later.status_code == 200 and later.json()["published_at"] == soon
    env.post("/api/admin/blog/posts", json={"title": "Just a draft", "status": "draft", "content_html": "<p>x</p>"})

    pub = TestClient(api.app)
    p1 = pub.get("/api/public/blog/posts?page=1&per_page=6").json()
    assert p1["total"] == 8 and p1["pages"] == 2 and len(p1["posts"]) == 6  # no draft, no scheduled post
    assert p1["posts"][0]["title"] == "Resume tip 7"  # latest first
    assert sorted(p1["topics"]) == ["Interview Prep", "Resume Tips"]
    p2 = pub.get("/api/public/blog/posts?page=2&per_page=6").json()
    assert [p["title"] for p in p2["posts"]] == ["Resume tip 1", "Resume tip 0"]
    oldest = pub.get("/api/public/blog/posts?page=1&sort=oldest").json()
    assert oldest["posts"][0]["title"] == "Resume tip 0"
    topic = pub.get("/api/public/blog/posts?page=1&category=Resume%20Tips").json()
    assert topic["total"] == 4 and all(p["category"] == "Resume Tips" for p in topic["posts"])
    # a scheduled post can't be opened before its time
    assert pub.get(f"/api/public/blog/posts/{later.json()['slug']}").status_code == 404


def test_bulk_users_endpoint(env):
    emails = [f"bulk{i}@x.com" for i in range(3)]
    for e in emails:
        make_user(e)
    ids = [uid(e) for e in emails]
    me = uid("boss@x.com")

    r = env.post("/api/admin/users/bulk", json={"ids": ids, "action": "grant_coins", "coins": 50})
    assert r.status_code == 200 and r.json()["done"] == 3

    body = env.post("/api/admin/users/bulk", json={"ids": ids + [me], "action": "disable"}).json()
    assert body["done"] == 3 and [s["id"] for s in body["skipped"]] == [me]
    assert all(db.user_by_id(db.connect(), i)["disabled"] for i in ids)
    assert env.post("/api/admin/users/bulk", json={"ids": ids, "action": "disable"}).json()["done"] == 0

    assert env.post("/api/admin/users/bulk", json={"ids": ids, "action": "grant_coins"}).status_code == 400
    assert env.post("/api/admin/users/bulk", json={"ids": ids, "action": "delete"}).status_code == 400
    assert env.post("/api/admin/users/bulk", json={"ids": ids, "action": "delete", "confirm": "DELETE"}).json()["done"] == 3
    assert all(db.user_by_id(db.connect(), i) is None for i in ids)

    assert signup("plain@x.com").post("/api/admin/users/bulk", json={"ids": [me], "action": "verify"}).status_code == 403


def test_every_platform_key_can_be_saved_from_admin(env):
    """Each key in platform_settings.KEY_ENV is accepted by PUT /keys (one was missing and silently dropped)."""
    from agent import admin_api, platform_settings
    assert set(admin_api.PlatformKeys.model_fields) == set(platform_settings.KEY_ENV)
    assert env.put("/api/admin/keys", json={"msg91_auth_key": "abc123"}).status_code == 200
    assert platform_settings.key(db.connect(), "msg91_auth_key") == "abc123"
    assert env.put("/api/admin/keys", json={"no_such_key": "x"}).status_code == 422


def test_admin_responses_prevent_caching(env):
    """Admin endpoints must include strict no-cache headers so Refresh never reads proxy or browser caches."""
    for path in ("/api/admin/overview", "/api/admin/users", "/api/admin/audit"):
        res = env.get(path)
        assert res.status_code == 200
        cc = res.headers.get("cache-control", "").lower()
        assert "no-store" in cc and "no-cache" in cc
        assert res.headers.get("pragma", "").lower() == "no-cache"
