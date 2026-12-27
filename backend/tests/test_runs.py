"""Run status survives a server restart; a run that died with its process shows as stopped (agent/runs.py).
Also: the server refuses to run the live site with data in a folder a restart wipes (paths.storage_problems)."""
import json
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from agent import api, config, db, paths, pipeline, runs, security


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
    monkeypatch.setattr(pipeline, "run", lambda ctx, use_ai, progress, step: (progress("Fetching jobs"), FakeResult())[1])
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


def _job(conn, u, n, skills):
    from agent.sources import Job

    text = "We build web apps with React and Node for customers across India. " * 12
    return db.insert_job(conn, u, Job(source="t", source_id=str(n), title=f"Developer {n}", company=f"Co{n}",
                                      location="Pune", url=f"https://ex.com/{n}", description=text), skills)


def _first_run(client, monkeypatch, scores, before=()):
    """POST /api/run {first} with a fake search that finds one job per score, run to its end in this thread."""
    from agent import account

    u = uid()
    seen = []

    def search(ctx, use_ai, progress, step):
        assert use_ai is False
        conn = db.connect()
        step(phase="search", searched=1, searches=2)
        for n in range(len(scores)):
            _job(conn, u, n, ["react"] * (len(scores) - n))
        step(phase="filter", found=40, fit=len(scores), new=len(scores))
        conn.close()
        return FakeResult()

    def score_one(conn, user_id, job_id):
        s = scores[len(seen)]
        seen.append(job_id)
        if isinstance(s, Exception):
            raise s
        if s is None:
            return False, "AI is busy"
        conn.execute("UPDATE jobs SET score = ? WHERE id = ?", (s, job_id))
        conn.commit()
        return True, ""

    monkeypatch.setattr(pipeline, "run", search)
    monkeypatch.setattr(api, "_score_one", score_one)
    monkeypatch.setattr(api, "search_ready", lambda cfg: True)
    monkeypatch.setattr(runs, "start_background", lambda ctx, use_ai, client, score: runs.execute(
        account.context(db.connect(), u), use_ai, client=client, score=score))
    assert client.post("/api/run", json={"use_ai": False, "first": True}).status_code == 200
    return client.get("/api/run").json(), seen


def test_first_search_scores_the_best_jobs_and_ranks_them(client, monkeypatch):
    s, seen = _first_run(client, monkeypatch, [55, 91, 72])
    assert s["trigger"] == "first" and s["running"] is False and s["error"] is None
    assert [j["score"] for j in s["live"]["ranked"]] == [91, 72, 55]
    assert all(j["skills"][0] == "react" for j in s["live"]["ranked"])
    live = s["live"]
    assert (live["phase"], live["scored"], live["to_score"], live["found"], live["now"]) == ("done", 3, 3, 40, None)
    assert s["result"]["scored"] == 3 and len(seen) == 3
    restart()
    assert client.get("/api/run").json()["live"]["ranked"][0]["score"] == 91  # kept through a restart
    # Setup finished a second time: a normal, free search.
    s = client.post("/api/run", json={"use_ai": False, "first": True}).json()
    assert s["trigger"] == "manual"


def test_first_search_stops_scoring_without_sparks_but_keeps_the_jobs(client, monkeypatch):
    from agent.coins import NotEnoughCoins

    s, seen = _first_run(client, monkeypatch, [80, NotEnoughCoins("score", 1, 0), 70])
    assert s["error"] is None and s["result"]["no_sparks"] is True and s["live"]["scored"] == 1 and len(seen) == 2


def test_first_search_gives_up_when_the_ai_keeps_failing(client, monkeypatch):
    s, seen = _first_run(client, monkeypatch, [None, None, 90])
    assert s["error"] is None and s["live"]["phase"] == "done" and s["result"]["failed"] == 2 and len(seen) == 2


def test_live_count_of_searches():
    from agent import jobpool
    from agent.sources import Job, Query

    conn, told = db.connect(), []
    make = lambda n: Query(f"t:{n}", "t", lambda: [Job(source="t", source_id=n, title="Dev", company="A",  # noqa: E731
                                                       location="Pune", url="u", description="d")])
    jobpool.collect(conn, [make("a"), make("b")], on_search=lambda d, t: told.append((d, t)))
    assert told[0] == (0, 2) and told[-1] == (2, 2)
    told.clear()
    jobpool.collect(conn, [make("a"), make("c")], on_search=lambda d, t: told.append((d, t)))
    assert told == [(1, 2), (2, 2)]  # one came from the cache


def test_found_jobs_show_by_name_while_the_search_goes_on():
    """Only the ones that fit, best skill match first, each posting once; a broken search shows nothing."""
    from agent import jobpool, pipeline
    from agent.sources import Job, Query

    cfg = config.default_config()
    cfg["search"].update(title_must_include=["developer"], skills=["React", "Node.js"], locations=[], remote_ok=True)
    cfg["ai"]["min_skill_matches"] = 1
    job = lambda i, title, text: Job(source="t", source_id=str(i), title=title, company=f"C{i % 3}",  # noqa: E731
                                     location="Remote, India", url="u", description=text)
    told = []
    counts = []

    def step(**k):
        told.append([j["title"] for j in k["waiting"]])
        counts.append((k["seen"], k["fits"]))

    peek = pipeline._peek(cfg, step)

    def broken():
        raise ValueError("down")

    jobpool.collect(db.connect(), [Query("t:1", "t", lambda: [job(1, "Web Developer", "React"), job(2, "Chef", "React")]),
                                   Query("t:2", "t", lambda: [job(5, "React Developer", "React and Node.js"),
                                                              job(4, "Web Developer", "React")]),
                                   Query("t:3", "t", broken)], on_search=lambda d, t: None, on_found=peek)
    assert len(told) == 2 and told[-1] == ["React Developer", "Web Developer"]
    assert counts[-1] == (4, 2)


def test_slow_waiting_searches_dont_queue_behind_each_other():
    """Eight searches that only wait for their answer run at the same time, next to the normal ones."""
    import threading

    from agent import jobpool
    from agent.sources import Query

    together = threading.Barrier(8, timeout=10)

    def wait():
        together.wait()  # breaks (and the search fails) unless all eight are running at once
        return []

    res = jobpool.collect(db.connect(), [Query(f"dataforseo:{n}", "dataforseo", wait) for n in range(8)])
    assert res.errors == [] and res.fetched_queries == 8
