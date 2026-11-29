from fastapi.testclient import TestClient

from agent import api, db, security, social
from agent.config import default_config

RESUME = """Experience
- Built a React checkout used by 40,000 users, raising conversion 12%
- Reduced page load time from 4s to 1.5s by code-splitting
- Worked on the admin panel in 2021
Skills: React, TypeScript, JavaScript, Node.js"""


def cfg(**profile):
    c = default_config("Asha")
    c["profile"].update(profile)
    return c


def test_post_uses_only_resume_facts():
    out = social.posts(cfg(experience_years=3), RESUME)
    li = out["linkedin"]
    assert li.startswith("I'm looking for my next role as a React developer with 3 years of experience.")
    assert "JavaScript, TypeScript, React, Node.js" in li            # resume spelling, only skills in the resume
    assert "sql" not in li.lower() and "git" not in li.lower()      # in the skills list but not in the resume
    assert "40,000 users" in li and "4s to 1.5s" in li and "2021" not in li
    assert "#OpenToWork" in li and "#JavaScript" in li
    assert out["missing"] == []


def test_x_version_fits_280():
    long = cfg(experience_years=3)
    long["search"]["locations"] = ["Bangalore", "Pune", "Hyderabad", "Chennai"]
    long["search"]["skills"] = ["JavaScript", "TypeScript", "React", "Node.js"]
    x = social.posts(long, RESUME + " " * 10)["x"]
    assert len(x) <= social.X_LIMIT


def test_missing_parts_are_explained():
    out = social.posts(cfg(), "Skills: nothing relevant here")
    assert len(out["missing"]) == 3
    assert "I'm looking for my next role as a React developer." in out["linkedin"]


def test_article():
    c = cfg()
    c["search"]["keywords"] = ["android engineer"]
    assert "as an Android engineer" in social.posts(c, "Android")["linkedin"]


def test_api(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "Asha", "email": "s@x.com", "password": "password123"})
    assert c.get("/api/social/post").status_code == 400
    conn = db.connect()
    uid = db.user_by_email(conn, "s@x.com")["id"]
    conn.execute("UPDATE user_settings SET resume_text = ? WHERE user_id = ?", (RESUME, uid))
    conn.commit()
    r = c.get("/api/social/post").json()
    assert "React developer" in r["linkedin"] and "Never invent" in r["prompt"] and len(r["x"]) <= 280

    from agent.llm import CostTracker
    from agent.providers import AI

    class FakeLLM:
        def __init__(self):
            self.cost = CostTracker()

        def ask(self, **kwargs):
            return {"linkedin": "Built React checkout for 40k users. Looking for React roles. #OpenToWork", "x": "React dev looking for roles. #OpenToWork"}

    monkeypatch.setattr(api, "make_ai", lambda ctx: AI(FakeLLM(), "claude", "m", "m", "own"))
    ai_res = c.post("/api/social/post")
    assert ai_res.status_code == 200
    assert "40k users" in ai_res.json()["linkedin"]


def test_post_for_a_place_audience_and_reason():
    """Get found: the brief reaches the AI, the answer is trimmed to the place's limit, bad options are refused."""
    seen = {}

    class LLM:
        def ask(self, **k):
            seen.update(k)
            return {"post": "x" * 400, "tips": ["Post it on Tuesday morning.", "Reply to every comment.", "a", "b"]}

    out = social.ai_post_for(LLM(), "m", cfg(), RESUME, "x", "recruiters", "layoff", "30 days notice")
    assert out["platform"] == "x" and len(out["post"]) <= social.X_LIMIT and len(out["tips"]) == 3
    assert "layoff" in seen["user"] and "recruiters" in seen["user"] and "30 days notice" in seen["user"]
    assert "<resume>" in seen["user"]
    try:
        social.ai_post_for(LLM(), "m", cfg(), RESUME, "myspace", "recruiters", "looking")
        raise AssertionError("unknown platform should fail")
    except ValueError:
        pass
