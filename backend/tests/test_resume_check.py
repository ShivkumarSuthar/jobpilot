import json

import pytest
from fastapi.testclient import TestClient

from agent import api, db, resume_check, security
from agent.config import default_config
from agent.sources import Job

GOOD = """Asha Rao
asha@example.com | +91 98765 43210 | linkedin.com/in/asha | github.com/asha

Experience
- Built a React checkout used by 40,000 users, raising conversion 12%
- Reduced page load time from 4s to 1.5s by code-splitting
- Led a team of 4 engineers to ship the admin panel in 6 weeks
- Designed REST APIs in Node.js handling 2M requests a day
- Migrated 30 screens to TypeScript, cutting bugs by 25%

Skills
React, TypeScript, Node.js, SQL

Projects
- Open-source form library with 300 GitHub stars

Education
B.Tech, Computer Science, 2019
""" + ("Worked across teams to plan and ship web features for customers. " * 30)

WEAK = """I am a developer. My skills are good.
- Responsible for frontend work in 2021
- Worked on the website using React 18
- Helped the team with testing and I fixed my bugs
"""


def by_id(result):
    return {i["id"]: i for i in result["items"]}


def test_good_resume_passes_most_checks():
    r = resume_check.checks(GOOD)
    items = by_id(r)
    for k in ("email", "phone", "linkedin", "github", "sections", "numbers", "weak_starts", "first_person"):
        assert items[k]["ok"], (k, items[k])
    assert r["passed"] >= 8


def test_weak_resume_gets_specific_fixes():
    items = by_id(resume_check.checks(WEAK))
    assert not items["linkedin"]["ok"] and "linkedin.com/in" in items["linkedin"]["fix"]
    assert not items["numbers"]["ok"]           # "2021" and "React 18" aren't results
    assert not items["weak_starts"]["ok"]
    assert not items["first_person"]["ok"]
    assert not items["length"]["ok"]


def test_years_and_versions_are_not_results():
    assert not resume_check.NUMBER.search("Joined in 2021 and used Python 3.11")
    assert resume_check.NUMBER.search("Cut costs by 30%") and resume_check.NUMBER.search("Mentored 5 interns")


def test_prompt_has_roles_gaps_and_no_invention_rule():
    cfg = default_config()
    p = resume_check.prompt(GOOD, cfg, ["GraphQL", "AWS"])
    assert "react" in p and "GraphQL, AWS" in p and "Never invent" in p and "[ASK" in p
    assert "<resume>" in p and "asha@example.com" in p
    assert "Skills that real job posts" not in resume_check.prompt(GOOD, cfg, [])


def test_api(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "A", "email": "r@x.com", "password": "password123"})
    assert c.get("/api/resume/check").status_code == 400
    conn = db.connect()
    uid = db.user_by_email(conn, "r@x.com")["id"]
    conn.execute("UPDATE user_settings SET resume_text = ? WHERE user_id = ?", (GOOD, uid))
    j = db.insert_job(conn, uid, Job("t", "1", "Dev", "A", "Pune", "u", "x"), [])
    conn.execute("UPDATE jobs SET score = 80, missing = ? WHERE id = ?", (json.dumps(["Kubernetes"]), j))
    conn.commit()
    r = c.get("/api/resume/check").json()
    assert r["checks"]["total"] == 9 and "Kubernetes" in r["prompt"]
    assert c.get("/api/stats").json()["top_missing_skills"] == [{"skill": "Kubernetes", "count": 1}]

    from agent.llm import CostTracker
    from agent.providers import AI

    class FakeLLM:
        def __init__(self):
            self.cost = CostTracker()

        def ask(self, **kwargs):
            return {
                "scores": [{"area": "ATS readability", "score": 8, "reason": "Clean headings"}],
                "top_fixes": [{"issue": "Add summary", "current_line": "Missing", "suggested_wording": "React dev with 4y"}],
                "bullet_rewrites": [{"before": "Worked on UI", "after": "Built React checkout", "ask_metric": "Conversion %?"}],
                "suggested_summary": "Senior React engineer with 4 years building high-traffic web apps.",
            }

    monkeypatch.setattr(api, "make_ai", lambda ctx: AI(FakeLLM(), "claude", "m", "m", "own"))
    rv = c.post("/api/resume/review")
    assert rv.status_code == 200
    assert rv.json()["review"]["scores"][0]["score"] == 8
    assert rv.json()["review"]["bullet_rewrites"][0]["ask_metric"] == "Conversion %?"

    put_res = c.put("/api/resume", json={"text": GOOD.replace("40,000 users", "50,000 users")})
    assert put_res.status_code == 200
    assert "50,000 users" in put_res.json()["text"]
    assert "50,000 users" in c.get("/api/resume").json()["text"]
