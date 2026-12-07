"""Public job-market pages (/jobs-in/<city>/<role>): counts, honesty thresholds and the API."""
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from agent import api, db, market, seo_jobs


@pytest.fixture()
def pool():
    c = db.connect()
    now = datetime.now()
    fresh = now.isoformat(timespec="seconds")
    stale = (now - timedelta(days=seo_jobs.WINDOW_DAYS + 5)).isoformat(timespec="seconds")
    rows = []
    for i in range(20):  # Bangalore: 20 React openings at 12 companies -> indexable
        rows.append((f"b:{i}", "greenhouse", f"React Developer {i}", f"Co{i % 12}", "Bengaluru, India",
                     f"https://jobs.example.com/b{i}",
                     "0-1 years experience with React, TypeScript and Redux." if i < 6 else "3-5 years with React and Node.js.",
                     0, fresh))
    for i in range(10):  # one company's 10 copies of the same opening count once
        rows.append((f"d:{i}", "greenhouse", "React Developer", "CopyCorp", "Bangalore", "https://jobs.example.com/d",
                     "React", 0, fresh))
    for i in range(3):  # Pune: too few -> renders, but noindex
        rows.append((f"p:{i}", "lever", f"React Engineer {i}", f"Pune{i}", "Pune, Maharashtra", f"https://x.example/p{i}",
                     "React", 0, fresh))
    rows.append(("old", "lever", "React Developer", "OldCo", "Bengaluru", "https://x.example/old", "React", 0, stale))
    rows.append(("de", "lever", "React Developer", "BerlinCo", "Berlin, Germany", "https://x.example/de", "React", 0, fresh))
    c.executemany(
        """INSERT INTO job_pool (job_key, source, title, company, location, url, description, remote, fetched_at, first_seen)
           VALUES (?,?,?,?,?,?,?,?,?,?)""",
        [(*r, r[-1]) for r in rows])
    c.commit()
    market.tag_pool(c)
    seo_jobs.reset_cache()
    yield c
    seo_jobs.reset_cache()


def test_role_city_page_counts_and_thresholds(pool):
    client = TestClient(api.app)
    r = client.get("/api/public/job-market/bangalore/react-developer")
    assert r.status_code == 200, r.text
    page = r.json()
    assert page["openings"] == 21            # 20 + CopyCorp once; the stale post is not counted
    assert page["companies"] == 13
    assert page["indexable"] is True
    assert page["levels"]["fresher"] == 6
    assert page["skills"][0]["skill"] == "React" and page["skills"][0]["pct"] == 100
    assert all(j["url"].startswith("https://") for j in page["latest"])
    assert "OldCo" not in {c["name"] for c in page["top_companies"]}

    pune = client.get("/api/public/job-market/pune/react-developer").json()
    assert pune["openings"] == 3 and pune["indexable"] is False
    assert pune["skills"] == []              # too few readable posts to show percentages

    # Every India post also counts for /jobs-in/india; Berlin does not.
    india = client.get("/api/public/job-market/india/react-developer").json()
    assert india["openings"] == 24 and "BerlinCo" not in {c["name"] for c in india["top_companies"]}

    assert client.get("/api/public/job-market/pune/java-developer").status_code == 404
    assert client.get("/api/public/job-market/atlantis/react-developer").status_code == 404


def test_index_city_hub_and_sitemap(pool):
    client = TestClient(api.app)
    idx = client.get("/api/public/job-market").json()
    slugs = {c["slug"] for c in idx["cities"]}
    assert {"bangalore", "pune", "india"} <= slugs

    hub = client.get("/api/public/job-market/bangalore").json()
    assert hub["roles"][0]["role"]["slug"] in ("react-developer", "frontend-developer") and hub["indexable"]

    entries = client.get("/api/public/job-market/sitemap").json()["entries"]
    urls = {e["slug"] for e in entries}
    assert "/jobs-in/bangalore/react-developer" in urls and "/jobs-in/bangalore" in urls and "/jobs-in" in urls
    assert "/jobs-in/pune/react-developer" not in urls   # thin page stays out of the sitemap


def test_robots_keeps_private_jobs_but_allows_jobs_in(pool):
    robots = TestClient(api.app).get("/api/public/seo/bootstrap").json()["robots"]
    assert "/jobs" not in robots["disallow"] and "/jobs$" in robots["disallow"] and "/jobs/" in robots["disallow"]
    assert "/jobs-in" in robots["allow"]
