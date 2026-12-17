"""Free tool pages: a teaser without an account, the full result when logged in, nothing saved, rate limits."""
import pytest
from fastapi.testclient import TestClient

from agent import api, routes_tools

RESUME = """Asha Rao
asha@example.com | +91 98765 43210 | linkedin.com/in/asha | github.com/asha
Experience
Software Engineer, Acme (Jan 2021 - Present)
- Built REST APIs in Node.js and Express used by 40,000 users
- Reduced page load time by 40% with React code splitting
- Wrote unit tests in Jest and set up CI/CD with GitHub Actions
Skills
JavaScript, TypeScript, React, Node.js, Express.js, MongoDB, Git
Education
B.Tech, XYZ University, 2016 - 2020"""

JD = """We are hiring a Full Stack Developer with 3-5 years of experience.
Requirements: strong React and TypeScript, Node.js APIs, PostgreSQL and Docker on AWS.
Nice to have: GraphQL. You will work with React every day and own Node.js services end to end."""

SCAM = """Urgent hiring for data entry work from home. No interview, joining today.
Pay a refundable registration fee of Rs 1500 to confirm your seat. Contact on WhatsApp only.
Earn daily payment of Rs 3000. Send your Aadhaar and bank details to hrjobs.desk@gmail.com"""


@pytest.fixture()
def client():
    routes_tools._HITS.clear()
    yield TestClient(api.app)
    routes_tools._HITS.clear()


def _login(c: TestClient, email: str) -> None:
    assert c.post("/api/auth/signup", json={"name": "A", "email": email, "password": "password123"}).status_code == 200


def test_keyword_check_teaser_then_full(client):
    teaser = client.post("/api/public/tools/keyword-check", data={"jd": JD, "text": RESUME}).json()
    assert teaser["locked"] is True and teaser["next_step"] == "signup"
    assert teaser["missing_count"] >= 3 and teaser["matched_count"] >= 3 and 0 < teaser["match_pct"] < 100
    assert "missing" not in teaser and teaser["resume_text"].startswith("Asha")
    assert teaser["jd_years"] == [3, 5]

    _login(client, "kw@x.com")
    full = client.post("/api/public/tools/keyword-check", data={"jd": JD, "text": RESUME}).json()
    assert full["locked"] is False and "resume_text" not in full
    missing = [m["skill"] for m in full["missing"]]
    assert {"PostgreSQL", "Docker"} <= set(missing) and "React" in [m["skill"] for m in full["matched"]]
    assert full["match_pct"] == teaser["match_pct"]

    bad = client.post("/api/public/tools/keyword-check", data={"jd": "Hiring now. " * 20, "text": RESUME})
    assert bad.status_code == 400  # a post with no skills in it can't be checked


def test_fake_job_check_always_shows_the_risk(client):
    teaser = client.post("/api/public/tools/fake-job-check", data={"post": SCAM, "company": "Global Jobs"}).json()
    assert teaser["locked"] is True and teaser["level"] == "high" and teaser["counts"]["scam"] >= 2
    assert "flags" not in teaser

    _login(client, "scam@x.com")
    full = client.post("/api/public/tools/fake-job-check", data={"post": SCAM}).json()
    assert full["locked"] is False and any("fee" in f.lower() for f in full["flags"]["scam"])

    fine = client.post("/api/public/tools/fake-job-check", data={"post": JD, "company": "Acme"}).json()
    assert fine["level"] == "low"


def test_ats_check_and_rate_limit(client):
    teaser = client.post("/api/public/tools/ats-check", data={"text": RESUME}).json()
    assert teaser["locked"] is True and teaser["total"] >= 5 and 0 <= teaser["score"] <= 100 and "items" not in teaser
    assert client.post("/api/public/tools/ats-check", data={"text": "too short"}).status_code == 400

    for _ in range(routes_tools.ANON_PER_HOUR - 1):
        client.post("/api/public/tools/ats-check", data={"text": RESUME})
    assert client.post("/api/public/tools/ats-check", data={"text": RESUME}).status_code == 429
    # Another tool has its own allowance.
    assert client.post("/api/public/tools/keyword-check", data={"jd": JD, "text": RESUME}).status_code == 200

    _login(client, "ats@x.com")
    full = client.post("/api/public/tools/ats-check", data={"text": RESUME}).json()
    assert full["locked"] is False and len(full["items"]) == full["total"]


HEADLINE = "Data Analyst | SQL, Power BI, Python | Turning sales data into decisions"
ABOUT = ("Data analyst with 2 years in retail. I work in SQL, Python and Power BI every day. Built 12 dashboards used "
         "by 300 sales staff and cut weekly reporting time by 40%. Cleaned and joined data from 5 systems so finance "
         "could close the month 3 days sooner. Currently learning dbt and Airflow, and writing about what I learn. "
         "Open to data analyst and BI roles in Bangalore or remote. Reach me at asha@example.com")
SKILLS = "SQL, Python, Power BI, Pandas, Statistics, Data Cleaning, Dashboards, DAX, Storytelling, Tableau"
MARKET = {"role": {"slug": "data-analyst", "name": "Data Analyst"}, "sample": 40, "window_days": 30,
          "skills": [{"skill": s, "pct": p, "category": "data"} for s, p in
                     (("SQL", 80), ("Excel", 70), ("Power BI", 60), ("Python", 50), ("Tableau", 30))]}


def test_profile_check_teaser_then_full(client, monkeypatch):
    from agent import profile_check
    monkeypatch.setattr(profile_check, "role_skills", lambda conn, slug: MARKET if slug == "data-analyst" else None)
    form = {"platform": "linkedin", "headline": HEADLINE, "about": ABOUT, "skills": SKILLS, "role": "data-analyst"}
    teaser = client.post("/api/public/tools/profile-check", data=form).json()
    assert teaser["locked"] is True and "items" not in teaser
    assert teaser["role"] == {"role": MARKET["role"], "have": 4, "missing": 1, "sample": 40}  # Excel is missing
    assert teaser["total"] == 14 and 0 < teaser["score"] <= 100

    _login(client, "profile@x.com")
    full = client.post("/api/public/tools/profile-check", data=form).json()
    assert full["locked"] is False and full["score"] == teaser["score"]
    assert [s["skill"] for s in full["role"]["skills"] if not s["have"]] == ["Excel"]
    ok = {i["id"]: i["ok"] for i in full["items"]}
    assert ok["headline_role"] and ok["headline_skills"] and ok["about_numbers"] and ok["reach"] and ok["skills_count"]

    weak = {"platform": "naukri", "headline": "Student at XYZ college looking for opportunities",
            "about": "I am a hardworking and passionate fresher, a quick learner and a team player.", "skills": "Communication"}
    r = client.post("/api/public/tools/profile-check", data=weak).json()
    bad = {i["id"] for i in r["items"] if not i["ok"]}
    assert {"headline_role", "headline_no_hunt", "buzzwords", "skills_count", "about_numbers"} <= bad
    assert "reach" not in {i["id"] for i in r["items"]} and r["role"] is None  # LinkedIn-only check; no role picked

    assert client.post("/api/public/tools/profile-check", data={**form, "role": "astronaut"}).status_code == 400
    assert client.post("/api/public/tools/profile-check", data={**form, "platform": "x"}).status_code == 400
    assert client.post("/api/public/tools/profile-check", data={**form, "about": "short"}).status_code == 400
    roles = client.get("/api/public/tools/profile-roles").json()["roles"]
    assert {"slug": "data-analyst", "name": "Data Analyst"} in roles


BULLETS = """- Reduced payment API p95 latency from 420ms to 180ms by adding Redis caching
- Responsible for testing the mobile app
- Increased revenue by 300% across 50 projects with 100% success
Experience"""


def test_bullet_scores_follow_the_rules():
    from agent import bullet_check

    r = bullet_check.report(BULLETS)
    assert r["count"] == 3  # the one-word heading is not a bullet
    good, weak, fake = r["bullets"]
    assert good["score"] == 100
    assert {i["id"] for i in weak["items"] if not i["ok"]} >= {"start", "result"}
    # A made-up-looking number is neither believable nor a result.
    assert {i["id"] for i in fake["items"] if not i["ok"]} == {"result", "believable"}
    assert bullet_check.report("- Grew sign-ups from 2,000 to 9,000 (350%) in 6 months")["bullets"][0]["score"] == 100
    # Three bullets opening with the same word cost points.
    same = "\n".join(f"- Built feature {i} used by {i * 100} users every week" for i in range(1, 4))
    assert bullet_check.report(same)["repeated"] == ["built"]


def test_bullet_check_teaser_then_full(client):
    teaser = client.post("/api/public/tools/bullet-check", data={"text": BULLETS}).json()
    assert teaser["locked"] is True and teaser["count"] == 3 and "bullets" not in teaser
    assert teaser["weakest"]["score"] < 100 and teaser["bullets_text"] == BULLETS
    assert client.post("/api/public/tools/bullet-check", data={"text": "short"}).status_code == 400
    _login(client, "bullets@x.com")
    full = client.post("/api/public/tools/bullet-check", data={"text": BULLETS}).json()
    assert full["locked"] is False and len(full["bullets"]) == 3


def test_length_report_bands():
    from agent import length_check

    short = length_check.report(RESUME, years=3)
    assert short["level"] == "mid" and short["verdict"] == "short" and short["fixes"]
    assert {s["name"] for s in short["sections"]} >= {"experience", "skills", "education"}
    long_text = RESUME + "\n" + "\n".join(f"- Built service {i} that handled 1,000 requests a minute for the payments team "
                                          f"and reduced failures by 20% after a long migration away from the old monolith"
                                          for i in range(40))
    long = length_check.report(long_text, years=3)
    assert long["verdict"] == "long" and long["long_bullet_count"] == 0
    # A senior may use two pages; the same words for a fresher are too long.
    senior = length_check.report(RESUME + "\n" + "word " * 600, years=8, pdf_pages=2)
    assert senior["level"] == "senior" and senior["verdict"] == "good"
    assert length_check.report(RESUME + "\n" + "word " * 600, years=0, pdf_pages=2)["verdict"] == "long"


def test_length_check_teaser_then_full(client):
    teaser = client.post("/api/public/tools/length-check", data={"text": RESUME, "years": "2"}).json()
    assert teaser["locked"] is True and teaser["verdict"] == "short" and "fixes" not in teaser and teaser["fix_count"] >= 1
    _login(client, "length@x.com")
    full = client.post("/api/public/tools/length-check", data={"text": RESUME, "years": "2"}).json()
    assert full["locked"] is False and full["fixes"]
