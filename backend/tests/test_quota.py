import pytest

from agent import db, jobpool, sources
from agent.jobpool import Quota
from agent.sources import Job, Query


@pytest.fixture()
def conn(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    return db.connect()


def q(source, key, n_calls=1, jobs=1):
    def run():
        for _ in range(n_calls):
            sources.calls_made() or None
            sources._CALLS.n = sources.calls_made() + 1  # what _get does per HTTP request
        return [Job(source, f"{key}-{i}", "React Dev", "A", "Pune", "u", "react") for i in range(jobs)]
    return Query(key, source, run)


def used(conn, source):
    return db.source_calls(conn, source, "2000-01-01")


def test_calls_are_counted_per_source(conn):
    jobpool.collect(conn, [q("jsearch", "js:1"), q("adzuna", "az:1", n_calls=3, jobs=5), q("remotive", "r:1")])
    assert used(conn, "jsearch") == 1 and used(conn, "adzuna") == 3
    row = conn.execute("SELECT jobs FROM source_usage WHERE source='adzuna'").fetchone()
    assert row["jobs"] == 5


def test_monthly_quota_skips_and_explains(conn):
    db.record_source_usage(conn, "jsearch", calls=199)
    res = jobpool.collect(conn, [q("jsearch", "js:a"), q("jsearch", "js:b"), q("remotive", "r:1")],
                          {"jsearch": Quota(200, "month")})
    assert res.fetched_queries == 2  # one jsearch (the last allowed request) + remotive
    assert used(conn, "jsearch") == 200
    assert any("monthly limit of 200" in n and "next month" in n for n in res.notes)
    assert conn.execute("SELECT skipped FROM source_usage WHERE source='jsearch'").fetchone()["skipped"] == 1


def test_adzuna_reserves_its_max_pages(conn):
    db.record_source_usage(conn, "adzuna", calls=198)  # 2 left, a query may need 3
    res = jobpool.collect(conn, [q("adzuna", "az:x")], {"adzuna": Quota(200, "day")})
    assert res.fetched_queries == 0 and "daily limit" in res.notes[0] and "tomorrow" in res.notes[0]


def test_skipped_query_falls_back_to_cached_jobs(conn):
    jobpool.collect(conn, [q("jsearch", "js:old", jobs=2)])
    conn.execute("UPDATE fetch_cache SET fetched_at = '2000-01-01T00:00:00'")  # stale
    db.record_source_usage(conn, "jsearch", calls=500)
    res = jobpool.collect(conn, [q("jsearch", "js:old", jobs=9)], {"jsearch": Quota(200, "month")})
    assert len(res.jobs) == 2 and res.fetched_queries == 0


def test_zero_means_no_limit(conn):
    db.record_source_usage(conn, "jsearch", calls=10_000)
    assert jobpool.collect(conn, [q("jsearch", "js:z")], {"jsearch": Quota(0, "month")}).fetched_queries == 1


def test_failed_query_counts_its_calls_and_error(conn):
    def boom():
        sources._CALLS.n = sources.calls_made() + 1
        raise ValueError("bad json")
    jobpool.collect(conn, [Query("js:f", "jsearch", boom)])
    row = conn.execute("SELECT calls, errors FROM source_usage WHERE source='jsearch'").fetchone()
    assert (row["calls"], row["errors"]) == (1, 1)


def test_own_adzuna_key_has_no_platform_quota():
    from types import SimpleNamespace
    from agent import pipeline
    ctx = SimpleNamespace(platform={"jsearch_monthly_limit": 50, "adzuna_daily_limit": 10},
                          adzuna_app_id="mine", adzuna_app_key="mine")
    qs = pipeline.quotas(ctx)
    assert qs["jsearch"].limit == 50 and "adzuna" not in qs
    ctx.adzuna_app_id = None
    assert pipeline.quotas(ctx)["adzuna"].limit == 10


def test_admin_sources_endpoint(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from agent import api, security
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "A", "email": "admin@x.com", "password": "password123"})
    conn = db.connect()
    db.record_source_usage(conn, "jsearch", calls=150, jobs=1400)
    db.record_source_usage(conn, "adzuna", calls=3, jobs=0, errors=3)
    r = c.get("/api/admin/sources").json()
    js = next(q for q in r["quotas"] if q["source"] == "jsearch")
    assert (js["used"], js["limit"], js["period"]) == (150, 200, "month")
    az = next(s for s in r["sources"] if s["source"] == "adzuna")
    assert az["errors_today"] == 3 and az["jobs_week"] == 0 and az["last_jobs_day"] is None
    other = TestClient(api.app)
    other.post("/api/auth/signup", json={"name": "U", "email": "u@x.com", "password": "password123"})
    assert other.get("/api/admin/sources").status_code == 403
