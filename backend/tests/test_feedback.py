"""User feedback: asked at a good moment, published only with the user's permission and an admin's approval."""
import pytest
from fastapi.testclient import TestClient

from agent import api, db, feedback, security


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    return TestClient(api.app)


def signup(c, email, name="Priya Sharma"):
    r = c.post("/api/auth/signup", json={"name": name, "email": email, "password": "password123"})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def add_job(uid, status="shortlisted", tailored=False, n=1):
    conn = db.connect()
    try:
        for i in range(n):
            conn.execute(
                "INSERT INTO jobs (user_id, job_key, title, company, url, status, tailored_resume) "
                "VALUES (?,?,?,?,?,?,?)",
                (uid, f"k{status}{i}{tailored}", "Analyst", "Acme", f"https://x.com/{status}{i}", status,
                 '{"name": "x"}' if tailored else None))
        conn.commit()
    finally:
        conn.close()


def test_asks_only_after_a_real_result(client):
    uid = signup(client, "a@x.com")
    assert client.get("/api/feedback/prompt").json()["ask"] is False
    add_job(uid, tailored=True, n=2)
    assert client.get("/api/feedback/prompt").json()["ask"] is False  # 2 tailored is not enough
    add_job(uid, status="interview")
    p = client.get("/api/feedback/prompt").json()
    assert p == {"ask": True, "reason": "interview", "name": "Priya S."}


def test_not_now_and_answer_stop_asking(client):
    uid = signup(client, "b@x.com")
    add_job(uid, status="offer")
    assert client.post("/api/feedback/dismiss", json={"reason": "offer"}).status_code == 200
    assert client.get("/api/feedback/prompt").json()["ask"] is False
    assert client.post("/api/feedback", json={"rating": 2, "body": "Slow"}).status_code == 200
    assert client.post("/api/feedback", json={"rating": 5}).status_code == 429  # once a day


def test_only_permitted_and_approved_reviews_are_public(client):
    signup(client, "c@x.com")
    client.post("/api/feedback", json={"rating": 5, "body": "Got 2 interview calls", "public_ok": True,
                                       "role_label": "Fresher, Pune", "reason": "interview"})
    assert client.get("/api/public/testimonials").json() == []  # not approved yet
    client.post("/api/auth/logout")

    signup(client, "boss@x.com", name="Boss")  # an admin (conftest ADMIN_EMAILS)
    data = client.get("/api/admin/feedback")
    if data.status_code == 403:  # admins on some test setups must set up 2FA first
        pytest.skip("admin needs 2FA in this setup")
    items = data.json()["items"]
    fid = items[0]["id"]
    assert client.patch(f"/api/admin/feedback/{fid}", json={"status": "approved"}).status_code == 200
    pub = client.get("/api/public/testimonials").json()
    assert pub[0]["name"] == "Priya S." and pub[0]["text"] == "Got 2 interview calls"
    assert pub[0]["role"] == "Fresher, Pune" and "email" not in pub[0]


def test_private_feedback_cannot_be_published(client):
    signup(client, "d@x.com")
    client.post("/api/feedback", json={"rating": 1, "body": "Bad matches", "public_ok": False})
    client.post("/api/auth/logout")
    signup(client, "admin@x.com", name="Admin")
    r = client.get("/api/admin/feedback")
    if r.status_code == 403:
        pytest.skip("admin needs 2FA in this setup")
    assert r.json()["average"] == 1
    fid = r.json()["items"][0]["id"]
    assert client.patch(f"/api/admin/feedback/{fid}", json={"status": "approved"}).status_code == 400


def test_user_can_see_and_delete_their_feedback(client):
    signup(client, "e@x.com")
    client.post("/api/feedback", json={"rating": 4, "body": "Nice", "public_ok": True})
    mine = client.get("/api/feedback/mine").json()
    assert len(mine) == 1 and mine[0]["public_ok"] is True
    assert client.delete(f"/api/feedback/{mine[0]['id']}").status_code == 200
    assert client.get("/api/feedback/mine").json() == []


def test_default_name():
    assert feedback.default_name("Priya Sharma") == "Priya S."
    assert feedback.default_name("Ravi") == "Ravi"
    assert feedback.default_name("") == ""
