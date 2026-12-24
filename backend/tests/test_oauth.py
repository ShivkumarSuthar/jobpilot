"""Continue with Google (GitHub/LinkedIn were removed). The provider's server is faked; no network."""
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient

from agent import api, db, oauth, platform_settings, security


@pytest.fixture()
def app_env(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    return tmp_path


class FakeResp:
    def __init__(self, data, status=200):
        self.data, self.status_code = data, status

    def json(self):
        return self.data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise oauth.requests.HTTPError(str(self.status_code))


def fake_provider(monkeypatch, *, userinfo=None, token="tok"):
    seen = {}

    def post(url, **kw):
        seen["token_request"] = kw["data"]
        return FakeResp({"access_token": token} if token else {"error": "bad_verification_code"})

    def get(url, **kw):
        return FakeResp(userinfo or {})

    monkeypatch.setattr(oauth.requests, "post", post)
    monkeypatch.setattr(oauth.requests, "get", get)
    return seen


def setup_provider(pid="google"):
    conn = db.connect()
    platform_settings.set_key(conn, f"{pid}_client_id", f"{pid}-id")
    platform_settings.set_key(conn, f"{pid}_client_secret", f"{pid}-secret")


def start(c: TestClient, pid="google", next_path=None):
    r = c.get(f"/api/auth/oauth/{pid}/start" + (f"?next={next_path}" if next_path else ""), follow_redirects=False)
    assert r.status_code == 303, r.text
    return parse_qs(urlparse(r.headers["location"]).query)


def callback(c: TestClient, state, pid="google", code="abc"):
    return c.get(f"/api/auth/oauth/{pid}/callback", params={"code": code, "state": state}, follow_redirects=False)


def test_no_buttons_until_keys_are_set(app_env):
    c = TestClient(api.app)
    assert c.get("/api/auth/oauth/providers").json() == {"providers": []}
    r = c.get("/api/auth/oauth/google/start", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("/login?oauth_error=")
    setup_provider("google")
    assert c.get("/api/auth/oauth/providers").json() == {"providers": [{"id": "google", "name": "Google"}]}


def test_google_signup_creates_verified_account(app_env, monkeypatch):
    setup_provider("google")
    seen = fake_provider(monkeypatch, userinfo={"email": "New@Gmail.com", "email_verified": True, "name": "Asha"})
    c = TestClient(api.app)
    q = start(c, next_path="/jobs")
    assert q["client_id"] == ["google-id"]
    assert q["redirect_uri"] == ["http://testserver/api/auth/oauth/google/callback"]
    r = callback(c, q["state"][0])
    assert r.status_code == 303 and r.headers["location"] == "/jobs"
    assert seen["token_request"]["client_secret"] == "google-secret"
    me = c.get("/api/auth/me").json()
    assert me["email"] == "new@gmail.com" and me["name"] == "Asha" and me["email_verified"] and me["role"] == "user"
    assert me["coins"] == 100  # welcome coins, like an email signup
    # no password: email login is impossible until a reset sets one
    assert TestClient(api.app).post("/api/auth/login", json={"email": "new@gmail.com", "password": "!"}).status_code == 401


def test_existing_account_logs_in(app_env, monkeypatch):
    c0 = TestClient(api.app)
    assert c0.post("/api/auth/signup", json={"name": "Ravi", "email": "ravi@x.com", "password": "password123"}).status_code == 200
    setup_provider("google")
    fake_provider(monkeypatch, userinfo={"email": "Ravi@x.com", "email_verified": True, "name": "Someone Else"})
    c = TestClient(api.app)
    r = callback(c, start(c)["state"][0])
    assert r.headers["location"] == "/dashboard"
    me = c.get("/api/auth/me").json()
    assert me["email"] == "ravi@x.com" and me["name"] == "Ravi" and me["email_verified"]
    assert db.count_users(db.connect()) == 1


def test_unverified_email_is_refused(app_env, monkeypatch):
    setup_provider("google")
    fake_provider(monkeypatch, userinfo={"email": "x@y.com", "email_verified": False})
    c = TestClient(api.app)
    r = callback(c, start(c)["state"][0])
    assert r.headers["location"].startswith("/login?oauth_error=")
    assert c.get("/api/auth/me").status_code == 401
    assert db.user_by_email(db.connect(), "x@y.com") is None


def test_state_must_come_from_this_browser(app_env, monkeypatch):
    setup_provider("google")
    fake_provider(monkeypatch, userinfo={"email": "v@x.com", "email_verified": True})
    attacker = TestClient(api.app)
    state = start(attacker)["state"][0]
    victim = TestClient(api.app)  # no state cookie
    assert callback(victim, state).headers["location"].startswith("/login?oauth_error=")
    assert callback(victim, "forged").headers["location"].startswith("/login?oauth_error=")
    assert victim.get("/api/auth/me").status_code == 401


def test_open_redirect_blocked_and_admin_lands_on_admin(app_env, monkeypatch):
    setup_provider("google")
    fake_provider(monkeypatch, userinfo={"email": "boss@x.com", "email_verified": True, "name": "Boss"})
    c = TestClient(api.app)
    r = callback(c, start(c, next_path="//evil.com")["state"][0])
    assert r.headers["location"] == "/admin"  # an ADMIN_EMAILS address; //evil.com became the default
    assert c.get("/api/auth/me").json()["role"] == "admin"


def test_signups_closed_and_cancel(app_env, monkeypatch):
    setup_provider("google")
    conn = db.connect()
    platform_settings.save_settings(conn, {"signup_open": False})
    fake_provider(monkeypatch, userinfo={"email": "late@x.com", "email_verified": True})
    c = TestClient(api.app)
    assert "closed" in callback(c, start(c)["state"][0]).headers["location"]
    r = c.get("/api/auth/oauth/google/callback", params={"error": "access_denied"}, follow_redirects=False)
    assert "cancelled" in r.headers["location"]


def test_bad_code_shows_error(app_env, monkeypatch):
    setup_provider("google")
    fake_provider(monkeypatch, token=None)
    c = TestClient(api.app)
    loc = callback(c, start(c)["state"][0]).headers["location"]
    assert loc.startswith("/login?oauth_error=") and "bad_verification_code" not in loc  # users see no codes
    from agent import errors
    assert any("bad_verification_code" in e["message"] for e in errors.recent(db.connect()))


@pytest.mark.parametrize("bad", ["//evil.com", "/\\evil.com", "/\\/evil.com", "/\tevil", "/a\nb", "https://evil.com", "", None])
def test_safe_next_refuses_other_sites(bad):
    from agent.oauth import safe_next

    assert safe_next(bad) == "/dashboard"


def test_safe_next_keeps_own_paths():
    from agent.oauth import safe_next

    assert safe_next("/jobs?tab=new") == "/jobs?tab=new"


def test_github_and_linkedin_are_gone(app_env):
    """Removed (user, 2026-12-24): no button, and their old start/callback addresses are refused."""
    assert set(oauth.PROVIDERS) == {"google"}
    c = TestClient(api.app)
    for pid in ("github", "linkedin"):
        assert c.get(f"/api/auth/oauth/{pid}/start", follow_redirects=False).status_code in (303, 404)
        r = c.get(f"/api/auth/oauth/{pid}/start", follow_redirects=False)
        assert "github.com" not in r.headers.get("location", "") and "linkedin.com" not in r.headers.get("location", "")
