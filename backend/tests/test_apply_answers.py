"""Phase 2 of filling application forms: saved answers (memory), AI-written answers (coins per answer), the cover
letter, and the counts recorded per application (agent/apply.py, agent/routes_apply.py)."""
import base64
import io

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from agent import api, apply, coins, db, routes_apply, security
from agent.sources import Job

RESUME = "Asha Rao\nasha@example.com | +91 98765 43210\nSUMMARY\nReact developer, 4 years.\nEXPERIENCE\n- Built dashboards\n"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "Asha Rao", "email": "k@x.com", "password": "password123"}).status_code == 200
    assert c.put("/api/resume", json={"text": RESUME}).status_code == 200
    return c


def uid() -> int:
    return db.user_by_email(db.connect(), "k@x.com")["id"]


def new_job(company: str = "Acme Corp", cover: str | None = None) -> int:
    conn = db.connect()
    job_id = db.insert_job(conn, uid(), Job("t", company, "Frontend Engineer", company, "Pune", f"https://x/{company}", "react"), [])
    if cover:
        db.save_job_doc(conn, uid(), job_id, "cover_letter", cover)
    return job_id


def set_coins(n: int) -> None:
    conn = db.connect()
    coins.ensure_signup(conn, uid())  # welcome coins given (once), then used up
    conn.execute("UPDATE coin_lots SET remaining = 0 WHERE user_id = ?", (uid(),))
    conn.commit()
    if n:
        coins.grant(conn, uid(), n, "admin")


# ------------------------------------------------------------------ saved answers
def test_remember_then_match_next_time(client):
    a = new_job("Acme Corp")
    r = client.post(f"/api/jobs/{a}/apply/remember", json={"items": [
        {"question": "Are you open to night shifts? *", "answer": "Yes", "kind": "radio"},
        {"question": "How did you hear about this job?", "answer": "LinkedIn", "kind": "text"},
        {"question": "Why do you want to join Acme Corp?", "answer": "Acme Corp builds payments, which I love.", "kind": "textarea"},
        {"question": "What is your gender?", "answer": "Male", "kind": "select"},           # sensitive: never kept
        {"question": "Aadhaar number", "answer": "1234 5678 9012", "kind": "text"},          # identifier: never kept
        {"question": "Backup contact", "answer": "+91 99999 88888", "kind": "text"},         # phone: never kept
    ]}).json()
    assert r == {"saved": 3, "remember_answers": True}

    b = new_job("Globex")
    qs = [
        {"ref": "q1", "question": "Are you open to night shifts?", "kind": "radio", "options": ["Yes", "No"]},
        {"ref": "q2", "question": "How did you hear about this job", "kind": "text"},
        {"ref": "q3", "question": "Why do you want to join Acme Corp?", "kind": "textarea"},  # Acme's answer: not for Globex
        {"ref": "q4", "question": "What is your gender?", "kind": "select", "options": ["Male", "Female"]},
    ]
    got = {x["ref"]: x["answer"] for x in client.post(f"/api/jobs/{b}/apply/match", json={"questions": qs}).json()["answers"]}
    assert got == {"q1": "Yes", "q2": "LinkedIn"}
    # Same company: its own answer comes back.
    got = {x["ref"]: x["answer"] for x in client.post(f"/api/jobs/{a}/apply/match", json={"questions": qs}).json()["answers"]}
    assert got["q3"].startswith("Acme Corp builds")


def test_choice_answer_must_be_an_option(client):
    j = new_job()
    client.post(f"/api/jobs/{j}/apply/remember", json={"items": [{"question": "Preferred work mode", "answer": "Hybrid", "kind": "select"}]})
    qs = [{"ref": "a", "question": "Preferred work mode", "kind": "select", "options": ["Remote", "Office"]}]
    assert client.post(f"/api/jobs/{j}/apply/match", json={"questions": qs}).json()["answers"] == []


def test_remember_off_saves_nothing(client):
    j = new_job()
    assert client.put("/api/apply/remember", json={"on": False}).json() == {"remember_answers": False}
    r = client.post(f"/api/jobs/{j}/apply/remember", json={"items": [{"question": "Are you open to travel?", "answer": "Yes"}]}).json()
    assert r == {"saved": 0, "remember_answers": False}
    assert client.get("/api/apply/profile").json()["saved"] is False  # the switch alone isn't a saved profile


def test_answers_can_be_edited_and_deleted(client):
    j = new_job()
    client.post(f"/api/jobs/{j}/apply/remember", json={"items": [
        {"question": "Are you open to travel?", "answer": "Yes"}, {"question": "Preferred shift", "answer": "Day"}]})
    rows = client.get("/api/apply/answers").json()["answers"]
    assert len(rows) == 2
    first = rows[0]["id"]
    assert client.patch(f"/api/apply/answers/{first}", json={"answer": "No"}).status_code == 200
    assert {r["answer"] for r in client.get("/api/apply/answers").json()["answers"]} >= {"No"}
    assert client.delete(f"/api/apply/answers/{first}").status_code == 200
    assert client.delete("/api/apply/answers").json() == {"deleted": 1}
    assert client.get("/api/apply/answers").json()["answers"] == []


# ------------------------------------------------------------------ AI answers
class FakeAI:
    class llm:
        class cost:
            usd = 0.0

            @staticmethod
            def summary():
                return "free"

    billing, provider, writing_model = "platform", "claude", "test"


def test_ai_answers_charge_only_what_was_written(client, monkeypatch):
    j = new_job()
    set_coins(10)
    sent = {}

    def fake(llm, model, cfg, resume, row, details, questions):
        sent["questions"] = questions
        return {"a": "I build payment dashboards in React.", "b": ""}  # b needs a fact the AI doesn't have

    monkeypatch.setattr(routes_apply, "make_ai", lambda ctx: FakeAI())
    monkeypatch.setattr(routes_apply, "write_form_answers", fake)
    monkeypatch.setattr(db, "record_usage", lambda *a, **k: None)
    r = client.post(f"/api/jobs/{j}/apply/ai-answers", json={"questions": [
        {"ref": "a", "question": "Tell us about a project you are proud of", "kind": "textarea"},
        {"ref": "b", "question": "When can you join?", "kind": "text"},
        {"ref": "c", "question": "What is your date of birth?", "kind": "text"},      # personal: never sent
        {"ref": "d", "question": "Do you have a visa?", "kind": "radio", "options": ["Yes", "No"]},  # choice: never sent
    ]})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["answers"] == [{"ref": "a", "answer": "I build payment dashboards in React."}] and d["left_to_you"] == ["b"]
    assert [q["ref"] for q in sent["questions"]] == ["a", "b"]
    assert d["coins"] == 1 and coins.balance(db.connect(), uid()) == 9


def test_ai_answers_need_coins_first(client, monkeypatch):
    j = new_job()
    set_coins(1)
    monkeypatch.setattr(routes_apply, "make_ai", lambda ctx: pytest.fail("AI must not run without coins"))
    r = client.post(f"/api/jobs/{j}/apply/ai-answers", json={"questions": [
        {"ref": "a", "question": "Why this role?", "kind": "textarea"}, {"ref": "b", "question": "Your biggest win?", "kind": "textarea"}]})
    assert r.status_code == 402 and "x2" in r.json()["detail"]


def test_only_personal_questions_are_refused(client):
    j = new_job()
    r = client.post(f"/api/jobs/{j}/apply/ai-answers", json={"questions": [{"ref": "a", "question": "Your caste category", "kind": "text"}]})
    assert r.status_code == 400


def test_coins_spend_units():
    conn = db.connect()
    with pytest.raises(ValueError):
        coins.spend(conn, 1, "form_answer", units=0)


# ------------------------------------------------------------------ cover letter + counts
def test_fill_with_cover_letter(client):
    j = new_job(cover="Dear Hiring Manager,\n\nI'd love to build Acme's dashboards.\n\nSincerely,\nAsha")
    client.put("/api/apply/profile", json={"first_name": "Asha", "last_name": "Rao", "email": "k@x.com"})
    r = client.post(f"/api/jobs/{j}/apply/fill", json={"resume": "master", "cover_letter": True}).json()
    letter = r["cover_letter"]
    assert letter["file_name"] == "Asha_Rao_Cover_Letter_Acme_Corp.pdf"
    text = PdfReader(io.BytesIO(base64.b64decode(letter["pdf_base64"]))).pages[0].extract_text()
    assert "Acme's dashboards" in text and "Asha Rao" in text
    f = client.get(f"/api/jobs/{j}/applications/{r['application_id']}/cover-letter")
    assert f.status_code == 200 and f.headers["content-type"] == "application/pdf"
    assert client.get(f"/api/jobs/{j}/applications").json()[0]["has_cover_letter"] is True


def test_cover_letter_asked_but_missing(client):
    j = new_job()
    assert client.post(f"/api/jobs/{j}/apply/fill", json={"resume": "master", "cover_letter": True}).status_code == 400


def test_counts_only_go_up_across_steps(client):
    j = new_job()
    app_id = client.post(f"/api/jobs/{j}/apply/fill", json={"resume": "master"}).json()["application_id"]
    url = f"/api/jobs/{j}/applications/{app_id}/filled"
    client.post(url, json={"fields": 6, "resume_attached": True, "from_memory": 2, "by_ai": 1})
    client.post(url, json={"fields": 3, "resume_attached": False})  # a later step reports less
    row = client.get(f"/api/jobs/{j}/applications").json()[0]
    assert (row["fields_filled"], row["resume_attached"], row["from_memory"], row["by_ai"]) == (6, True, 2, 1)


def test_old_database_gets_new_columns(old_database):
    old_database("""
        CREATE TABLE applications (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, job_id INTEGER NOT NULL,
            resume_kind TEXT NOT NULL, resume_json TEXT NOT NULL, file_name TEXT NOT NULL, page_url TEXT, site TEXT,
            fields_filled INTEGER NOT NULL DEFAULT 0, resume_attached INTEGER NOT NULL DEFAULT 0,
            filled_at TEXT NOT NULL, submitted_at TEXT);
        CREATE TABLE apply_profiles (user_id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL);
    """)
    conn = db.connect()
    cols = db.columns(conn, "applications")
    assert {"cover_letter", "cover_letter_attached", "from_memory", "by_ai"} <= cols
    assert "remember_answers" in db.columns(conn, "apply_profiles")


def test_work_permission_answers_stay_with_their_place(client):
    """"Authorized to work in the country of this job?" answered for a job in Germany must not fill the US one."""
    here = "Are you legally authorized to work in the country where this job is located?"
    india, usa = "Are you authorized to work in India?", "Are you authorized to work in the US?"
    n = client.post(f"/api/jobs/{new_job('Acme Corp')}/apply/remember", json={"items": [
        {"question": here, "answer": "Yes", "kind": "radio"},
        {"question": "Will you now or in the future require visa sponsorship?", "answer": "No", "kind": "radio"},
        {"question": india, "answer": "Yes", "kind": "radio"}]}).json()["saved"]
    assert n == 1
    conn = db.connect()  # one saved before this rule
    conn.execute("INSERT INTO saved_answers (user_id, question, question_key, answer, kind, created_at, updated_at) VALUES (?, ?, ?, 'Yes', 'radio', '', '')",
                 (uid(), here, apply.question_key(here)))
    conn.commit()
    qs = [{"ref": r, "question": q, "kind": "radio", "options": ["Yes", "No"]} for r, q in (("here", here), ("india", india), ("usa", usa))]
    got = client.post(f"/api/jobs/{new_job('Globex')}/apply/match", json={"questions": qs}).json()["answers"]
    assert [x["ref"] for x in got] == ["india"]


def test_fixed_pay_and_relevant_experience():
    p = apply.clean({"current_ctc_lpa": 12, "current_fixed_lpa": 10, "experience_years": 4.5, "relevant_experience_years": 3})
    assert (p["current_fixed_lpa"], p["relevant_experience_years"]) == (10, 3)
    with pytest.raises(apply.ApplyError, match="can't be more"):
        apply.clean({"current_ctc_lpa": 12, "current_fixed_lpa": 15})


def test_question_matching_rules():
    k = apply.question_key
    assert k("Are you open to Night Shifts? *") == k("are you open to night shifts (required)")
    assert apply.similar(k("How did you hear about us?"), k("How did you hear about this job?")) < apply.MATCH_AT
    assert apply.similar(k("Total years of React experience"), k("Total years of React experience?")) == 1.0
    # a reworded question still matches; another subject never does
    assert apply.similar(k("Notice period"), k("Kindly mention your notice period")) >= apply.MATCH_AT
    assert apply.similar(k("Years of React experience"), k("Years of React Native experience")) < apply.MATCH_AT
    assert apply.similar(k("Are you open to night shifts?"), k("Are you open to travel?")) < apply.MATCH_AT
    # "Job category" is an ordinary question; the caste category stays personal
    assert not apply.SENSITIVE.search("Job category") and apply.SENSITIVE.search("Category (SC/ST/OBC)")
