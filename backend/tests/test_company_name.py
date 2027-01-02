"""LinkedIn's follower count is not a part of a company's name (2026-12-28)."""
import pytest

from agent import db


@pytest.mark.parametrize("raw, name", [
    ("Learn With Machine91 followers", "Learn With Machine"), ("Acme 1,20,300 followers", "Acme"), ("Acme12K followers", "Acme"),
    ("Studio 54", "Studio 54"), ("Followers Ltd", "Followers Ltd"), ("91 followers", "91 followers"), (None, "")])
def test_company_name(raw, name):
    assert db.company_name(raw) == name


def test_saved_names_are_put_right():
    conn = db.connect()
    uid = db.create_user(conn, "a@example.com", "A", "x", {})
    for key, name in (("m:1", "Acme91 followers"), ("m:2", "Studio 54")):
        conn.execute("INSERT INTO jobs (user_id, job_key, company) VALUES (?, ?, ?)", (uid, key, name))
    db._migrate(conn)
    assert [r["company"] for r in conn.execute("SELECT company FROM jobs ORDER BY job_key")] == ["Acme", "Studio 54"]
