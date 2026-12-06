"""Skill gaps: skills good matches ask for that the resume lacks, plus the user's skill-bank answer."""
import json

from fastapi.testclient import TestClient

from agent import api, db, security


def test_skill_gaps(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "gap", "email": "gap@x.com", "password": "password123"}).status_code == 200
    assert c.get("/api/skill-gaps").json() == {"total_jobs": 0, "items": []}

    conn = db.connect()
    uid = conn.execute("SELECT id FROM users WHERE email = 'gap@x.com'").fetchone()[0]
    for i, (score, missing) in enumerate([(80, ["Docker", "AWS"]), (70, ["docker"]), (40, ["Kafka"])]):
        conn.execute("INSERT INTO jobs (user_id, job_key, title, company, score, missing) VALUES (?, ?, ?, ?, ?, ?)",
                     (uid, f"j{i}", f"Job {i}", "Acme", score, json.dumps(missing)))
    conn.commit()

    out = c.get("/api/skill-gaps").json()
    assert out["total_jobs"] == 2                                   # the 40-score job doesn't count
    assert [(g["skill"], g["count"], g["has"]) for g in out["items"]] == [("Docker", 2, None), ("AWS", 1, None)]

    assert c.put("/api/skill-bank", json={"label": "Docker", "has": True}).status_code == 200
    assert c.get("/api/skill-gaps").json()["items"][0]["has"] is True
