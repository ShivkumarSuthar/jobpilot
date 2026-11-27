"""Interview-prep prompts: built from the job + resume, no AI call."""
from agent import db
from agent.sources import Job
from tests.test_api import client, signup  # noqa: F401  (fixture)


def test_interview_prompts(client):  # noqa: F811
    a = signup(client, "a@x.com")
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    job_id = db.insert_job(conn, uid, Job("greenhouse", "stripe-1", "Backend Engineer", "stripe", "Remote", "https://j",
                                          "We need Kafka and PostgreSQL experience."), [])
    r = a.get(f"/api/jobs/{job_id}/interview-prompts").json()
    assert r["has_resume"] is False and r["prep"] is None and r["mock"] is None
    assert "Stripe" in r["experiences"] and "Do not guess" in r["experiences"]
    assert "my_resume" not in r["experiences"]  # the web-search prompt never carries the resume

    db.update_settings(conn, uid, resume_text="Asha Sharma. 4 years Python, payments APIs.")
    r = a.get(f"/api/jobs/{job_id}/interview-prompts?round=technical&questions=50").json()
    for k in ("prep", "mock"):
        assert "Kafka and PostgreSQL" in r[k] and "4 years Python" in r[k]
    assert "15 questions in total" in r["mock"] and "technical round" in r["mock"]
    assert "Never invent" in r["prep"]
    assert a.get(f"/api/jobs/{job_id}/interview-prompts?round=bad").status_code == 422
    b_status = a.get("/api/jobs/9999/interview-prompts").status_code
    assert b_status == 404
