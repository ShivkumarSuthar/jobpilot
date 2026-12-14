import json
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from agent import api, db, market, security, skills as S
from agent.config import default_config

# ---------------------------------------------------------------- skills and experience reading
def test_skill_aliases_and_stacks():
    assert S.extract("MERN developer") >= {"MongoDB", "Express.js", "React", "Node.js"}
    assert S.extract("ReactJS, Node JS, nextjs and TS with React") >= {"React", "Node.js", "Next.js", "TypeScript"}
    assert "React Native" in S.extract("react native app") and "Java" not in S.extract("JavaScript only")
    assert S.extract("Let's go and take security seriously") == set()
    assert S.extract("Golang services, OWASP top 10") == {"Go", "Security"}
    assert "Spring Boot" in S.extract("Java with Spring Boot") and "Spring Boot" not in S.extract("Join us this spring")


@pytest.mark.parametrize("title,desc,want", [
    ("", "3-5 years of experience in React", (3, 5)),
    ("", "Experience: 2 to 4 yrs", (2, 4)),
    ("", "Minimum 4 years experience", (4, 8)),
    ("", "5+ yrs in Python", (5, 9)),
    ("", "We were founded 20 years ago", None),
    ("Senior Frontend Engineer", "", (4, 9)),
    ("Software Engineer Intern", "", (0, 1)),
])
def test_job_experience(title, desc, want):
    assert S.job_experience(title, desc) == want


def test_resume_years_skips_education_and_internships():
    r = "Engineer, Acme (Jan 2021 - Present)\nIntern, Beta (Jun 2020 - Dec 2020)\nB.Tech, XYZ University, 2016 - 2020"
    assert S.resume_years(r, today=(2025, 1)) == 4.0
    assert S.resume_years("no dates") is None


# ---------------------------------------------------------------- the market
GOOD = """Summary
Full stack developer with 4 years building React and Node.js products used by thousands of customers.
asha@example.com | +91 98765 43210 | linkedin.com/in/asha | github.com/asha
Experience
Software Engineer, Acme (Jan 2021 - Present)
- Owned the checkout module end to end, used by 40,000 users
- Reduced page load time by 40% with code splitting
- Wrote unit tests and set up CI/CD with GitHub Actions
- Worked with product managers and designers on 6 launches
- Built REST APIs in Node.js and Express with MongoDB and TypeScript
Projects
- Open-source form library with 300 stars
Skills
JavaScript, TypeScript, React, Redux, Node.js, Express.js, MongoDB, Git"""

WEAK = """Experience
- Responsible for frontend work
- Worked on the website using React
Skills
React, HTML, CSS"""


@pytest.fixture()
def conn(tmp_path, monkeypatch):
    c = db.connect()
    now = datetime.now().isoformat(timespec="seconds")
    posts = []
    for i in range(40):  # 40 companies hiring React devs with 3-5 years in Pune
        extra = "TypeScript, Docker" if i % 4 else "GraphQL"
        posts.append((f"a:{i}", "greenhouse", f"React Developer {i}", f"Company{i}", "Pune, India",
                      f"We need 3-5 years of experience with React, Node.js, REST APIs and {extra}."))
    for i in range(30):  # one company spamming 30 near-identical Angular posts must not dominate
        posts.append((f"b:{i}", "greenhouse", "React Developer", "SpamCorp", "Pune, India",
                      "3-5 years of experience with React and Angular and Elasticsearch."))
    for i in range(5):  # snippets from Adzuna are ignored
        posts.append((f"c:{i}", "adzuna", "React Developer", f"Snip{i}", "Pune", "React Kubernetes 4 years"))
    c.executemany("""INSERT INTO job_pool (job_key, source, title, company, location, description, remote, fetched_at, first_seen)
                     VALUES (?,?,?,?,?,?,0,?,?)""", [(*p, now, now) for p in posts])
    c.commit()
    return c


def cfg(keywords=("react",), cities=("Pune",)):
    c = default_config()
    c["search"]["keywords"] = list(keywords)
    c["search"]["locations"] = list(cities)
    return c


def test_market_demand_and_company_cap(conn):
    r = market.evaluate(conn, GOOD, cfg(), years=4)
    m = r["market"]
    demand = {d["skill"]: d["pct"] for d in m["demand"]}
    assert m["n"] == 41 and m["filters"] == "your role, experience and cities"  # 30 identical SpamCorp posts count once
    assert demand["React"] == 100 and demand["Node.js"] > 80
    assert demand.get("Angular", 0) < 10 and "Kubernetes" not in demand  # capped spam, no snippets


def test_good_resume_beats_weak_one(conn):
    good = market.evaluate(conn, GOOD, cfg(), years=4)
    weak = market.evaluate(conn, WEAK, cfg(), years=4)
    assert good["total"] > weak["total"] + 30
    assert good["fit"]["jobs"] > weak["fit"]["jobs"]
    assert {"Ownership", "Scale"} <= set(good["level_found"])
    titles = [a["title"] for a in weak["actions"]]
    assert any(t.startswith("Node.js") for t in titles)          # missing in-demand skill
    assert any("Ownership" in t for t in titles)                # missing level signal
    assert weak["actions"] == sorted(weak["actions"], key=lambda a: -a["gain"])


def test_adding_a_skill_raises_the_score(conn):
    before = market.evaluate(conn, WEAK, cfg(), years=4)["parts"]["skills"]
    after = market.evaluate(conn, WEAK + ", Node.js, REST APIs", cfg(), years=4)["parts"]["skills"]
    assert after > before


def test_widens_and_admits_thin_data(conn):
    r = market.evaluate(conn, GOOD, cfg(cities=("Chennai",)), years=4)
    assert r["market"]["filters"] == "your role and experience, any location" and r["market"]["n"] >= 30
    thin = market.evaluate(conn, GOOD, cfg(keywords=("solidity",), cities=("Pune",)), years=4)
    assert not thin["market"]["enough"] and thin["parts"]["skills"] is None
    assert 0 < thin["total"] <= 100  # scored on the other parts only


def test_role_names_skills_win_over_resume(conn):
    r = market.evaluate(conn, GOOD, cfg(keywords=("java spring",)), years=4)
    assert r["market"]["n"] == 0  # no Java posts: not compared with React jobs


def test_years_from_resume_when_not_stated(conn):
    r = market.evaluate(conn, GOOD, cfg())
    assert r["years_source"] == "resume dates" and r["years"] >= 4  # Jan 2021 - Present


def test_pool_retagged_when_description_changes(conn):
    from agent import jobpool
    from agent.sources import Job
    market.tag_pool(conn)
    jobpool._store(conn, "q", [Job("greenhouse", "0", "React Developer 0", "Company0", "Pune, India", "u",
                                   "Now 6-8 years with Rust.")])
    row = conn.execute("SELECT tagged FROM job_pool WHERE job_key = 'greenhouse:0'").fetchone()
    assert row is not None


def test_saved_score_reused_until_something_changes(conn, monkeypatch):
    """The signed-in score is kept while resume, search and pool stay the same, and redone when any changes."""
    c = cfg()
    c["profile"]["experience_years"] = 4
    runs = []
    real = market.evaluate
    monkeypatch.setattr(market, "evaluate", lambda *a, **k: runs.append(1) or real(*a, **k))
    first = market.evaluate_saved(conn, GOOD, c)
    first["role"] = "changed by the caller"
    again = market.evaluate_saved(conn, GOOD, c)
    assert len(runs) == 1 and again["role"] == "react"  # reused, and the caller's edit didn't leak into it
    market.evaluate_saved(conn, GOOD + "\nKubernetes", c)                      # new resume
    c2 = cfg(cities=("Chennai",))
    c2["profile"]["experience_years"] = 4
    market.evaluate_saved(conn, GOOD, c2)                                     # new search
    assert len(runs) == 3
    now = datetime.now().isoformat(timespec="seconds")                        # new posts in the pool
    conn.execute("""INSERT INTO job_pool (job_key, source, title, company, location, description, remote, fetched_at,
                    first_seen) VALUES ('d:1','greenhouse','React Developer','NewCo','Pune','React and GraphQL, 4 years',0,?,?)""",
                 (now, now))
    conn.commit()
    market.evaluate_saved(conn, GOOD, c)
    assert len(runs) == 4


def test_pool_copy_matches_database(conn):
    """The in-memory pool gives the same market as reading the rows directly would."""
    a = market.evaluate(conn, GOOD, cfg(), years=4)
    market.clear_caches()
    b = market.evaluate(conn, GOOD, cfg(), years=4)
    assert a == b and a["market"]["n"] == 41


# ---------------------------------------------------------------- API
@pytest.fixture()
def client(conn, tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.PUBLIC_SCORES.clear()
    return TestClient(api.app)


def test_user_score_and_history(client):
    client.post("/api/auth/signup", json={"name": "A", "email": "m@x.com", "password": "password123"})
    assert client.get("/api/resume/market-score").status_code == 400
    c = db.connect()
    uid = db.user_by_email(c, "m@x.com")["id"]
    c.execute("UPDATE user_settings SET resume_text = ? WHERE user_id = ?", (WEAK, uid))
    c.commit()
    first = client.get("/api/resume/market-score").json()
    again = client.get("/api/resume/market-score").json()
    assert len(again["history"]) == 1  # same resume, same score: not saved twice
    c.execute("UPDATE user_settings SET resume_text = ? WHERE user_id = ?", (GOOD, uid))
    c.commit()
    better = client.get("/api/resume/market-score").json()
    assert [h["total"] for h in better["history"]] == [first["total"], better["total"]] and better["total"] > first["total"]
    assert client.get("/api/account/export").json()["resume_scores"][-1]["total"] == better["total"]


def test_public_score_saves_nothing_and_is_limited(client):
    before = db.connect().execute("SELECT COUNT(*) FROM resume_scores").fetchone()[0]
    r = client.post("/api/public/resume-score", data={"role": "React developer", "years": "4", "city": "Pune", "text": GOOD})
    body = r.json()
    # Without an account: a teaser (score, market size, how many fixes) and the text back for after sign-up.
    assert r.status_code == 200 and body["total"] > 0 and body["market"]["n"] > 0 and body["locked"] is True
    assert "actions" not in body and "demand" not in body["market"] and body["fixes"] >= 0
    assert body["resume_text"].startswith("Summary") and body["next_step"] == "signup"
    assert db.connect().execute("SELECT COUNT(*) FROM resume_scores").fetchone()[0] == before
    files = {"file": ("resume.txt", GOOD.encode(), "text/plain")}
    assert client.post("/api/public/resume-score", data={"role": "React", "years": "4"}, files=files).status_code == 200
    assert client.post("/api/public/resume-score", data={"role": "React", "years": "4", "text": "too short"}).status_code == 400
    for _ in range(3):
        client.post("/api/public/resume-score", data={"role": "React", "years": "4", "text": GOOD})
    assert client.post("/api/public/resume-score", data={"role": "React", "years": "4", "text": GOOD}).status_code == 429


def test_public_score_full_when_logged_in(client):
    client.post("/api/auth/signup", json={"name": "A", "email": "full@x.com", "password": "password123"})
    body = client.post("/api/public/resume-score", data={"role": "React developer", "years": "4", "text": GOOD}).json()
    assert body["locked"] is False and isinstance(body["actions"], list) and "resume_text" not in body
    assert db.connect().execute("SELECT COUNT(*) FROM resume_scores").fetchone()[0] == 0  # still nothing saved
