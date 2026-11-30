"""Delete my account / download my data / legal info."""
from fastapi.testclient import TestClient

from agent import api, db, platform_settings
from agent.sources import Job
from tests.test_api import client, signup  # noqa: F401  (fixture)


def test_export_has_my_data_but_no_secrets(client):  # noqa: F811
    a = signup(client, "a@x.com")
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    db.insert_job(conn, uid, Job("t", "1", "Dev", "Acme", "Pune", "u", "python"), [])
    db.update_settings(conn, uid, resume_text="My resume")
    r = a.get("/api/account/export")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    data = r.json()
    assert data["account"]["email"] == "a@x.com" and "password_hash" not in data["account"]
    assert data["settings"]["resume_text"] == "My resume"
    assert "gemini_key" not in data["settings"] and "api_keys_saved" not in data
    assert len(data["jobs"]) == 1


def test_delete_account(client):  # noqa: F811
    admin = signup(client, "admin@x.com")
    b = TestClient(api.app)
    signup(b, "b@x.com")
    conn = db.connect()
    uid_b = db.user_by_email(conn, "b@x.com")["id"]
    db.insert_job(conn, uid_b, Job("t", "1", "Dev", "Acme", "Pune", "u", "python"), [])
    db.report_job(conn, uid_b, "t:1", "scam")

    assert b.post("/api/account/delete", json={"password": "nope-nope"}).status_code == 400
    r = b.post("/api/account/delete", json={"password": "password123"})
    assert r.status_code == 200
    assert db.user_by_id(conn, uid_b) is None
    for table in ("jobs", "user_settings", "usage", "job_reports", "auth_tokens"):
        assert conn.execute(f"SELECT COUNT(*) FROM {table} WHERE user_id = ?", (uid_b,)).fetchone()[0] == 0, table
    assert b.get("/api/auth/me").status_code == 401  # logged out

    # The only admin can't leave other users without an admin...
    signup(TestClient(api.app), "c@x.com")
    r = admin.post("/api/account/delete", json={"password": "password123"})
    assert r.status_code == 400 and "only admin" in r.json()["detail"]


def test_legal_info_is_public_and_validated(client):  # noqa: F811
    info = client.get("/api/public/legal").json()
    assert (info["operator_name"], info["contact_email"]) == ("", "")
    b = info["billing"]
    assert b["enabled"] is False and (b["refund_hours"], b["refund_max_use_pct"]) == (24, 10)
    assert [(p["code"], p["price_inr"], p["coins"]) for p in b["packs"]] == [
        ("c99", 99, 450), ("c199", 199, 1000), ("c499", 499, 2700)]
    assert b["rates"]["score"] == 1 and b["signup_coins"] == 100 and b["purchase_days"] == 365
    conn = db.connect()
    platform_settings.save_settings(conn, {"operator_name": "Asha Labs", "contact_email": "privacy@asha.in"})
    assert client.get("/api/public/legal").json()["contact_email"] == "privacy@asha.in"
    try:
        platform_settings.save_settings(conn, {"contact_email": "not-an-email"})
        raise AssertionError("should fail")
    except platform_settings.SettingsError:
        pass


def test_old_user_keys_are_wiped_on_startup(client):  # noqa: F811
    signup(client, "a@x.com")
    conn = db.connect()
    conn.execute("UPDATE user_settings SET anthropic_key = 'old', gemini_key = 'old'")
    conn.commit()
    db.reset_ready()
    row = db.connect().execute("SELECT anthropic_key, gemini_key FROM user_settings").fetchone()
    assert tuple(row) == (None, None)


def test_change_name_and_password(client):  # noqa: F811
    me = client.post("/api/auth/signup", json={"name": "Asha", "email": "asha2@x.com", "password": "password123"})
    assert me.status_code == 200
    assert client.patch("/api/account/profile", json={"name": "  Asha   Rao "}).json()["name"] == "Asha Rao"
    assert client.patch("/api/account/profile", json={"name": "  "}).status_code == 400
    bad = client.post("/api/account/password", json={"current_password": "wrong-one", "new_password": "newpass123"})
    assert bad.status_code == 400 and "current password" in bad.json()["detail"]
    assert client.post("/api/account/password", json={"current_password": "password123", "new_password": "short"}).status_code == 400
    ok = client.post("/api/account/password", json={"current_password": "password123", "new_password": "newpass123"})
    assert ok.status_code == 200
    assert client.get("/api/auth/me").status_code == 200                      # this device stays logged in
    from fastapi.testclient import TestClient
    from agent import api
    other = TestClient(api.app)
    assert other.post("/api/auth/login", json={"email": "asha2@x.com", "password": "password123"}).status_code == 401
    assert other.post("/api/auth/login", json={"email": "asha2@x.com", "password": "newpass123"}).status_code == 200


def test_delete_account_leaves_nothing_that_points_at_the_user(client):  # noqa: F811
    from agent import admin_api, apply, errors

    admin = signup(client, "admin@x.com")
    b = TestClient(api.app)
    signup(b, "b@x.com")
    conn = db.connect()
    uid_b = db.user_by_email(conn, "b@x.com")["id"]
    job = db.insert_job(conn, uid_b, Job("t", "1", "Dev", "Acme", "Pune", "u", "python"), [])
    apply.save(conn, uid_b, {"first_name": "B", "phone": "+91 98765 43210"})
    apply.remember(conn, uid_b, [{"question": "Open to night shifts?", "answer": "Yes"}], "Acme")
    apply.record(conn, uid_b, job, "master", {"name": "B", "text": "resume"}, "B_Resume.pdf", "https://x/apply")
    errors.record("report", "User report: /jobs", kind="UserReport", message="It broke", detail="What the user wrote: my note", user_id=uid_b)
    errors.record("api", "POST /api/jobs/{id}/resume", kind="ValueError", message="boom", user_id=uid_b)
    admin_api.audit(conn, db.user_by_email(conn, "admin@x.com")["id"], "grant_coins", uid_b, "50 coins")
    assert admin.get("/api/auth/me").status_code == 200

    assert b.post("/api/account/delete", json={"password": "password123"}).status_code == 200
    for table in ("apply_profiles", "saved_answers", "applications"):
        assert conn.execute(f"SELECT COUNT(*) FROM {table} WHERE user_id = ?", (uid_b,)).fetchone()[0] == 0, table
    assert conn.execute("SELECT COUNT(*) FROM app_errors WHERE source = 'report'").fetchone()[0] == 0  # their note is gone
    left = conn.execute("SELECT last_user FROM app_errors WHERE source = 'api'").fetchall()
    assert left and all(r["last_user"] is None for r in left)  # the bug stays on record, not who hit it
    row = conn.execute("SELECT target_user, target_email FROM admin_audit WHERE action = 'grant_coins'").fetchone()
    assert row["target_email"] is None
