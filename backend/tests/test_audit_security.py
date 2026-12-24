"""Fixes from the 2026-12-24 product audit (PRODUCT-AUDIT-2026-12.md): 2-step login for admins only, the reset
link not skipping it, the daily cap on wrong codes, logged-out cookies on /api/events, no IP kept, the Word-file
guards, the job list for the Tracker, the extension's POST lookup, the trusted IP header, test-only bcrypt rounds."""
import io
import zipfile

import pytest
from fastapi.testclient import TestClient

from agent import account, activity, api, autofix, db, docx_fill, geo, mailer, security
from tests.test_auth_email import link_token
from tests.test_mfa import env, login, signup, turn_on  # noqa: F401 - env is a fixture

ADMIN, USER = "boss@x.com", "u@x.com"


def _conn():
    return db.connect()


# ------------------------------------------------------------------ 2-step login: admins only
def test_regular_users_cannot_turn_on_2fa(env):
    c = TestClient(api.app)
    signup(c, ADMIN)
    u = TestClient(api.app)
    signup(u, USER)
    for path in ("setup", "enable", "recovery-codes"):
        r = u.post(f"/api/account/mfa/{path}", json={"code": "123456"})
        assert r.status_code == 403 and "admin" in r.json()["detail"]


def test_old_user_2fa_is_ignored_and_cleared(env):
    c = TestClient(api.app)
    signup(c, ADMIN)
    u = TestClient(api.app)
    uid = signup(u, USER)["id"]
    conn = _conn()
    db.update_user(conn, uid, totp_enabled=1, totp_secret="JBSWY3DPEHPK3PXP")
    # a user's leftover setup never asks for a code...
    r = TestClient(api.app).post("/api/auth/login", json={"email": USER, "password": "password123"})
    assert r.status_code == 200 and not r.json().get("mfa_required")
    # ...and the migration switches it off
    db._migrate(conn)
    row = db.user_auth_by_id(conn, uid)
    assert not row["totp_enabled"] and row["totp_secret"] is None
    conn.close()


def test_admin_still_needs_the_code(env):
    c = TestClient(api.app)
    signup(c, ADMIN)
    turn_on(c, env)
    c.post("/api/auth/logout")
    assert login(c, ADMIN)  # mfa_required + token


def test_reset_link_does_not_skip_admin_2fa(env, monkeypatch):
    c = TestClient(api.app)
    signup(c, ADMIN)
    secret, _ = turn_on(c, env)
    monkeypatch.setenv("SMTP_HOST", "smtp.example.com")  # after sign-up: with email set up, admin waits for a link
    monkeypatch.setattr(mailer, "_deliver", lambda msg: None)
    mailer.OUTBOX.clear()
    fresh = TestClient(api.app)
    fresh.post("/api/auth/forgot", json={"email": ADMIN})
    r = fresh.post("/api/auth/reset", json={"token": link_token("reset-password"), "password": "newpassword456"})
    assert r.status_code == 200 and r.json()["mfa_required"] is True
    assert fresh.get("/api/auth/me").status_code == 401  # no session before the code
    env[0] += 30
    r = fresh.post("/api/auth/mfa/verify", json={"mfa_token": r.json()["mfa_token"], "code": security.totp_code(secret)})
    assert r.status_code == 200
    assert fresh.get("/api/auth/me").json()["email"] == ADMIN


def test_ten_wrong_codes_stop_codes_for_the_day_and_tell_the_owner(env, monkeypatch):
    sent = []
    monkeypatch.setattr(account, "send_mfa_lockout_notice", lambda conn, uid: sent.append(uid))
    c = TestClient(api.app)
    signup(c, ADMIN)
    turn_on(c, env)
    c.post("/api/auth/logout")
    for i in range(10):
        api.MFA_USER_LIMITER.fails.clear()  # the 15-minute limit isn't what is tested here
        api.LIMITER.fails.clear()
        api.IP_LIMITER.fails.clear()
        r = c.post("/api/auth/mfa/verify", json={"mfa_token": login(c, ADMIN), "code": "000000"})
        assert r.status_code == 401, i
    assert len(sent) == 1
    api.MFA_USER_LIMITER.fails.clear()
    api.LIMITER.fails.clear()
    r = c.post("/api/auth/mfa/verify", json={"mfa_token": login(c, ADMIN), "code": "000000"})
    assert r.status_code == 429 and "tomorrow" in r.json()["detail"]


def test_limiter_forgets_old_keys():
    lim = api.LoginLimiter(window=60, max_fails=5)
    for i in range(499):
        lim.fail(f"k{i}")
    for k in list(lim.fails):
        lim.fails[k][0] -= 3600  # an hour old
    lim.fail("new")  # the 500th fail sweeps
    assert list(lim.fails) == ["new"]


# ------------------------------------------------------------------ open endpoints
def test_browser_errors_never_open_autofix_issues():
    assert "browser" in autofix._SKIP_SOURCES


def test_events_from_a_logged_out_cookie_are_dropped(env):
    c = TestClient(api.app)
    signup(c, USER)
    cookie = c.cookies.get("session")
    c.post("/api/auth/logout")
    activity._live.clear()
    r = TestClient(api.app, cookies={"session": cookie}).post(
        "/api/events", json={"sid": "visit12345", "active_seconds": 30, "events": [{"event": "view", "page": "/x"}]})
    assert r.status_code == 204
    activity.flush()
    conn = _conn()
    assert conn.execute("SELECT COUNT(*) FROM user_events WHERE event = 'view'").fetchone()[0] == 0
    conn.close()


def test_errors_keep_no_ip():
    from agent import errors

    detail = errors._context({"method": "GET", "path": "/x", "ip": "203.0.113.9", "agent": "UA"}, None)
    assert "203.0.113.9" not in detail


# ------------------------------------------------------------------ Word files
def _docx(parts: dict[str, str]) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in parts.items():
            z.writestr(name, text)
    return out.getvalue()


def test_zip_bomb_word_file_is_refused():
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", "a" * 70_000_000)  # 70 MB of one letter packs to ~70 KB
    with pytest.raises(docx_fill.DocxError, match="too large"):
        docx_fill._open(out.getvalue())


def test_word_file_printed_without_outside_links():
    rels = ('<Relationships>'
            '<Relationship Id="r1" Type="http://x/relationships/hyperlink" Target="https://linkedin.com/in/me" TargetMode="External"/>'
            '<Relationship Id="r2" Type="http://x/relationships/image" Target="http://169.254.169.254/latest" TargetMode="External"/>'
            '<Relationship Id="r3" Type="http://x/relationships/styles" Target="styles.xml"/>'
            '</Relationships>')
    doc = ('<w:document><w:r><w:instrText xml:space="preserve"> INCLUDETEXT "file:///data/secret.key" </w:instrText></w:r>'
           '<w:r><w:instrText> PAGE </w:instrText></w:r><w:fldSimple w:instr=" INCLUDEPICTURE http://x "/></w:document>')
    out = docx_fill._offline_copy(_docx({"word/_rels/document.xml.rels": rels, "word/document.xml": doc}))
    z = zipfile.ZipFile(io.BytesIO(out))
    new_rels, new_doc = z.read("word/_rels/document.xml.rels").decode(), z.read("word/document.xml").decode()
    assert "linkedin.com" in new_rels and "169.254" not in new_rels and "styles.xml" in new_rels
    assert "secret.key" not in new_doc and "INCLUDEPICTURE" not in new_doc and " PAGE " in new_doc


def test_office_gets_no_secrets(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://secret")
    monkeypatch.setenv("APP_SECRET", "x")
    env = docx_fill._office_env("/tmp/h")
    assert env["HOME"] == "/tmp/h" and "DATABASE_URL" not in env and "APP_SECRET" not in env


# ------------------------------------------------------------------ jobs: Tracker list and the extension lookup
def _add_jobs(conn, uid, n, status="new", **extra):
    for i in range(n):
        conn.execute("INSERT INTO jobs (user_id, job_key, title, company, url, status, fetched_at, tailored_resume) "
                     "VALUES (?, ?, ?, 'Co', ?, ?, '2026-12-01T00:00:00', ?)",
                     (uid, f"k-{status}-{i}-{extra.get('tailored') is not None}", f"Job {status} {i}",
                      f"https://x.com/{status}/{i}", status, extra.get("tailored")))
    conn.commit()


def test_tracker_list_has_every_tracked_job_past_300(env):
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    conn = _conn()
    _add_jobs(conn, uid, 320)
    _add_jobs(conn, uid, 2, "applied")
    _add_jobs(conn, uid, 1, "new", tailored='{"x": 1}')
    conn.close()
    assert len(c.get("/api/jobs").json()) == 300
    tracked = c.get("/api/jobs?tracked=1").json()
    assert len(tracked) == 2 and {j["status"] for j in tracked} == {"applied"}
    assert len(c.get("/api/jobs?tailored=1").json()) == 1
    assert len(c.get("/api/jobs?limit=5").json()) == 5


def test_extension_lookup_by_post_body(env):
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    conn = _conn()
    _add_jobs(conn, uid, 1)
    conn.close()
    r = c.post("/api/jobs/find", json={"url": "https://x.com/new/0?utm_source=a", "title": "", "company": ""})
    assert r.status_code == 200 and r.json()["id"]
    assert c.post("/api/jobs/find", json={"url": "https://mail.example.com/inbox"}).json() == {"id": None}
    # older extensions still use the GET
    assert c.get("/api/jobs/find", params={"url": "https://x.com/new/0"}).json()["id"]


# ------------------------------------------------------------------ client IP behind proxies
class _Req:
    def __init__(self, peer, headers):
        self.client = type("C", (), {"host": peer})()
        self.headers = headers


def test_trusted_ip_header(monkeypatch):
    req = _Req("172.18.0.5", {"x-forwarded-for": "76.76.21.1", "x-vercel-forwarded-for": "49.36.1.2"})
    assert geo.client_ip(req) == "76.76.21.1"  # not set: as before
    monkeypatch.setenv("TRUSTED_IP_HEADER", "x-vercel-forwarded-for")
    assert geo.client_ip(req) == "49.36.1.2"
    monkeypatch.setenv("TRUSTED_IP_SECRET", "s3cret")
    assert geo.client_ip(req) == "76.76.21.1"  # no proof from the proxy: ignored
    req.headers["x-applyalter-proxy"] = "s3cret"
    assert geo.client_ip(req) == "49.36.1.2"
    # straight from the internet (not our proxy): never believed
    assert geo.client_ip(_Req("8.8.8.8", req.headers)) == "8.8.8.8"


# ------------------------------------------------------------------ bcrypt rounds
def test_bcrypt_rounds_never_low_outside_tests(monkeypatch):
    monkeypatch.setenv("BCRYPT_ROUNDS", "4")
    assert security._bcrypt_rounds() == 4
    monkeypatch.delenv("APPLYALTER_TESTING")
    assert security._bcrypt_rounds() == 10
    monkeypatch.delenv("BCRYPT_ROUNDS")
    assert security._bcrypt_rounds() == 12
