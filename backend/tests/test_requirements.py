"""JD requirements, resume evidence and the skill bank (agent/requirements.py, tailoring step 1)."""
import pytest
from fastapi.testclient import TestClient

from agent import api, coins, db, requirements, security
from agent.sources import Job

RESUME = """Asha Rao
asha@example.com
HTML Developer
EXPERIENCE
Web Developer, Pixel Co, Jan 2025 - Present
- Built responsive landing pages in HTML5 and CSS3 for 30+ clients
- Wrote JavaScript for form validation and sliders
SKILLS
HTML, CSS, JavaScript, Git
"""

JD = ("We are hiring a Frontend Developer with 3+ years of experience. Must have: React, TypeScript, JavaScript, "
      "responsive design, REST APIs. Nice to have: Next.js, Go. You will own frontend performance and work with designers.")


def ai_output(**over) -> dict:
    reqs = [
        {"text": "React", "kind": "skill", "weight": "must", "terms": ["React", "ReactJS"], "status": "unknown",
         "evidence": "", "related_to": "", "question": "Have you worked with React?"},
        {"text": "TypeScript", "kind": "skill", "weight": "must", "terms": ["TypeScript"], "status": "related",
         "evidence": "Wrote JavaScript for form validation and sliders", "related_to": "JavaScript", "question": ""},
        # the AI says unknown, but it IS in the resume: the code must find it
        {"text": "JavaScript", "kind": "skill", "weight": "must", "terms": ["JavaScript"], "status": "unknown",
         "evidence": "", "related_to": "", "question": "Do you know JavaScript?"},
        # the AI claims found with made-up evidence: must not count
        {"text": "REST APIs", "kind": "skill", "weight": "must", "terms": ["REST APIs"], "status": "found",
         "evidence": "Integrated REST APIs for a payments dashboard", "related_to": "", "question": ""},
        {"text": "Next.js", "kind": "skill", "weight": "nice", "terms": ["Next.js"], "status": "unknown",
         "evidence": "", "related_to": "", "question": "Next.js?"},
        # "Go" must not match "go" in ordinary words
        {"text": "Go", "kind": "skill", "weight": "nice", "terms": ["Go"], "status": "unknown",
         "evidence": "", "related_to": "", "question": "Go?"},
        {"text": "Own frontend performance", "kind": "duty", "weight": "must", "terms": [], "status": "unknown",
         "evidence": "", "related_to": "", "question": "Have you improved page speed?"},
        {"text": "3+ years of experience", "kind": "experience", "weight": "must", "terms": [], "status": "unknown",
         "evidence": "", "related_to": "", "question": ""},
        {"text": "ReactJS", "kind": "skill", "weight": "must", "terms": ["React.js"], "status": "unknown",  # duplicate
         "evidence": "", "related_to": "", "question": ""},
    ]
    out = {"role_title": "Frontend Developer", "required_years": "3+ years", "resume_role": "HTML Developer",
           "role_shift": "adjacent", "requirements": reqs}
    out.update(over)
    return out


def row():
    return {"title": "Frontend Developer", "description": JD}


def test_whole_word_matching():
    norm = requirements._norm("JavaScript, reactive forms, go to market, NextJS, C++")
    have = requirements.skills.extract("NextJS, C++")
    assert not requirements._has_term(norm, "Java")
    assert not requirements._has_term(norm, "React")
    assert not requirements._has_term(norm, "Go")
    assert requirements._has_term(norm, "Next.js", have)
    assert requirements._has_term(norm, "C++", have)


def test_clean_checks_every_status_against_the_resume():
    doc = requirements.clean(ai_output(), RESUME, row())
    by = {r["text"]: r for r in doc["requirements"]}
    assert len(doc["requirements"]) == 8                          # duplicate React dropped
    assert by["JavaScript"]["status"] == "found"                   # found by the code, not the AI
    assert "JavaScript" in by["JavaScript"]["evidence"]
    assert by["REST APIs"]["status"] == "unknown"                  # made-up evidence is not trusted
    assert by["REST APIs"]["evidence"] == ""
    assert by["TypeScript"]["status"] == "related"
    assert by["TypeScript"]["evidence"].startswith("Wrote JavaScript")
    assert by["Go"]["status"] == "unknown"
    assert by["3+ years of experience"]["status"] == "unknown"    # resume dates: ~2 years, job asks 3+
    assert [r["id"] for r in doc["requirements"]] == [f"r{i}" for i in range(1, 9)]
    assert all(r["question"] for r in doc["requirements"] if r["status"] != "found")


def test_years_from_resume_dates():
    doc = requirements.clean(ai_output(), RESUME.replace("Jan 2025", "Jan 2015"), row())
    exp = next(r for r in doc["requirements"] if r["kind"] == "experience")
    assert exp["status"] == "found" and "years" in exp["evidence"]


def test_view_match_numbers_and_bank():
    doc = requirements.clean(ai_output(), RESUME, row())
    v = requirements.view(doc)
    assert v["match"]["before"] == v["match"]["now"]
    assert v["match"]["max"] == 100
    assert v["checklist_mode"] is True                             # adjacent role with many open questions
    assert v["questions"][0] in {r["id"] for r in doc["requirements"] if r["weight"] == "must"}

    bank = [
        {"skill_key": requirements.skill_key("ReactJS"), "has": 1, "id": 1, "source": "work", "place": "Pixel Co",
         "level": "regular", "detail": ""},
        {"skill_key": requirements.skill_key("Go"), "has": 0, "id": 2, "source": "", "place": "", "level": "", "detail": ""},
    ]
    v2 = requirements.view(doc, bank)
    by = {r["text"]: r for r in v2["requirements"]}
    assert by["React"]["state"] == "confirmed" and by["React"]["answer"]["place"] == "Pixel Co"
    assert by["Go"]["state"] == "no"
    assert v2["match"]["now"] > v["match"]["now"]
    assert v2["match"]["max"] < 100                                # a "no" is a real gap


# ------------------------------------------------------------------ API
class FakeAI:
    class llm:
        class cost:
            usd = 0.0

            @staticmethod
            def summary():
                return "free"

    billing, provider, writing_model = "platform", "claude", "test"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setattr(api, "make_ai", lambda ctx: FakeAI())
    monkeypatch.setattr(db, "record_usage", lambda *a, **k: None)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "Asha Rao", "email": "req@x.com", "password": "password123"}).status_code == 200
    assert c.put("/api/resume", json={"text": RESUME}).status_code == 200
    return c


def uid() -> int:
    return db.user_by_email(db.connect(), "req@x.com")["id"]


def new_job(company: str = "Acme") -> int:
    return db.insert_job(db.connect(), uid(), Job("t", company, "Frontend Developer", company, "Pune",
                                                  f"https://x/{company}", JD), [])


def test_check_answer_and_reuse_across_jobs(client, monkeypatch):
    calls = []

    def fake_extract(llm, model, cfg, resume, r):
        calls.append(1)
        return requirements.clean(ai_output(), resume, r)

    monkeypatch.setattr(requirements, "extract", fake_extract)
    conn = db.connect()
    coins.ensure_signup(conn, uid())
    j = new_job()
    assert client.get(f"/api/jobs/{j}/requirements").json() == {"ready": False}

    r = client.post(f"/api/jobs/{j}/requirements").json()
    assert r["ready"] and r["cached"] is False and len(calls) == 1
    react = next(x for x in r["requirements"] if x["text"] == "React")
    assert react["state"] == "ask"

    again = client.post(f"/api/jobs/{j}/requirements").json()  # same JD + resume: free, no AI
    assert again["cached"] is True and len(calls) == 1

    a = client.post(f"/api/jobs/{j}/requirements/answers", json={"answers": [
        {"id": react["id"], "has": True, "source": "work", "place": "Pixel Co", "level": "regular", "detail": "Admin dashboard"},
        {"id": next(x["id"] for x in r["requirements"] if x["text"] == "Go"), "has": False, "detail": "ignored"},
    ]}).json()
    by = {x["text"]: x for x in a["requirements"]}
    assert by["React"]["state"] == "confirmed" and by["Go"]["state"] == "no"
    assert a["match"]["now"] > r["match"]["now"]

    bank = client.get("/api/skill-bank").json()["items"]
    assert {b["label"] for b in bank} == {"React", "Go"}
    assert next(b for b in bank if b["label"] == "Go")["detail"] == ""   # a "no" keeps no details

    # another job asking for React: already answered
    j2 = new_job("Beta")
    r2 = client.post(f"/api/jobs/{j2}/requirements").json()
    assert next(x for x in r2["requirements"] if x["text"] == "React")["state"] == "confirmed"

    # change the answer from the skill bank page, then delete it
    client.put("/api/skill-bank", json={"label": "reactjs", "has": False})
    r3 = client.get(f"/api/jobs/{j2}/requirements").json()
    assert next(x for x in r3["requirements"] if x["text"] == "React")["state"] == "no"
    go_id = next(b["id"] for b in client.get("/api/skill-bank").json()["items"] if b["label"] == "Go")
    assert client.delete(f"/api/skill-bank/{go_id}").status_code == 200
    assert client.delete(f"/api/skill-bank/{go_id}").status_code == 404


def test_failed_ai_refunds_and_short_description(client, monkeypatch):
    def boom(*a, **k):
        raise ValueError("bad json")

    monkeypatch.setattr(requirements, "extract", boom)
    conn = db.connect()
    coins.ensure_signup(conn, uid())
    before = coins.balance(conn, uid())
    j = new_job()
    assert client.post(f"/api/jobs/{j}/requirements").status_code == 502
    assert coins.balance(conn, uid()) == before

    short = db.insert_job(conn, uid(), Job("t", "s", "Dev", "S", "Pune", "https://x/s", "React dev"), [])
    assert client.post(f"/api/jobs/{short}/requirements").status_code == 400


def test_confirmations_from_bank():
    doc = requirements.clean(ai_output(), RESUME, row())
    bank = [
        {"skill_key": requirements.skill_key("React"), "has": 1, "source": "work", "place": "Pixel Co",
         "level": "regular", "detail": "Admin dashboard"},
        {"skill_key": requirements.skill_key("TypeScript"), "has": 1, "source": "project", "place": "Portfolio",
         "level": "basic", "detail": ""},
        {"skill_key": requirements.skill_key("Go"), "has": 0, "source": "", "place": "", "level": "", "detail": ""},
        {"skill_key": requirements.req_keys({"kind": "duty", "text": "Own frontend performance"})[0], "has": 1,
         "source": "work", "place": "Pixel Co", "level": "", "detail": "Cut load time to 1.6s"},
    ]
    c = requirements.confirmations_from_bank(doc, bank)
    by = {x["skill"]: x for x in c["confirmed_skills"]}
    assert by["React"]["placement"] == "experience" and by["React"]["target"] == "Pixel Co"
    assert "Admin dashboard" in by["React"]["context"]
    assert by["TypeScript"]["placement"] == "skills_only"           # "used a little" stays in Skills
    assert "Go" not in by
    assert c["experience_notes"][0]["label"] == "Own frontend performance"
    assert requirements.confirmations_from_bank(doc, []) is None
    assert requirements.confirmations_from_bank(None, bank) is None
