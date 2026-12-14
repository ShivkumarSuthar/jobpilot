"""Where users are (agent/geo.py, from the IP, offline) and how they found us (first visit: utm / referrer)."""
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import account, api, db, geo, mailer, security

PLACES = {"49.36.1.1": {"country": "IN", "region": "Maharashtra", "city": "Pune"},
          "106.51.1.1": {"country": "IN", "region": "Karnataka", "city": "Bengaluru"},
          "5.31.1.1": {"country": "AE", "region": "Dubai", "city": "Dubai"}}


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)
    monkeypatch.setattr(geo, "lookup", lambda ip: PLACES.get(ip))
    monkeypatch.setattr(api, "_is_local", lambda host: True)  # trust X-Forwarded-For, as behind our proxy
    monkeypatch.setattr(geo, "is_local", lambda host: True)
    return tmp_path


def client(ip: str) -> TestClient:
    return TestClient(api.app, headers={"X-Forwarded-For": ip})


def signup(email: str, ip: str = "49.36.1.1") -> TestClient:
    c = client(ip)
    assert c.post("/api/auth/signup", json={"name": "T", "email": email, "password": "password123"}).status_code == 200
    return c


def row(email: str):
    return db.connect().execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()


# ------------------------------------------------------------------ location
def test_signup_and_login_save_the_place_not_the_ip(env):
    signup("u@x.com", "49.36.1.1")
    r = row("u@x.com")
    assert (r["signup_city"], r["signup_region"], r["signup_country"]) == ("Pune", "Maharashtra", "IN")
    assert r["last_city"] == "Pune"
    assert "49.36.1.1" not in str(dict(r).values())

    c = client("106.51.1.1")
    assert c.post("/api/auth/login", json={"email": "u@x.com", "password": "password123"}).status_code == 200
    r = row("u@x.com")
    assert r["signup_city"] == "Pune" and r["last_city"] == "Bengaluru"  # sign-up place stays


def test_unknown_or_private_address_saves_nothing(env):
    signup("u@x.com", "127.0.0.1")
    assert row("u@x.com")["signup_country"] is None


def test_active_user_location_refreshes_hourly(env):
    c = signup("u@x.com", "49.36.1.1")
    conn = db.connect()
    conn.execute("UPDATE users SET last_seen_at = ?", ((datetime.now() - timedelta(hours=2)).isoformat(),))
    conn.commit()
    c.headers["X-Forwarded-For"] = "5.31.1.1"
    assert c.get("/api/stats").status_code == 200
    assert row("u@x.com")["last_country"] == "AE"


def test_oauth_signup_saves_the_place(env):
    conn = db.connect()
    uid, new = account.oauth_login(conn, "g@x.com", "G")
    geo.remember(conn, uid, "106.51.1.1", signup=new)
    assert row("g@x.com")["signup_city"] == "Bengaluru"


def test_lookup_without_the_file_is_quiet(tmp_path, monkeypatch):
    monkeypatch.setenv("GEOIP_DB", str(tmp_path / "missing.mmdb"))
    assert geo.lookup("8.8.8.8") is None and geo.lookup("not-an-ip") is None and not geo.available()


def test_label():
    assert geo.label("Pune", "Maharashtra", "IN") == "Pune, Maharashtra"
    assert geo.label("Dubai", "Dubai", "AE") == "Dubai, AE"
    assert geo.label(None, None, None) == ""


def test_months_to_try_rolls_back_a_month():
    from datetime import date

    assert geo._months_to_try(date(2027, 1, 1)) == ["2027-01", "2026-12"]


# ------------------------------------------------------------------ source
def test_first_touch_saved_once_and_cleaned(env):
    c = signup("u@x.com")
    r = c.post("/api/auth/first-touch", json={"source": "LinkedIn Post!", "medium": "social", "campaign": "Dec Launch",
                                               "referrer": "www.linkedin.com", "landing": "/ats-checker?x=1"})
    assert r.json()["saved"] is True
    u = row("u@x.com")
    assert (u["signup_source"], u["signup_medium"], u["signup_campaign"]) == ("linkedin_post", "social", "dec_launch")
    assert (u["signup_referrer"], u["signup_landing"]) == ("www.linkedin.com", "/ats-checker")
    assert c.post("/api/auth/first-touch", json={"source": "google"}).json()["saved"] is False
    assert row("u@x.com")["signup_source"] == "linkedin_post"


def test_first_touch_ignored_for_old_accounts(env):
    c = signup("u@x.com")
    conn = db.connect()
    conn.execute("UPDATE users SET created_at = ?", ((datetime.now() - timedelta(days=5)).isoformat(),))
    conn.commit()
    assert c.post("/api/auth/first-touch", json={"source": "google"}).json()["saved"] is False


def test_first_touch_rejects_a_bad_landing_path(env):
    c = signup("u@x.com")
    c.post("/api/auth/first-touch", json={"source": "google", "landing": "//evil.com/x"})
    assert row("u@x.com")["signup_landing"] is None


# ------------------------------------------------------------------ admin
def test_admin_insights_and_user_list(env):
    admin = signup("boss@x.com", "49.36.1.1")
    a = signup("u1@x.com", "49.36.1.1")
    a.post("/api/auth/first-touch", json={"source": "google", "medium": "organic"})
    b = signup("u2@x.com", "106.51.1.1")
    b.post("/api/auth/first-touch", json={"source": "whatsapp", "medium": "social"})
    signup("u3@x.com", "5.31.1.1")
    ins = admin.get("/api/admin/signup-insights?days=30").json()
    assert ins["total"] == 3 and ins["located"] == 3  # the admin is left out
    assert {s["key"]: s["n"] for s in ins["by_state"]} == {"Maharashtra": 1, "Karnataka": 1}
    assert {s["key"]: s["n"] for s in ins["by_country"]} == {"IN": 2, "AE": 1}
    assert {s["key"]: s["n"] for s in ins["by_source"]} == {"google": 1, "whatsapp": 1, "(unknown)": 1}
    assert "DB-IP" in ins["attribution"]

    users = admin.get("/api/admin/users?q=bengaluru").json()["users"]
    assert [u["email"] for u in users] == ["u2@x.com"]
    assert users[0]["signup_location"] == "Bengaluru, Karnataka" and users[0]["source"] == "whatsapp"
