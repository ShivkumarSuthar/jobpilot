from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, db, funnel, security
from agent.sources import Job


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "T", "email": "f@x.com", "password": "password123"}).status_code == 200
    return c


def add(conn, uid, sid, source="adzuna", posted=""):
    return db.insert_job(conn, uid, Job(source, sid, f"Dev {sid}", "Acme", "Pune", "u", "react", posted=posted), [])


def stamps(conn, job_id):
    r = conn.execute("SELECT applied_at, replied_at, interview_at, offer_at, rejected_at, apply_meta FROM jobs WHERE id=?",
                     (job_id,)).fetchone()
    return {k: r[k] for k in r.keys()}


def test_stages_are_cumulative_and_kept(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "f@x.com")["id"]
    j = add(conn, uid, "1")
    db.set_status(conn, uid, j, "applied")
    s = stamps(conn, j)
    assert s["applied_at"] and not s["replied_at"]
    first_applied = s["applied_at"]

    db.set_status(conn, uid, j, "interview")
    db.set_status(conn, uid, j, "rejected")          # interview, then rejected: both stay counted
    s = stamps(conn, j)
    assert s["applied_at"] == first_applied and s["replied_at"] and s["interview_at"] and s["rejected_at"]


def test_moving_back_undoes_mistakes(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "f@x.com")["id"]
    j = add(conn, uid, "1")
    db.set_status(conn, uid, j, "interview")         # mis-click
    db.set_status(conn, uid, j, "applied")           # fixed
    s = stamps(conn, j)
    assert s["applied_at"] and not s["interview_at"]
    db.set_status(conn, uid, j, "shortlisted")       # never applied after all
    assert not any(stamps(conn, j).values())


def test_apply_meta_frozen_at_apply_time(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "f@x.com")["id"]
    j = add(conn, uid, "1")
    db.set_status(conn, uid, j, "applied")
    conn.execute("UPDATE jobs SET tailored_resume='{}' WHERE id=?", (j,))  # made after applying
    db.set_status(conn, uid, j, "interview")
    assert '"tailored":0' in stamps(conn, j)["apply_meta"].replace(" ", "")


def test_replied_endpoint(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "f@x.com")["id"]
    j = add(conn, uid, "1")
    assert client.post(f"/api/jobs/{j}/replied", json={"replied": True}).status_code == 400  # not applied yet
    client.patch(f"/api/jobs/{j}", json={"status": "applied"})
    assert client.post(f"/api/jobs/{j}/replied", json={"replied": True}).json()["replied_at"]
    assert client.post(f"/api/jobs/{j}/replied", json={"replied": False}).json()["replied_at"] is None
    client.patch(f"/api/jobs/{j}", json={"status": "interview"})
    # un-marking can't erase a reply that an interview implies
    assert client.post(f"/api/jobs/{j}/replied", json={"replied": False}).json()["replied_at"]


def test_funnel_numbers_and_breakdowns(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "f@x.com")["id"]
    now = datetime.now()
    fresh = (now - timedelta(days=1)).isoformat()
    old = (now - timedelta(days=10)).isoformat()
    jobs = [add(conn, uid, str(i), source=src, posted=p)
            for i, (src, p) in enumerate([("greenhouse", fresh), ("greenhouse", fresh), ("adzuna", old), ("jsearch", old)])]
    conn.execute("UPDATE jobs SET tailored_resume='{}' WHERE id IN (?,?)", (jobs[0], jobs[1]))
    conn.commit()
    for j in jobs:
        db.set_status(conn, uid, j, "applied")
    db.set_status(conn, uid, jobs[0], "interview")
    db.set_replied(conn, uid, jobs[1], True)
    db.set_status(conn, uid, jobs[2], "rejected")
    add(conn, uid, "never-applied")

    f = client.get("/api/stats/funnel").json()
    t = f["totals"]
    assert (t["applied"], t["replied"], t["interview"], t["offer"], t["rejected"], t["waiting"]) == (4, 3, 1, 0, 1, 1)
    assert f["rates"] == {"reply": 75, "interview": 25, "offer": 0}
    bd = {b["id"]: {r["label"]: r for r in b["rows"]} for b in f["breakdowns"]}
    assert bd["tailored"]["Tailored resume"]["reply_rate"] == 100
    assert bd["tailored"]["Same resume"]["reply_rate"] == 50
    assert bd["speed"]["Within 2 days of posting"]["applied"] == 2
    assert bd["source"]["Company career pages"]["interview"] == 1
    assert not bd["source"]["Company career pages"]["enough_data"]  # 2 < MIN_SAMPLE

    # time window: applications older than the window drop out
    conn.execute("UPDATE jobs SET applied_at=? WHERE id=?", ((now - timedelta(days=60)).isoformat(), jobs[3]))
    conn.commit()
    assert client.get("/api/stats/funnel?days=30").json()["totals"]["applied"] == 3


def test_unanswered_after_two_weeks(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "f@x.com")["id"]
    j = add(conn, uid, "1")
    db.set_status(conn, uid, j, "applied")
    conn.execute("UPDATE jobs SET applied_at=? WHERE id=?", ((datetime.now() - timedelta(days=20)).isoformat(), j))
    conn.commit()
    t = funnel.funnel(conn, uid)["totals"]
    assert (t["waiting"], t["no_answer"]) == (0, 1)


def test_migration_backfills_old_statuses(tmp_path, monkeypatch):
    import sqlite3
    path = tmp_path / "old.db"
    monkeypatch.setattr(db, "DB_PATH", path)
    conn = db.connect()
    conn.execute("INSERT INTO users (email, name, password_hash, created_at) VALUES ('o@x.com','O','h','2026-01-01')")
    conn.execute("""INSERT INTO jobs (user_id, job_key, status, status_at) VALUES
                    (1,'a','interview','2026-11-01T10:00:00'), (1,'b','new',NULL)""")
    for c in db.FUNNEL_COLS:  # simulate a database from before the funnel existed
        conn.execute(f"ALTER TABLE jobs DROP COLUMN {c}")
    conn.commit()
    conn.close()
    db.reset_ready()  # the schema changed under us: check it again
    conn = db.connect()
    rows = {r["job_key"]: r for r in conn.execute("SELECT * FROM jobs")}
    assert rows["a"]["applied_at"] == rows["a"]["interview_at"] == "2026-11-01T10:00:00"
    assert rows["b"]["applied_at"] is None
    assert isinstance(conn, sqlite3.Connection)
