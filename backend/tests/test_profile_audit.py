"""Portal profile audit (agent/profile_audit.py): honest score, resume-only suggestions, AI output checked."""
from fastapi.testclient import TestClient

from agent import db, profile_audit as pa, routes_profile, security
from agent.config import default_config

RESUME = """Experience
- Built a React checkout used by 40,000 users, raising conversion 12%
- Reduced page load time from 4s to 1.5s with Next.js code-splitting
Skills: React, TypeScript, JavaScript, Node.js, Next.js"""


def cfg(**profile):
    c = default_config("Asha")
    c["profile"].update(profile)
    c["search"]["keywords"] = ["React developer"]
    return c


def test_weak_profile_scores_low_with_fixes():
    out = pa.audit(None, cfg(experience_years=4), RESUME,
                   {"portal": "naukri", "headline": "Software Engineer", "summary": "", "skills": ["HTML"],
                    "notice_period": "", "location": "Pune"})
    assert out["score"] < 40
    failed = {c["id"] for c in out["checks"] if not c["ok"]}
    assert {"headline_role", "headline_skills", "headline_years", "skills_match", "summary", "notice"} <= failed
    assert all(c["fix"] for c in out["checks"] if not c["ok"])


def test_strong_profile_scores_high():
    out = pa.audit(None, cfg(experience_years=4), RESUME, {
        "portal": "naukri",
        "headline": "React Developer | TypeScript, Next.js, Node.js | 4 Yrs",
        "summary": "I build React and Next.js apps. " * 8 + "Raised checkout conversion 12% for 40,000 users.",
        "skills": ["React", "TypeScript", "JavaScript", "Node.js", "Next.js", "Redux", "HTML", "CSS"],
        "notice_period": "Immediate", "location": "Pune"})
    assert out["score"] >= 90 and out["label"] == "Strong"


def test_suggestions_use_only_resume_facts():
    c = cfg(experience_years=4)
    c["search"]["skills"] = ["React", "GraphQL", "TypeScript"]  # GraphQL isn't in the resume
    out = pa.audit(None, c, RESUME, {"portal": "linkedin", "headline": "", "summary": ""})
    head = out["suggested"]["headline"]
    assert head.startswith("React developer") and "4 Yrs" in head and "GraphQL" not in head
    assert "GraphQL" not in out["suggested"]["skills"]
    assert len(head) <= pa.HEADLINE_LIMIT["linkedin"]


def test_unread_fields_are_not_failed():
    out = pa.audit(None, cfg(), RESUME, {"portal": "naukri", "headline": "React Developer", "skills": None,
                                         "notice_period": None, "location": None})
    ids = {c["id"] for c in out["checks"]}
    assert not ids & {"notice", "location", "skills_count"}


def test_spelling_variants_for_exact_match_search():
    assert pa.variants("React", "I use React daily") == ["reactjs", "react.js"]
    assert pa.variants("React", "React, ReactJS and React.js") == ["react js"]


def test_rewrite_drops_invented_skills_and_numbers():
    raw = {"headline": "React Developer | GraphQL, TypeScript | 4 Yrs",
           "summary": "I build React apps with TypeScript. I cut costs by 70% using Kubernetes. "
                      "Raised checkout conversion 12% for 40,000 users.\nOpen to React roles."}
    out = pa.check_rewrite(raw, RESUME, "React developer | React | 4 Yrs", "naukri", 4.0)
    assert out["headline"] == "React developer | React | 4 Yrs"  # GraphQL isn't in the resume
    assert "Kubernetes" not in out["summary"] and "70%" not in out["summary"]
    assert "12%" in out["summary"] and "Open to React roles." in out["summary"]
    assert len(out["removed"]) == 2


def test_api(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    from agent import api
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "Asha", "email": "p@x.com", "password": "password123"})
    body = {"portal": "linkedin", "headline": "Engineer", "summary": "", "skills": ["React"]}
    assert c.post("/api/profile/audit", json=body).status_code == 400  # no resume yet
    conn = db.connect()
    uid = db.user_by_email(conn, "p@x.com")["id"]
    conn.execute("UPDATE user_settings SET resume_text = ? WHERE user_id = ?", (RESUME, uid))
    conn.commit()
    r = c.post("/api/profile/audit", json=body)
    assert r.status_code == 200 and 0 <= r.json()["score"] <= 100
    assert c.post("/api/profile/audit", json={**body, "portal": "monster"}).status_code == 422

    from agent.llm import CostTracker
    from agent.providers import AI

    class FakeLLM:
        def __init__(self):
            self.cost = CostTracker()

        def ask(self, **kwargs):
            return {"headline": "React Developer | TypeScript | Kafka", "summary": "I build React apps."}

    monkeypatch.setattr(routes_profile, "make_ai", lambda ctx: AI(FakeLLM(), "claude", "m", "m", "own"))
    r = c.post("/api/profile/rewrite", json=body)
    assert r.status_code == 200, r.text
    assert "Kafka" not in r.json()["headline"] and r.json()["summary"] == "I build React apps."


def test_rules_checks_buzzwords_backing_and_gate_order():
    c = cfg(experience_years=4)
    c["search"]["keywords"] = ["React developer", "Frontend engineer"]
    out = pa.audit(None, c, RESUME, {
        "portal": "linkedin", "headline": "React Developer | Next.js | 4 Yrs",
        "summary": "Passionate team player.", "skills": ["React", "Next.js", "TypeScript"],
        "experience_text": "Built a React checkout"})
    by = {x["id"]: x for x in out["checks"]}
    assert not by["buzzwords"]["ok"] and "passionate" in by["buzzwords"]["fix"]
    assert not by["title_variants"]["ok"] and "Frontend engineer" in by["title_variants"]["fix"]
    assert not by["headline_proof"]["ok"]           # the resume has numbers the headline could use
    assert 0 < by["skills_backed"]["points"] < 5     # React used in work, Next.js/TypeScript only listed
    gates = [x["gate"] for x in out["checks"]]
    assert gates == sorted(gates, key=pa.GATE_ORDER.index)
