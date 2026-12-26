"""Opening jobs, getting them ready step by step, what it costs, and the proof of what was sent."""
import json
import threading

import pytest
from agent import apply, coins, db, versions
from agent.sources import Job
from agent.apply_ready import items, store

SETUP = {"roles": [{"name": "React Developer"}, {"name": "MERN Stack Developer"}], "cities": ["Pune"], "years": 3,
         "skills": [{"skill": "React", "level": "strong"}, {"skill": "TypeScript", "level": "strong"}, {"skill": "Next.js", "level": "strong"},
                    {"skill": "Redux", "level": "strong"}, {"skill": "Node.js", "level": "weak"}]}
TEXT = "Requirements: React, TypeScript and Next.js with Redux. You will build our booking screens with a small team in Pune. " * 2


def job(n=1, **more):
    return {"title": "React Developer", "company": f"Acme{n} Labs", "location": "Pune", "url": f"https://www.linkedin.com/jobs/view/40000000{n:02d}/?trk=x",
            "description": TEXT, "posted": "2 days ago", **more}


@pytest.fixture()
def me(login, conn):
    c = login()
    c.put("/api/ar/setup", json=SETUP)
    coins.ensure_signup(conn, c.uid)
    c.sid = c.post("/api/ar/sessions", json={"max_sparks": 60}).json()["session"]["id"]
    return c


def opened(c, n=1, **more):
    return c.post("/api/ar/items", json=job(n, **more)).json()["item"]


def working(c, n=1, **more):
    r = c.post(f"/api/ar/items/{opened(c, n, **more)['id']}/work", json={"description": TEXT})
    assert r.status_code == 200, r.text
    return r.json()["item"]


def do(conn, c, it):
    """What the current app does for one step: take the sparks, save the result."""
    got = c.post(f"/api/ar/items/{it['id']}/claim")
    assert got.status_code == 200, got.text
    got = got.json()
    kind = "resume_update" if got["from_job_id"] else got["step"]
    coins.spend(conn, c.uid, kind, job_id=got["job_id"])
    if got["step"] == "score":
        conn.execute("UPDATE jobs SET score = 80 WHERE id = ?", (got["job_id"],))
        conn.commit()
    else:
        db.save_job_doc(conn, c.uid, got["job_id"], {"resume": "tailored_resume"}.get(got["step"], got["step"]),
                        {"name": "Asha"} if got["step"] == "resume" else "Dear team")
        if got["from_job_id"]:
            db.save_job_doc(conn, c.uid, got["job_id"], "tailor_audit", {"reused_from": got["from_job_id"]})
    c.post(f"/api/ar/items/{it['id']}/release", json={})
    return got


# ------------------------------------------------------------------ opening
def test_opening_keeps_a_small_row_and_no_job_text(me, conn):
    it = opened(me)
    assert it["state"] == "open" and it["group"] == "ready" and it["role"] == "React Developer"
    assert it["left"] == ["score", "resume", "cover_letter"] and it["price"] == 6
    assert conn.execute("SELECT COUNT(*) FROM jobs").fetchone()[0] == 0
    row = conn.execute("SELECT * FROM ar_items").fetchone()
    assert not any("booking screens" in str(v) for v in row)


def test_same_job_from_another_site_is_one_item(me):
    a = opened(me)
    b = opened(me, url="https://acme1.com/careers/react", company="Acme1 Labs Pvt Ltd")
    assert a["id"] == b["id"]


def test_fake_and_already_applied_jobs_are_refused(me, conn):
    bad = me.post("/api/ar/items", json=job(2, description=TEXT + " Pay a registration fee of Rs 2000 to confirm your seat.")).json()
    assert bad["item"] is None and bad["removed"]["kind"] == "scam"
    jid = db.insert_job(conn, me.uid, Job("manual", "z", "React Developer", "Acme3 Labs", "Pune", "https://x.com/3", TEXT), [])
    db.set_status(conn, me.uid, jid, "applied")
    assert me.post("/api/ar/items", json=job(3)).json()["removed"]["kind"] == "applied"


def test_big_gap_is_prepared_only_after_a_yes(me):
    it = opened(me, 4, title="Node.js Developer", description="Requirements: Node.js, MongoDB, Express. " * 5)
    assert it["group"] == "gap"
    r = me.post(f"/api/ar/items/{it['id']}/work", json={"description": TEXT})
    assert r.status_code == 409 and r.headers["X-Ar-Code"] == "gap"
    assert me.post(f"/api/ar/items/{it['id']}/work", json={"description": TEXT, "ok_gap": True}).status_code == 200


# ------------------------------------------------------------------ preparing
def test_job_row_is_the_current_apps_own_and_not_offered_to_others(me, conn):
    it = working(me)
    row = db.get(conn, me.uid, it["job_id"])
    assert row["status"] == "shortlisted" and row["url"].startswith("https://www.linkedin.com") and len(row["posted"]) == 10
    tables = [t for (t,) in conn.execute("SELECT table_name FROM information_schema.columns WHERE column_name = 'job_key' AND table_name <> 'jobs' AND table_schema = 'public'").fetchall()]
    assert "curated_jobs" in tables or "job_pool" in tables
    for t in tables:
        assert conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] == 0, t


def test_job_already_in_the_list_is_used_not_copied(me, conn):
    jid = db.insert_job(conn, me.uid, Job("manual", "q", "React Developer", "Acme1 Labs", "Pune", "https://in.linkedin.com/jobs/view/react-at-acme-4000000001", TEXT), [])
    assert working(me)["job_id"] == jid


def test_unreadable_job_isnt_prepared(me):
    r = me.post(f"/api/ar/items/{opened(me)['id']}/work", json={"description": "React"})
    assert r.status_code == 409 and r.headers["X-Ar-Code"] == "text"


def test_steps_in_order_then_ready_and_paid_once(me, conn):
    before = coins.balance(conn, me.uid)
    it = working(me)
    assert [do(conn, me, it)["step"] for _ in range(3)] == ["score", "resume", "cover_letter"]
    q = me.get("/api/ar/queue").json()
    assert q["items"][0]["state"] == "ready" and q["spent"] == {"prep": 6, "all": 6}
    assert coins.balance(conn, me.uid) == before - 6
    assert me.post(f"/api/ar/items/{it['id']}/claim").headers["X-Ar-Code"] == "nothing"


def test_closing_in_the_middle_neither_loses_nor_repeats_work(me, conn):
    it = working(me)
    do(conn, me, it)
    me.post(f"/api/ar/items/{it['id']}/claim")  # the resume is being written, and the browser closes
    assert me.get(f"/api/ar/items/{it['id']}").json()["item"]["state"] == "preparing"
    assert me.post(f"/api/ar/items/{it['id']}/claim").headers["X-Ar-Code"] == "busy"
    db.save_job_doc(conn, me.uid, it["job_id"], "tailored_resume", {"name": "Asha"})  # the server finished it anyway
    assert me.post(f"/api/ar/items/{it['id']}/claim").json()["step"] == "cover_letter"


def test_a_step_nobody_finished_can_be_tried_again_later(me, conn):
    it = working(me)
    me.post(f"/api/ar/items/{it['id']}/claim")
    conn.execute("UPDATE ar_items SET busy_until = '2020-01-01T00:00:00'")
    conn.commit()
    assert me.post(f"/api/ar/items/{it['id']}/claim").json()["step"] == "score"


def test_two_windows_get_one_step(me, conn):
    a, b = working(me, 1), working(me, 2)
    got = []
    ts = [threading.Thread(target=lambda i=i: got.append(me.post(f"/api/ar/items/{i}/claim").status_code)) for i in (a["id"], b["id"], a["id"], b["id"])]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sorted(got) == [200, 409, 409, 409]


def test_failed_step_costs_nothing_and_shows_why(me, conn):
    before = coins.balance(conn, me.uid)
    it = working(me)
    got = me.post(f"/api/ar/items/{it['id']}/claim").json()
    coins.refund(conn, coins.spend(conn, me.uid, "score", job_id=got["job_id"]))  # what the current app does when the AI fails
    r = me.post(f"/api/ar/items/{it['id']}/release", json={"error": "The AI didn't answer."}).json()["item"]
    assert r["state"] == "failed" and r["error"] == "The AI didn't answer."
    assert coins.balance(conn, me.uid) == before and me.get("/api/ar/queue").json()["spent"]["all"] == 0
    assert me.patch(f"/api/ar/items/{it['id']}", json={"auto": True}).json()["item"]["state"] == "waiting"


def test_similar_job_adapts_the_first_resume_for_less(me, conn):
    a = working(me, 1)
    for _ in range(3):
        do(conn, me, a)
    b = opened(me, 2)
    b = me.post(f"/api/ar/items/{b['id']}/work", json={"description": TEXT}).json()["item"]
    assert b["reuses_resume"] and b["price"] == 1 + 1 + 2
    do(conn, me, b)
    assert do(conn, me, b)["from_job_id"] == a["job_id"]
    c = working(me, 3)  # from the first one again, not from the copy
    do(conn, me, c)
    assert do(conn, me, c)["from_job_id"] == a["job_id"]
    assert versions.similar(conn, me.uid, db.get(conn, me.uid, c["job_id"]))


def test_limit_stops_new_jobs_but_finishes_started_ones(me, conn):
    me.patch(f"/api/ar/sessions/{me.sid}", json={"max_sparks": 7})
    a, b = working(me, 1), working(me, 2)
    do(conn, me, a)
    [do(conn, me, a) for _ in range(2)]
    r = me.post(f"/api/ar/items/{b['id']}/claim")
    assert r.status_code == 409 and r.headers["X-Ar-Code"] == "limit"
    me.patch(f"/api/ar/sessions/{me.sid}", json={"max_sparks": 20})
    assert me.post(f"/api/ar/items/{b['id']}/claim").status_code == 200


def test_paused_session_prepares_nothing(me):
    it = working(me)
    me.patch(f"/api/ar/sessions/{me.sid}", json={"status": "paused"})
    assert me.post(f"/api/ar/items/{it['id']}/claim").headers["X-Ar-Code"] == "paused"


def test_no_cover_letter_when_not_wanted(me, conn):
    me.put("/api/ar/setup", json={**SETUP, "cover_letter": False})
    it = working(me)
    assert it["left"] == ["score", "resume"] and it["price"] == 4


# ------------------------------------------------------------------ proof
def send_form(conn, c, it):
    app_id = apply.record(conn, c.uid, it["job_id"], "tailored", {"name": "Asha"}, "Asha_Acme.pdf", "https://acme.com/apply")
    apply.set_submitted(conn, c.uid, app_id, True)
    db.set_status(conn, c.uid, it["job_id"], "applied")
    return app_id


def test_proof_keeps_answers_with_their_source_but_never_personal_ones(me, conn):
    it = working(me)
    body = {"answers": [{"question": "Notice period", "answer": "30 days", "source": "saved"}, {"question": "Gender", "answer": "Female", "source": "you"},
                        {"question": "PAN card", "answer": "ABCDE1234F", "source": "you"}, {"question": "Your id", "answer": "1234 5678 9012", "source": "you"}],
            "confirmed_by": "page", "page_url": "https://acme.com/done?token=secret"}
    assert me.put(f"/api/ar/items/{it['id']}/proof", json=body).status_code == 409  # not applied yet
    app_id = send_form(conn, me, it)
    r = me.put(f"/api/ar/items/{it['id']}/proof", json={**body, "application_id": app_id}).json()["item"]
    assert r["state"] == "applied" and r["proof"]["resume"] == "Asha_Acme.pdf"
    assert r["proof"]["answers"] == [{"question": "Notice period", "answer": "30 days", "source": "saved"}]
    assert r["proof"]["page_url"] == "https://acme.com/done"
    assert me.post("/api/ar/items", json=job(1)).json()["item"]["state"] == "applied"  # opened again: shown as applied


def test_proof_cant_name_another_jobs_form(me, conn):
    a, b = working(me, 1), working(me, 2)
    app_a = send_form(conn, me, a)
    send_form(conn, me, b)
    assert me.put(f"/api/ar/items/{b['id']}/proof", json={"application_id": app_a, "confirmed_by": "user"}).status_code == 409


# ------------------------------------------------------------------ others
def test_another_user_cant_touch_my_jobs(me, login):
    it = working(me)
    b = login("ravi@x.com")
    b.put("/api/ar/setup", json=SETUP)
    base = f"/api/ar/items/{it['id']}"
    got = [b.get(base), b.post(f"{base}/work", json={}), b.patch(base, json={"status": "skipped"}), b.post(f"{base}/claim"), b.post(f"{base}/release", json={}),
           b.put(f"{base}/proof", json={"confirmed_by": "user"}), b.delete(f"{base}/proof"), b.get(f"{base}/company-page"), b.put(f"{base}/followup", json={"mode": "auto"})]
    assert [r.status_code for r in got] == [404] * len(got)
    assert b.get("/api/ar/queue").json()["items"] == []


def test_company_page_from_the_shared_pool(me, conn):
    it = opened(me)
    for key, src, company, title, url in [("a", "lever", "acme1-labs", "React Developer", "https://jobs.lever.co/acme1/1"),
                                          ("b", "adzuna", "Acme1 Labs", "React Developer", "https://adzuna.in/1"), ("c", "lever", "acme1-labs", "Designer", "https://jobs.lever.co/acme1/2")]:
        conn.execute("INSERT INTO job_pool (job_key, source, title, company, url, fetched_at) VALUES (?,?,?,?,?,'2026-12-25')", (key, src, title, company, url))
    conn.commit()
    assert me.get(f"/api/ar/items/{it['id']}/company-page").json()["url"] == "https://jobs.lever.co/acme1/1"
    assert me.get(f"/api/ar/items/{opened(me, 2)['id']}/company-page").json()["url"] is None
    conn.execute("DELETE FROM job_pool")
    conn.commit()


# ------------------------------------------------------------------ report
def test_report_says_whats_left_and_when_all_is_done(me, conn):
    left = me.get("/api/ar/report").json()["today"]["left"]
    assert left == ["React Developer: not looked at today", "MERN Stack Developer: not looked at today"]
    me.put("/api/ar/role-count", json={"role": "React Developer", "seen": 20, "good": 6, "waiting": 2})
    me.put("/api/ar/role-count", json={"role": "React Developer", "seen": 12, "good": 4, "waiting": 0})  # another page: counts never go down
    me.put("/api/ar/role-count", json={"role": "MERN Stack Developer", "seen": 9, "good": 1, "waiting": 0})
    it = working(me)
    t = me.get("/api/ar/report").json()["today"]
    assert t["roles"][0]["seen"] == 20 and t["roles"][0]["good"] == 6 and not t["done"]
    app_id = send_form(conn, me, it)
    me.put(f"/api/ar/items/{it['id']}/proof", json={"application_id": app_id, "confirmed_by": "page"})
    t = me.get("/api/ar/report").json()["today"]
    assert t["done"] and t["applied"] == 1 and t["roles"][0]["applied"] == 1 and t["jobs"][0]["proof"]["confirmed_by"] == "page"


def test_learning_counts_match_the_data_and_order_changes_only_on_yes(me, conn):
    def past(role, n, replies, weak=()):
        for i in range(n):
            jid = db.insert_job(conn, me.uid, Job("manual", f"{role}{i}", role, f"C{i}", "", f"https://e.com/{role}/{i}", "x"), [])
            db.set_status(conn, me.uid, jid, "applied")
            if i < replies:
                db.set_replied(conn, me.uid, jid, True)
            v = {k: [] for k in items.KEEP} | {"group": "ready", "weak": list(weak)}
            conn.execute("INSERT INTO ar_items (user_id, job_id, link, url, title, company, location, role, verdict, status, opened_at, applied_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                         (me.uid, jid, f"{role}{i}", "", role, "C", "", role, json.dumps(v), "applied", store._now(), store._now()))
        conn.commit()
    past("React Developer", 10, 1)
    past("MERN Stack Developer", 8, 4, weak=["Node.js"])
    r = me.get("/api/ar/report").json()["learned"]
    assert r["total"] == {"applied": 18, "replied": 5, "rate": 28}
    assert {x["name"]: x["rate"] for x in r["by_role"]} == {"React Developer": 10, "MERN Stack Developer": 50}
    assert r["gaps"] == [{"skill": "Node.js", "jobs": 8, "of": 18, "level": "weak"}]
    assert r["order"] == ["MERN Stack Developer", "React Developer"]
    assert [x["name"] for x in me.get("/api/ar/setup").json()["setup"]["roles"]][0] == "React Developer"
    assert [x["name"] for x in me.post("/api/ar/report/order").json()["setup"]["roles"]][0] == "MERN Stack Developer"
    assert me.get("/api/ar/report").json()["learned"]["order"] is None


def test_deleting_the_account_deletes_the_new_tables_too(me, conn):
    it = working(me)
    send_form(conn, me, it)
    me.put(f"/api/ar/items/{it['id']}/proof", json={"confirmed_by": "user"})
    me.put("/api/ar/role-count", json={"role": "React Developer", "seen": 1, "good": 1, "waiting": 0})
    db.delete_user(conn, me.uid)
    for t in ("ar_items", "ar_proofs", "ar_role_days", "ar_followups"):
        assert conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] == 0
