"""Jobs users add by hand: private until an admin approves, then delivered to users whose search fits."""
import pytest
from fastapi.testclient import TestClient

from agent import api, db, security

DESC = ("We are hiring a Frontend Developer in Pune to build React and TypeScript dashboards for our customers. "
        "You will work with designers and backend engineers.")


@pytest.fixture()
def clients(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()

    def user(email: str) -> TestClient:
        c = TestClient(api.app)
        assert c.post("/api/auth/signup", json={"name": email.split("@")[0], "email": email,
                                                "password": "password123"}).status_code == 200
        return c

    adder, other, admin = user("adder@x.com"), user("other@x.com"), user("boss@x.com")
    conn = db.connect()
    conn.execute("UPDATE users SET role = 'admin' WHERE email = 'boss@x.com'")
    conn.commit()
    cfg = other.get("/api/config").json()
    cfg["search"]["keywords"] = ["frontend"]
    cfg["search"]["locations"] = ["Pune"]
    assert other.put("/api/config", json=cfg).status_code == 200
    return adder, other, admin


def add(c: TestClient) -> dict:
    r = c.post("/api/jobs/manual", json={"url": "https://example.com/jobs/1", "title": "Frontend Developer",
                                         "company": "Acme", "location": "Pune", "description": DESC, "score": False})
    assert r.status_code == 200, r.text
    return r.json()


def test_private_until_approved(clients):
    adder, other, admin = clients
    out = add(adder)
    assert out["job"]["share_status"] == "pending"
    assert "Only you" in out["note"]
    assert other.get("/api/jobs").json() == []                       # nobody else sees it yet

    assert other.get("/api/admin/job-requests").status_code == 403     # admins only
    reqs = admin.get("/api/admin/job-requests").json()
    assert reqs["counts"]["pending"] == 1
    rid = reqs["items"][0]["id"]

    res = admin.post(f"/api/admin/job-requests/{rid}", json={"approve": True}).json()
    assert res["status"] == "approved"
    assert [j["title"] for j in other.get("/api/jobs").json()] == ["Frontend Developer"]
    mine = adder.get("/api/jobs").json()
    assert len(mine) == 1 and mine[0]["share_status"] == "approved"  # no second copy for the one who added it
    assert admin.post(f"/api/admin/job-requests/{rid}", json={"approve": True}).status_code == 409


def test_rejected_stays_private_with_reason(clients):
    adder, other, admin = clients
    add(adder)
    rid = admin.get("/api/admin/job-requests").json()["items"][0]["id"]
    assert admin.post(f"/api/admin/job-requests/{rid}", json={"approve": False, "reason": "Posting is closed"}).status_code == 200
    mine = adder.get("/api/jobs").json()[0]
    assert mine["share_status"] == "rejected" and mine["share_reason"] == "Posting is closed"
    assert other.get("/api/jobs").json() == []
    assert admin.get("/api/admin/job-requests?status=rejected").json()["counts"]["rejected"] == 1
