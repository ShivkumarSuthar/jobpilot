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
    db.update_settings(conn, uid, resume_text="My resume", gemini_key="encrypted-blob")
    r = a.get("/api/account/export")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    data = r.json()
    assert data["account"]["email"] == "a@x.com" and "password_hash" not in data["account"]
    assert data["settings"]["resume_text"] == "My resume"
    assert data["api_keys_saved"]["gemini_key"] is True and "encrypted-blob" not in r.text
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
    assert info["billing"] == {"enabled": False, "price_inr": 199, "days": 30, "refund_days": 7}
    conn = db.connect()
    platform_settings.save_settings(conn, {"operator_name": "Asha Labs", "contact_email": "privacy@asha.in"})
    assert client.get("/api/public/legal").json()["contact_email"] == "privacy@asha.in"
    try:
        platform_settings.save_settings(conn, {"contact_email": "not-an-email"})
        raise AssertionError("should fail")
    except platform_settings.SettingsError:
        pass
