"""Portal profile audit (agent/profile_audit.py): honest score, resume-only suggestions, AI output checked."""
from fastapi.testclient import TestClient

from agent import db, profile_audit as pa, routes_profile, security, social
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


NURSE = """Staff Nurse, City Hospital, 2020 - 2025
- Cared for 12 ICU patients a shift
Skills: ICU care, Ventilator handling, IV cannulation, Patient documentation, Team player, English"""
NURSE_PARTS = {"skills": [{"group": "Skills", "items": ["ICU care", "Ventilator handling", "IV cannulation", "Patient documentation", "Team player", "English"]}]}


def nurse(**profile):
    c = cfg(**profile)
    c["search"]["keywords"], c["search"]["skills"] = ["Staff nurse"], []
    return pa.with_resume_skills(c, NURSE_PARTS)


def test_a_job_that_is_not_software_keeps_its_title_and_skills():
    role = lambda k: social._role({"search": {"keywords": [k]}}, "")  # noqa: E731
    assert [role(k) for k in ("Staff Nurse", "Accountant", "Sales executive", "Civil Engineer", "Python tutor")] == \
        ["Staff Nurse", "Accountant", "Sales executive", "Civil Engineer", "Python tutor"]
    assert [role(k) for k in ("React", "Frontend", "Python Django", "Full stack")] == \
        ["React developer", "Frontend developer", "Python Django developer", "Full stack developer"]
    good = pa.audit(None, nurse(experience_years=5), NURSE, {
        "portal": "naukri", "headline": "Staff Nurse | ICU care, Ventilator handling | 5 Yrs",
        "summary": "Staff nurse in a 40-bed ICU. " * 7, "skills": ["ICU care", "Ventilator handling", "IV cannulation", "Patient documentation"],
        "notice_period": "1 Month", "location": "Jaipur"})
    by = {c["id"]: c for c in good["checks"]}
    assert by["skills_match"]["ok"] and by["headline_skills"]["ok"] and good["score"] >= 85
    junk = pa.audit(None, nurse(), NURSE, {"portal": "linkedin", "headline": "", "summary": "I like computers very much. " * 14})
    assert next(c for c in junk["checks"] if c["id"] == "summary")["points"] <= 4


def test_plan_changes_only_what_is_wrong():
    p = pa.plan(None, nurse(experience_years=5), NURSE, {"portal": "linkedin", "headline": "Nurse at City Hospital", "summary": None, "skills": ["ICU Care"]}, 30)
    assert p["headline"] == {"text": "Staff Nurse | ICU care, Ventilator handling, IV cannulation | 5 years", "ok": False}
    assert p["about"]["ok"] is None and p["skills"]["add"] == ["Ventilator handling", "IV cannulation", "Patient documentation"]
    assert p["notice"]["text"] == "1 Month"
    ok = pa.plan(None, nurse(), NURSE, {"portal": "naukri", "headline": p["headline"]["text"], "summary": "Staff nurse in a 40-bed ICU. " * 11,
                                        "skills": p["skills"]["want"], "notice_period": "1 Month notice period"}, 30)
    assert ok["headline"]["ok"] and ok["about"]["ok"] and ok["skills"]["add"] == [] and ok["notice"]["ok"]
    def notice(said, days):
        return pa.plan(None, nurse(), NURSE, {"portal": "naukri", "notice_period": said}, days)["notice"]
    assert notice("More than 3 Months", 90) == {"text": "3 Months", "ok": False}
    assert notice("", "") == {"text": None, "ok": True}  # we don't know it: never made up


def test_plan_route_and_the_first_ai_text_is_free(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    from agent import api, coins
    from agent.llm import CostTracker
    from agent.providers import AI
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "Asha", "email": "p@x.com", "password": "password123"})
    conn = db.connect()
    uid = db.user_by_email(conn, "p@x.com")["id"]
    conn.execute("UPDATE user_settings SET resume_text = ? WHERE user_id = ?", (RESUME, uid))
    conn.commit()
    body = {"portal": "linkedin", "headline": "Engineer", "skills": ["React"]}
    r = c.post("/api/profile/plan", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["about"] == {"ok": None, "free": True} and "TypeScript" in r.json()["skills"]["add"]
    assert c.post("/api/profile/plan", json={**body, "portal": "foundit"}).status_code == 422

    class FakeLLM:
        cost = CostTracker()

        def ask(self, **kwargs):
            return {"headline": "React Developer", "summary": "I build React apps."}

    spent = []
    monkeypatch.setattr(routes_profile, "make_ai", lambda ctx: AI(FakeLLM(), "claude", "m", "m", "own"))
    monkeypatch.setattr(coins, "spend", lambda conn, uid, kind, **k: spent.append(kind))
    for _ in range(2):
        assert c.post("/api/profile/rewrite", json={"portal": "linkedin"}).status_code == 200
    assert spent == ["profile_rewrite"]
    assert c.post("/api/profile/plan", json=body).json()["about"]["free"] is False
