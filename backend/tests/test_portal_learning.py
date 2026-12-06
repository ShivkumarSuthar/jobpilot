"""Portal searches learn from the user's own jobs: titles of the best matches, and which sites worked."""
from fastapi.testclient import TestClient

from agent import api, db, security
from agent.api import _clean_title


def test_clean_title():
    assert _clean_title("Senior React Developer - Payments (Remote)") == "React Developer"
    assert _clean_title("Sr. UI Developer") == "UI Developer"
    assert _clean_title("React.js Developer | 2-4 Yrs") == "React.js Developer"
    assert _clean_title("Frontend Engineer II") == "Frontend Engineer"


def test_titles_and_stats(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "p", "email": "p@x.com", "password": "password123"}).status_code == 200
    conn = db.connect()
    uid = conn.execute("SELECT id FROM users WHERE email = 'p@x.com'").fetchone()[0]
    rows = [  # title, score, status, source, url
        ("Senior UI Developer", 80, "new", "jsearch", ""),
        ("UI Developer - Payments", 75, "new", "jsearch", ""),
        ("Lead Engineer", 90, "new", "jsearch", ""),        # only "Engineer" left: too broad, never suggested
        ("Java Developer", 30, "new", "jsearch", ""),       # a weak match: not learned from
        ("React Developer", 82, "applied", "manual", "https://www.naukri.com/job-listings-react-1"),
        ("Frontend Developer", 60, "shortlisted", "manual", "https://www.naukri.com/job-listings-fe-2"),
        ("Web Developer", None, "shortlisted", "manual", "https://in.indeed.com/viewjob?jk=abc"),
    ]
    for i, (title, score, status, source, url) in enumerate(rows):
        conn.execute("INSERT INTO jobs (user_id, job_key, source, title, company, score, status, url) "
                     "VALUES (?, ?, ?, ?, 'Acme', ?, ?, ?)", (uid, f"k{i}", source, title, score, status, url))
    conn.commit()

    assert c.get("/api/portal-titles").json()["titles"] == ["UI Developer"]

    stats = {s["host"]: s for s in c.get("/api/portal-stats").json()["items"]}
    assert stats["naukri.com"] == {"host": "naukri.com", "saved": 2, "applied": 1, "avg_score": 71,
                                   "titles": ["React Developer", "Frontend Developer"]}  # what worked there
    assert stats["in.indeed.com"]["avg_score"] is None


def test_search_results_rank_sites(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "r", "email": "r@x.com", "password": "password123"}).status_code == 200
    url = "https://www.linkedin.com/jobs/search/?keywords=react"
    assert c.post("/api/portal-results", json={"url": url, "cards": 10, "avg_match": 50, "good": 2}).status_code == 200
    c.post("/api/portal-results", json={"url": url, "cards": 20, "avg_match": 60, "good": 6})  # scrolled: same search
    c.post("/api/portal-results", json={"url": url + "&start=25", "cards": 10, "avg_match": 30, "good": 0})
    s = {i["host"]: i for i in c.get("/api/portal-stats").json()["items"]}["linkedin.com"]
    assert (s["searches"], s["results_cards"], s["results_good"], s["results_match"]) == (2, 30, 6, 50)  # (20*60+10*30)/30
    assert s["saved"] == 0
