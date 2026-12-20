"""The Chrome extension's calls, in the order its side panel makes them (frontend/extension/panel.js).
Checks every endpoint it uses still answers the way the panel expects, with and without coins.
No network, no AI: the AI client and the recruiter search are faked."""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from agent import api, coins, db, people, platform_settings, security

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


def test_new_user_gets_welcome_coins_and_runs_out(env):
    c = env.c
    welcome = coins.config(db.connect())["signup_coins"]
    assert c.get("/api/auth/me").json()["coins"] == welcome              # the panel can show the balance
    first = save(c, 1)                                    # Save & score: 1 coin
    assert first["scored"] and first["job"]["score"] == 77
    assert c.get("/api/auth/me").json()["coins"] == welcome - coins.rate(db.connect(), "score")
    again = save(c, 1)                                    # same job again: opens the saved one, no coins
    assert again["duplicate"] and again["job"]["id"] == first["job"]["id"]
    later = save(c, 3, score=False)                       # Save for later: no AI, no coins
    assert later["note"] == api.SUBMITTED_NOTE  # saved; shared with others only after review

    conn = db.connect()                                   # coins used up
    from agent import platform_settings
    platform_settings.save_settings(conn, {"interview_prep_enabled": True})
    conn.execute("UPDATE coin_lots SET remaining = 0 WHERE user_id = ?", (env.uid,))
    conn.commit()
    second = save(c, 2)                                   # saved, with a plain note
    assert not second["scored"] and "spark" in second["note"]
    jid = second["job"]["id"]
    r = c.post(f"/api/jobs/{jid}/score")                  # Score button: 402 -> panel shows "Buy coins"
    assert r.status_code == 402 and "spark" in r.json()["detail"]

    j = first["job"]["id"]
    assert c.get(f"/api/jobs/{j}").json()["id"] == j
    for path in ("resume", "email", "cover-letter", "interview-prep", "people"):
        assert c.post(f"/api/jobs/{j}/{path}").status_code == 402, path
    assert c.get(f"/api/jobs/{j}/people").json()["configured"] is True  # reading saved results stays free
    assert c.get(f"/api/jobs/{j}/warm").status_code == 200

    assert c.patch(f"/api/jobs/{j}", json={"status": "applied"}).json()["status"] == "applied"
    assert c.get("/api/followups").status_code == 200
    assert c.post(f"/api/jobs/{j}/followup").status_code in (200, 400)  # not due yet is a plain 400
    assert len(c.get("/api/jobs").json()) >= 3


def test_every_action_costs_its_coins(env):
    c = env.c
    conn = db.connect()
    coins.grant(conn, env.uid, 1000, "purchase")
    platform_settings.save_settings(conn, {"interview_prep_enabled": True})  # off by default ("coming soon")
    start = coins.balance(conn, env.uid)
    j = save(c, 1)["job"]["id"]
    for path in ("resume", "email", "cover-letter", "interview-prep"):
        assert c.post(f"/api/jobs/{j}/{path}").status_code == 200, path
    found = c.post(f"/api/jobs/{j}/people")
    assert found.status_code == 200 and "recruiters" in found.json()["result"]
    assert c.post(f"/api/jobs/{j}/people").status_code == 200           # saved results: no coins
    note = c.post(f"/api/jobs/{j}/linkedin-note", json={"name": "Priya Sharma", "headline": "Technical Recruiter"})
    assert note.status_code == 200 and note.json()["note"]
    cfg = c.get("/api/config").json()
    cfg["profile"]["colleges"] = ["IIT Delhi"]
    c.put("/api/config", json=cfg)
    assert c.post(f"/api/jobs/{j}/warm").status_code == 200
    r = coins.config(db.connect())["rates"]
    spent = sum(r[k] for k in ("score", "resume", "email", "cover_letter", "interview_prep", "people",
                               "linkedin_note", "warm"))
    assert coins.balance(db.connect(), env.uid) == start - spent
    hist = c.get("/api/billing").json()["history"]
    assert {h["kind"] for h in hist} >= {"score", "resume", "email", "people", "signup", "purchase"}


def test_a_failed_ai_call_gives_the_coins_back(env, monkeypatch):
    """A broken AI key or a network error must not cost the user coins."""
    from agent.llm import LLMError

    def broken(*a, **k):
        raise LLMError("The AI service isn't working right now (its key was rejected).")

    conn = db.connect()
    before = coins.balance(conn, env.uid)
    monkeypatch.setattr(api, "score_job", broken)
    first = save(env.c, 1)
    assert not first["scored"] and "isn't working" in first["note"]
    conn = db.connect()
    assert coins.balance(conn, env.uid) == before                           # coins back
    assert conn.execute("SELECT COUNT(*) FROM usage WHERE kind = 'score_failed'").fetchone()[0] == 1  # cost kept

    monkeypatch.setattr(api, "tailor_resume_verified", broken)
    j = first["job"]["id"]
    assert env.c.post(f"/api/jobs/{j}/resume").status_code == 400
    assert coins.balance(db.connect(), env.uid) == before
    kinds = [h["kind"] for h in env.c.get("/api/billing").json()["history"]]
    assert kinds.count("refund") == 2


def test_me_gives_the_panel_its_account_and_coins(env):
    """The panel shows the balance, today's use and each button's price, and notices another account logging in."""
    r = env.c.get("/api/auth/me")
    assert r.headers["X-Account"] == str(env.uid)                      # which account answered
    me = r.json()
    assert me["coin_rates"]["score"] == coins.rate(db.connect(), "score") and me["coins_spent_today"] == 0
    assert me["daily_coins"] and me["daily_coins"]["coins"] == coins.DEFAULT_DAILY_COINS
    save(env.c, 1)                                                      # Save & score: 1 coin
    assert env.c.get("/api/auth/me").json()["coins_spent_today"] == coins.rate(db.connect(), "score")
    other = TestClient(api.app)
    other.post("/api/auth/signup", json={"name": "Ravi", "email": "ravi@x.com", "password": "password123"})
    assert other.get("/api/jobs").headers["X-Account"] != str(env.uid)  # another account: the panel switches
