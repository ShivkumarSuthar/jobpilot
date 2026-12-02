"""Interview-prep prompts: built from the job + resume, no AI call."""
from agent import db, platform_settings
from agent.sources import Job
from tests.test_api import client, signup  # noqa: F401  (fixture)


def test_interview_prompts(client):  # noqa: F811
    a = signup(client, "a@x.com")
    conn = db.connect()
    uid = db.user_by_email(conn, "a@x.com")["id"]
    job_id = db.insert_job(conn, uid, Job("greenhouse", "stripe-1", "Backend Engineer", "stripe", "Remote", "https://j",
                                          "We need Kafka and PostgreSQL experience."), [])
    assert a.get(f"/api/jobs/{job_id}/interview-prompts").status_code == 403
    assert a.post(f"/api/jobs/{job_id}/interview-prep").status_code == 403
    assert a.post(f"/api/jobs/{job_id}/mock-interview", json={"round": "technical", "total_questions": 3, "action": "start"}).status_code == 403

    platform_settings.save_settings(conn, {"interview_prep_enabled": True})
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


def test_in_app_interview_prep_and_mock(client, monkeypatch):  # noqa: F811
    from agent import api
    from agent.llm import CostTracker
    from agent.providers import AI

    class FakeLLM:
        def __init__(self):
            self.cost = CostTracker()

        def ask(self, **kwargs):
            user = kwargs.get("user", "")
            if "Ask Question 1" in user:
                return {
                    "has_feedback": False,
                    "score": 0,
                    "good": "",
                    "missing": "",
                    "better_answer": "",
                    "next_question": "Walk me through a payments API you built in Python.",
                    "finished": False,
                    "overall_score": 0,
                    "summary": "",
                    "strengths": [],
                    "improvements": [],
                    "practice_plan": "",
                }
            if "final question" in user.lower() or "ended the mock interview" in user.lower():
                return {
                    "has_feedback": True,
                    "score": 8,
                    "good": "Clear structure and real numbers.",
                    "missing": "Mention idempotency keys.",
                    "better_answer": "Built Python payments APIs with idempotency keys.",
                    "next_question": "",
                    "finished": True,
                    "overall_score": 8,
                    "summary": "Solid backend fundamentals.",
                    "strengths": ["Python APIs", "Clear examples"],
                    "improvements": ["Kafka partitioning"],
                    "practice_plan": "Review Kafka consumer groups.",
                }
            return {
                "questions": [
                    {
                        "category": "technical",
                        "question": "How does Kafka guarantee ordering?",
                        "why_likely": "Job mentions Kafka.",
                        "what_they_test": "Messaging basics.",
                        "star_outline": "Explain partition keys.",
                    }
                ],
                "weak_spots": [{"topic": "Kafka", "honest_angle": "New to Kafka", "study_plan": "Learn partitions"}],
                "questions_to_ask": ["How is the payments team structured?"],
                "research_checklist": ["Read Stripe engineering blog"],
            }

    monkeypatch.setattr(api, "make_ai", lambda ctx: AI(FakeLLM(), "claude", "m", "m", "own"))
    a = signup(client, "coach@x.com")
    conn = db.connect()
    platform_settings.save_settings(conn, {"interview_prep_enabled": True})
    uid = db.user_by_email(conn, "coach@x.com")["id"]
    db.update_settings(conn, uid, resume_text="Asha Sharma. 4 years Python, payments APIs.")
    from agent import coins
    coins.grant(conn, uid, 500, "admin")  # interview practice costs coins
    job_id = db.insert_job(conn, uid, Job("greenhouse", "stripe-2", "Backend Engineer", "stripe", "Remote", "https://j",
                                          "We need Kafka and PostgreSQL experience."), [])

    r1 = a.post(f"/api/jobs/{job_id}/interview-prep")
    assert r1.status_code == 200
    assert r1.json()["prep"]["questions"][0]["category"] == "technical"
    saved_job = a.get(f"/api/jobs/{job_id}").json()
    assert saved_job["has_interview_prep"] is True
    assert saved_job["interview_prep"]["questions"][0]["category"] == "technical"

    r2 = a.post(f"/api/jobs/{job_id}/mock-interview", json={"round": "technical", "total_questions": 3, "action": "start"})
    assert r2.status_code == 200
    assert r2.json()["next_question"].startswith("Walk me through")
    sid = r2.json()["session_id"]

    r3 = a.post(f"/api/jobs/{job_id}/mock-interview", json={
        "round": "technical",
        "total_questions": 3,
        "history": [{"question": "Q1", "answer": "Built REST APIs"}],
        "action": "finish",
        "session_id": sid,
    })
    assert r3.status_code == 200
    assert r3.json()["finished"] is True
    assert r3.json()["final_report"]["overall_score"] == 8
    persisted = a.get(f"/api/jobs/{job_id}").json()
    assert len(persisted["mock_history"]) == 1
    assert persisted["mock_history"][0]["final_report"]["overall_score"] == 8
