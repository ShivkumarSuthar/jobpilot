"""Launch safety for the public, paid site (audit of 27 Nov 2026):
H1 verification can't be skipped on a public site, M1 site-wide daily AI budget, H4 contact details, setup warnings."""
import pytest
from fastapi.testclient import TestClient

from agent import account, api, db, mailer, platform_settings, providers, security


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(api, "verify_api_key", lambda k: None)
    for var in ("SMTP_HOST", "APP_URL", "COOKIE_SECURE", "RAZORPAY_WEBHOOK_SECRET"):
        monkeypatch.delenv(var, raising=False)
    return tmp_path


def signup(email):
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "N", "email": email, "password": "password123"}).status_code == 200
    return c


def ctx_of(email):
    conn = db.connect()
    return account.context(conn, db.user_by_email(conn, email)["id"])


def give_platform_ai(conn):
    platform_settings.set_key(conn, "anthropic_key", "sk-ant-platform")
    platform_settings.save_settings(conn, {"ai_provider": "claude"})


# ------------------------------------------------------------------ H1
def test_public_site_without_smtp_still_requires_verification(env, monkeypatch):
    monkeypatch.setenv("APP_URL", "https://jobpilot.example")
    signup("boss@x.com")
    signup("fake@x.com")
    give_platform_ai(db.connect())
    ctx = ctx_of("fake@x.com")
    assert ctx.verification_required and not ctx.email_verified
    assert providers.choose(ctx) is None
    assert providers.no_key_message(ctx) == providers.VERIFY_MSG


def test_laptop_without_smtp_skips_verification(env):
    signup("boss@x.com")
    signup("friend@x.com")
    give_platform_ai(db.connect())
    ctx = ctx_of("friend@x.com")
    assert not ctx.verification_required
    assert providers.choose(ctx).billing == "platform"


def test_cookie_secure_counts_as_public(env, monkeypatch):
    monkeypatch.setenv("COOKIE_SECURE", "true")
    assert mailer.is_public_deployment()


def test_own_key_never_needs_verification(env, monkeypatch):
    monkeypatch.setenv("APP_URL", "https://jobpilot.example")
    signup("boss@x.com")
    signup("fake@x.com")
    conn = db.connect()
    account.set_key(conn, db.user_by_email(conn, "fake@x.com")["id"], "gemini_key", "AIza-own")  # default provider
    assert providers.choose(ctx_of("fake@x.com")).billing == "own"


# ------------------------------------------------------------------ M1
def spend(conn, uid, usd):
    conn.execute("INSERT INTO usage (user_id, kind, billing, cost_usd, created_at) VALUES (?, 'run', 'platform', ?, ?)",
                 (uid, usd, db.today() + "T09:00:00"))
    conn.commit()


def test_daily_budget_stops_platform_ai(env):
    signup("boss@x.com")
    signup("u@x.com")
    conn = db.connect()
    give_platform_ai(conn)
    platform_settings.save_settings(conn, {"platform_daily_budget_usd": 2})
    uid = db.user_by_email(conn, "u@x.com")["id"]
    assert providers.choose(ctx_of("u@x.com")).billing == "platform"
    spend(conn, uid, 2.5)                                   # whole site, any user
    ctx = ctx_of("u@x.com")
    assert providers.choose(ctx) is None
    assert providers.no_key_message(ctx) == providers.BUDGET_MSG


def test_budget_zero_means_no_cap(env):
    signup("boss@x.com")
    conn = db.connect()
    give_platform_ai(conn)
    platform_settings.save_settings(conn, {"platform_daily_budget_usd": 0})
    spend(conn, 1, 999)
    assert providers.choose(ctx_of("boss@x.com")) is not None


def test_budget_does_not_block_own_key(env):
    signup("boss@x.com")
    conn = db.connect()
    give_platform_ai(conn)
    platform_settings.save_settings(conn, {"platform_daily_budget_usd": 1})
    spend(conn, 1, 5)
    account.set_key(conn, 1, "gemini_key", "AIza-own")
    conn2 = db.connect()
    cfg = account.context(conn2, 1).cfg
    cfg["ai"]["provider"] = "gemini"
    account.save_config(conn2, 1, cfg)
    assert providers.choose(ctx_of("boss@x.com")).billing == "own"


def test_budget_default_is_on():
    assert platform_settings.DEFAULTS["platform_daily_budget_usd"] > 0


# ------------------------------------------------------------------ H4 contact details
def test_contact_details_saved_and_public(env):
    admin = signup("boss@x.com")
    r = admin.put("/api/admin/settings", json={"operator_name": "Asha Labs", "contact_email": "help@asha.in",
                                               "operator_phone": "+91 98765 43210",
                                               "operator_address": "12 MG Road, Jaipur 302001"})
    assert r.status_code == 200, r.text
    info = TestClient(api.app).get("/api/public/legal").json()      # no login
    assert info["operator_phone"] == "+91 98765 43210" and "Jaipur" in info["operator_address"]


def test_bad_phone_rejected(env):
    admin = signup("boss@x.com")
    assert admin.put("/api/admin/settings", json={"operator_phone": "call me maybe"}).status_code == 400


# ------------------------------------------------------------------ setup warnings
def test_setup_warnings_for_public_paid_site(env, monkeypatch):
    monkeypatch.setenv("APP_URL", "https://jobpilot.example")
    admin = signup("boss@x.com")
    conn = db.connect()
    give_platform_ai(conn)
    platform_settings.save_settings(conn, {"billing_enabled": True, "platform_daily_budget_usd": 0})
    warnings = " ".join(admin.get("/api/admin/overview").json()["setup_warnings"])
    for expected in ("SMTP", "daily AI budget", "RAZORPAY_WEBHOOK_SECRET", "phone"):
        assert expected in warnings


def test_no_warnings_on_a_laptop_without_platform_ai(env):
    admin = signup("boss@x.com")
    assert admin.get("/api/admin/overview").json()["setup_warnings"] == []
