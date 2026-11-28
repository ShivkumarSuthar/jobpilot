"""The Chrome extension's calls, in the order its side panel makes them (frontend/extension/panel.js).
Checks every endpoint it uses still answers the way the panel expects, for a free and a paid user.
No network, no AI: the AI client and the recruiter search are faked."""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from agent import api, db, people, plans, platform_settings, security

DESC = "We are hiring a React developer to build our payments dashboard with TypeScript and Node.js. " * 3


class FakeLLM:
    cost = SimpleNamespace(usd=0.001, calls=1, input_tokens=10, output_tokens=10, summary=lambda: "1 call")

    def ask(self, **k):  # every document the panel can ask for
        schema = k.get("schema") or {}
        props = schema.get("properties", {})
        if "questions" in props:
            return {"questions": [{"category": "technical", "question": "q", "why_likely": "w", "what_they_test": "t",
                                   "star_outline": "s"}], "weak_spots": [], "questions_to_ask": [],
                    "research_checklist": []}
        if "subject" in props:
            return {"subject": "Application: React Developer", "body": "Hello, I applied today."}
        if "summary" in props or "experience" in props:
            return {"name": "Asha", "headline": "React developer", "contact": "", "summary": "React developer.",
                    "skills": ["React"], "experience": [], "projects": [], "education": [], "keywords_used": [],
                    "gaps": []}
        return "Dear team, I'd like to apply."


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    ai = SimpleNamespace(llm=FakeLLM(), scoring_model="m", writing_model="m", billing="platform", provider="claude")
    monkeypatch.setattr(api, "choose", lambda ctx: SimpleNamespace(provider="claude", billing="platform"))
    monkeypatch.setattr(api, "make_ai", lambda ctx: ai)
    monkeypatch.setattr(api, "score_job", lambda *a, **k: {"score": 77, "verdict": "good", "matching_skills": ["React"],
                                                            "missing_skills": ["Kafka"], "reason": "Fits.",
                                                            "red_flags": []})
    monkeypatch.setattr(people, "_serper", lambda key, q: [
        {"title": "Priya Sharma - Technical Recruiter - Acme | LinkedIn", "link": "https://in.linkedin.com/in/priya",
         "snippet": "Recruiter at Acme"}])
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "Asha", "email": "asha@x.com", "password": "password123"}).status_code == 200
    conn = db.connect()
    uid = db.user_by_email(conn, "asha@x.com")["id"]
    conn.execute("UPDATE user_settings SET resume_text = 'Asha. React developer, 4 years, TypeScript, Node.js.' "
                 "WHERE user_id = ?", (uid,))
    conn.commit()
    platform_settings.set_key(conn, "serper_key", "test")
    return SimpleNamespace(c=c, uid=uid)


def save(c, n=1, score=True):
    r = c.post("/api/jobs/manual", json={"url": f"https://jobs.acme.com/{n}", "title": "React Developer",
                                          "company": f"Acme {n}", "location": "Pune", "description": DESC,
                                          "score": score})
    assert r.status_code == 200, r.text
    return r.json()


def test_panel_login_check(env):
    assert env.c.get("/api/auth/me").json()["email"] == "asha@x.com"
    assert TestClient(api.app).get("/api/auth/me").status_code == 401   # logged out: panel shows "Log in"


def test_free_user_flow(env):
    c = env.c
    first = save(c, 1)                                    # Save & score: uses today's free AI score
    assert first["scored"] and first["job"]["score"] == 77
    again = save(c, 1)                                    # same job again: opens the saved one
    assert again["duplicate"] and again["job"]["id"] == first["job"]["id"]
    second = save(c, 2)                                   # free score used: saved, with a plain note
    assert not second["scored"] and "free AI score" in second["note"]
    jid = second["job"]["id"]
    later = save(c, 3, score=False)                       # Save for later: no AI
    assert later["note"] == "Saved for later."
    r = c.post(f"/api/jobs/{jid}/score")                  # Score button: 402 -> panel shows "See plans"
    assert r.status_code == 402 and "free AI score" in r.json()["detail"]

    j = first["job"]["id"]
    assert c.get(f"/api/jobs/{j}").json()["id"] == j
    assert c.post(f"/api/jobs/{j}/resume").status_code == 200          # the free application
    assert c.post(f"/api/jobs/{j}/email").status_code == 200           # same job: included
    assert c.post(f"/api/jobs/{j}/cover-letter").status_code == 200
    assert c.post(f"/api/jobs/{jid}/resume").status_code == 402        # another job: needs a plan
    assert c.post(f"/api/jobs/{j}/interview-prep").status_code == 402  # practice: paid plans
    assert c.get(f"/api/jobs/{j}/people").json()["configured"] is True
    assert c.post(f"/api/jobs/{j}/people").status_code == 402          # recruiter search: paid plans
    assert c.get(f"/api/jobs/{j}/warm").status_code == 200

    assert c.patch(f"/api/jobs/{j}", json={"status": "applied"}).json()["status"] == "applied"
    assert c.get("/api/followups").status_code == 200
    assert c.post(f"/api/jobs/{j}/followup").status_code in (200, 400)  # not due yet is a plain 400
    assert len(c.get("/api/jobs").json()) >= 3


def test_paid_user_flow(env):
    c = env.c
    plans.add_pass(db.connect(), env.uid, "max")
    j = save(c, 1)["job"]["id"]
    assert c.post(f"/api/jobs/{j}/score").json()["score"] == 77
    for path in ("resume", "email", "cover-letter", "interview-prep"):
        assert c.post(f"/api/jobs/{j}/{path}").status_code == 200, path
    found = c.post(f"/api/jobs/{j}/people")
    assert found.status_code == 200 and "recruiters" in found.json()["result"]
    note = c.post(f"/api/jobs/{j}/linkedin-note", json={"name": "Priya Sharma", "headline": "Technical Recruiter"})
    assert note.status_code == 200 and note.json()["note"]
    cfg = c.get("/api/config").json()
    cfg["profile"]["colleges"] = ["IIT Delhi"]
    c.put("/api/config", json=cfg)
    assert c.post(f"/api/jobs/{j}/warm").status_code == 200
    u = plans.usage(db.connect(), env.uid)
    assert u["applications"]["used"] == 1 and u["practice"]["used"] == 1 and u["recruiter"]["used"] >= 1


def test_a_failed_ai_call_doesnt_use_the_plan(env, monkeypatch):
    """A broken AI key or a network error must not cost the user a score or an application."""
    from agent.llm import LLMError

    def broken(*a, **k):
        raise LLMError("The AI service isn't working right now (its key was rejected).")

    monkeypatch.setattr(api, "score_job", broken)
    first = save(env.c, 1)
    assert not first["scored"] and "isn't working" in first["note"]
    conn = db.connect()
    assert plans.usage(conn, env.uid)["score"]["used_today"] == 0           # free score still there
    assert conn.execute("SELECT COUNT(*) FROM usage WHERE kind = 'score_failed'").fetchone()[0] == 1  # cost kept

    monkeypatch.setattr(api, "tailor_resume", broken)
    j = first["job"]["id"]
    assert env.c.post(f"/api/jobs/{j}/resume").status_code == 400
    assert plans.usage(db.connect(), env.uid)["applications"]["used"] == 0  # free application still there
