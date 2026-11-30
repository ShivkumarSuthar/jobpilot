"""Run status survives a server restart; a run that died with its process shows as stopped (agent/runs.py).
Also: the server refuses to run the live site with data in a folder a restart wipes (paths.storage_problems)."""
import json
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from agent import api, db, paths, pipeline, runs, security


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    runs.RUNS.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "u", "email": "u@x.com", "password": "password123"}).status_code == 200
    return c


def uid() -> int:
    return db.user_by_email(db.connect(), "u@x.com")["id"]


def saved(user_id: int) -> tuple[dict, str]:
    row = db.connect().execute("SELECT state, updated_at FROM run_state WHERE user_id = ?", (user_id,)).fetchone()
    return json.loads(row["state"]), row["updated_at"]


def restart():
    """What a new server process knows: nothing in memory."""
    runs.RUNS.clear()


class FakeResult:
    def to_dict(self):
        return {"new_jobs": 4, "errors": []}


def test_finished_run_still_shows_after_restart(client, monkeypatch):
    monkeypatch.setattr(pipeline, "run", lambda ctx, use_ai, progress: (progress("Fetching jobs"), FakeResult())[1])
    from agent import account

    u = uid()
    assert runs.begin(u) is not None
    runs.execute(account.context(db.connect(), u), False)
    restart()
    s = client.get("/api/run").json()
    assert s["running"] is False and s["result"] == {"new_jobs": 4, "errors": []} and s["error"] is None
    assert any("Fetching jobs" in line for line in s["log"])


def test_run_that_died_with_the_server_shows_as_stopped(client):
    u = uid()
    assert runs.begin(u) is not None
    restart()
    # Fresh row: another live process may still be running it, so it shows as running and can't start twice.
    assert client.get("/api/run").json()["running"] is True
    assert runs.begin(u) is None
    # No heartbeat for longer than STALE_SECONDS: that process is gone.
    old = (datetime.now() - timedelta(seconds=runs.STALE_SECONDS + 5)).isoformat(timespec="seconds")
    conn = db.connect()
    conn.execute("UPDATE run_state SET updated_at = ? WHERE user_id = ?", (old, u))
    conn.commit()
    s = client.get("/api/run").json()
    assert s["running"] is False and s["error"] == runs.INTERRUPTED_MSG
    assert saved(u)[0]["running"] is False  # corrected in the database too
    assert runs.begin(u) is not None  # and a new run can start


def test_no_run_yet(client):
    s = client.get("/api/run").json()
    assert s["running"] is False and s["result"] is None and s["log"] == []


def test_deleting_the_account_removes_its_run(client):
    u = uid()
    runs.begin(u)
    assert client.post("/api/account/delete", json={"password": "password123"}).status_code == 200
    assert db.connect().execute("SELECT 1 FROM run_state WHERE user_id = ?", (u,)).fetchone() is None
    assert u not in runs.RUNS


def test_storage_needs_postgres_and_a_kept_secret(monkeypatch, tmp_path):
    monkeypatch.setattr(paths, "DATA_DIR", Path("/tmp/applyalter"))
    both = paths.storage_problems("", "")
    assert len(both) == 2 and "DATABASE_URL" in both[0] and "APP_SECRET" in both[1]
    assert paths.storage_problems("postgresql://x", "s3cret") == []  # Render: Neon + generated secret
    monkeypatch.setattr(paths, "DATA_DIR", Path("/srv/applyalter-data"))
    assert paths.storage_problems("postgresql://x", "") == []  # a kept disk (Docker volume): secret.key is fine
    assert ["DATABASE_URL" in p for p in paths.storage_problems("", "")] == [True]  # Postgres is always needed
