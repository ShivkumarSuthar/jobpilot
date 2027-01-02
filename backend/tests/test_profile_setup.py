"""The complete setup of the job sites (agent/profile_setup.py): what is right is left alone, what is missing comes with its words."""
import pytest
from fastapi.testclient import TestClient

from agent import db, profile_setup as ps


@pytest.fixture()
def client(tmp_path, monkeypatch):
    from agent import api

    c = TestClient(api.app)
    uid = c.post("/api/auth/signup", json={"name": "Aarav Sharma", "email": "a@example.com", "password": "password-123", "terms": True}).json()["id"]
    conn = db.connect()
    conn.execute("UPDATE users SET email_verified = 1 WHERE id = ?", (uid,))
    conn.commit()
    conn.close()
    return c

WORK = {"experience": [
    {"title": "Frontend Engineer", "company": "FinPay Labs Pvt. Ltd.", "location": "Jaipur", "start_year": 2023, "start_month": 1, "end_year": None, "end_month": None, "current": True,
     "description": "Built the merchant dashboard in React and TypeScript for 400 shops."},
    {"title": "Junior Developer", "company": "Webkul", "location": "", "start_year": 2021, "start_month": 6, "end_year": 2022, "end_month": 12, "current": False, "description": "Wrote 30 reusable components."}],
    "education": [{"school": "Mumbai University", "degree": "B.Sc. Information Technology", "level": "", "field": "", "start_year": None, "end_year": 2021}], "skills": ["React", "TypeScript"]}
PROFILE = {"city": "Bengaluru", "current_company": "", "expected_ctc_lpa": 12}
CFG = {"search": {"keywords": ["Frontend Engineer", "React Developer"], "locations": ["Jaipur", "Remote"], "remote_ok": False}}


def plan(**over):
    return {"headline": {"text": "Frontend Engineer | React", "ok": False}, "about": {"ok": False, "free": True},
            "skills": {"want": ["React", "TypeScript"], "add": ["TypeScript"]}, "notice": {"text": "1 Month", "ok": False}, **over}


def run(site="linkedin", seen=None, ans=None, **over):
    r = ps.parts(site, seen or {}, None if site == "indeed" else plan(**over), WORK, PROFILE, ans or {}, CFG)
    return {p["id"]: p for p in r["parts"]}, r


def test_open_to_work_is_never_offered_without_a_yes():
    for ans in ({}, {"open_to_work": "no"}):
        assert "liopen" not in run(ans=ans)[0]
        assert "nastatus" not in run("naukri", ans=ans)[0]
    p = run(ans={"open_to_work": "recruiters"})[0]["liopen"]
    who = next(f for f in p["fields"] if f["k"] == "who")
    assert (who["v"], who["must"], p["ok"]) == ("recruiters", True, False)
    assert run(ans={"open_to_work": "recruiters"}, seen={"open_to_work": "recruiters"})[0]["liopen"]["ok"]
    seen = run(ans={"open_to_work": "recruiters"}, seen={"open_to_work": "everyone"})[0]["liopen"]  # shown to everybody: put right
    assert (seen["ok"], seen["old"], seen["how"]) == (False, "Everyone", "edit")


def test_privacy_comes_before_any_change():
    assert list(run()[0])[0] == "libroadcast"
    assert list(run("naukri", ans={"hide_from": "yes"})[0])[:2] == ["nahide", "naresume"]
    assert list(run("indeed", ans={"indeed_visible": True})[0])[0] == "invisible"
    assert "nahide" not in run("naukri", ans={"hide_from": "left"})[0]


def test_a_job_that_is_there_is_never_added_again():
    text = "Experience\nFrontend Engineer\nFinPay Labs · Full-time\nJan 2023 - Present · 4 yrs\nJunior Developer\nWebkul\nJun 2021 - Dec 2022\n" \
           "I wrote thirty reusable components with their tests and kept the design system in order."
    p = run(seen={"experience": text})[0]
    assert (p["lijob0"]["how"], [f["k"] for f in p["lijob0"]["fields"]]) == ("edit", ["description", "skills"])
    assert p["lijob1"]["ok"]
    new = run(seen={"experience": ""})[0]["lijob0"]
    f = {x["k"]: x["v"] for x in new["fields"]}
    assert new["how"] == "add" and f["current"] is True and (f["start_month"], f["start_year"]) == ("January", "2023") and "end_year" not in f


def test_a_newer_job_on_the_site_is_said_not_touched():
    text = "Lead Engineer\nNorthwind · Full-time\nJan 2025 - Present · 1 yr\nFrontend Engineer\nFinPay Labs\nJan 2023 - Dec 2024"
    assert run(seen={"experience": text})[1]["newer"] == "Northwind"
    assert run(seen={"experience": "Frontend Engineer\nFinPay Labs · Full-time\nJan 2023 - Present"})[1]["newer"] == ""


def test_city_under_its_other_name_and_headline_share_one_save():
    ok = plan()["headline"] | {"ok": True}
    assert run(seen={"location": "Bangalore Urban, Karnataka"}, headline=ok)[0]["headline"]["ok"]
    both = run(seen={"location": "India", "headline": "Engineer"})[0]["headline"]
    assert [f["k"] for f in both["fields"]] == ["headline", "city"] and both["old"] == "Engineer · India"


def test_salary_only_with_a_yes():
    assert not any(f["k"] == "pay" for f in run("naukri")[0]["nacareer"]["fields"])
    assert next(f["v"] for f in run("naukri", ans={"salary": True})[0]["nacareer"]["fields"] if f["k"] == "pay") == "1200000"
    assert "inpay" not in run("indeed")[0]


def test_setup_routes_keep_answers_and_how_far_it_is(client):
    c = client
    r = c.put("/api/setup", json={"accounts": ["linkedin", "naukri"], "open_to_work": "recruiters", "hide_from": "yes", "notice_days": 30})
    assert r.status_code == 200, r.text
    assert r.json()["answers"]["open_to_work"] == "recruiters" and r.json()["notice_days"] == 30
    c.post("/api/alerts/setup", json={"part": "linkedin", "state": "on"})  # the alerts live in the same place
    step = {"id": "headline", "title": "Headline", "status": "saved"}
    assert c.post("/api/setup/site", json={"site": "linkedin", "steps": [step, {"id": "about", "title": "About", "status": "skip"}]}).json()["sites"]["linkedin"]["state"] == "left"
    r = c.post("/api/setup/site", json={"site": "linkedin", "steps": [{**step, "status": "right"}, {"id": "about", "title": "About", "status": "saved"}]}).json()["sites"]
    assert r["linkedin"]["state"] == "done" and r["linkedin"]["steps"][0]["status"] == "saved" and r["naukri"]["state"] == ""
    s = c.get("/api/setup").json()
    assert s["answers"]["accounts"] == ["linkedin", "naukri"]
    assert s["gmail_left"] is False  # no alert emails are taken in here: Gmail is no step
    assert c.get("/api/alerts").json()["sites"]["linkedin"]["state"] == "on"
    c.put("/api/resume", json={"text": "Aarav Sharma\nFrontend Engineer\nEXPERIENCE\nFrontend Engineer, FinPay Labs, Jaipur (Jan 2023 - Present)\n- Built dashboards in React and TypeScript.\nSKILLS\nReact, TypeScript"})
    for site in ("linkedin", "naukri", "indeed"):
        r = c.post("/api/setup/plan", json={"site": site, "experience": "", "skills": []})
        assert r.status_code == 200 and r.json()["parts"], r.text


def test_a_site_skipped_for_want_of_a_login_is_done_after_it(client):
    def note(*steps):
        return client.post("/api/setup/site", json={"site": "naukri", "steps": [{"id": i, "title": i, "status": s} for i, s in steps]}).json()["sites"]["naukri"]
    assert note(("login", "skip"))["state"] == "left"
    r = note(("nahead", "saved"), ("nskills", "right"))
    assert r["state"] == "done" and [s["id"] for s in r["steps"]] == ["nahead", "nskills"]


def test_gmail_is_the_last_step_until_it_is_connected_or_refused(client, monkeypatch):
    monkeypatch.setenv("INBOUND_EMAIL_DOMAIN", "in.example.com")
    left = lambda: client.get("/api/setup").json()["gmail_left"]  # noqa: E731
    assert left() is True
    assert client.get("/api/setup").json()["alerts_left"] == ["linkedin", "naukri", "indeed"]
    client.post("/api/alerts/setup", json={"part": "linkedin", "state": "on"})
    client.post("/api/alerts/setup", json={"part": "naukri", "state": "skip"})
    assert client.get("/api/setup").json()["alerts_left"] == ["indeed"]
    client.post("/api/alerts/setup", json={"part": "gmail", "state": "skip"})
    assert left() is False  # a no is an answer
    client.post("/api/alerts/setup", json={"part": "gmail", "state": "on"})
    assert left() is False


def test_old_dates_and_old_jobs_on_the_site_are_said():
    """The user's Naukri (2027-01-02, other names): a job with old dates was called "Already right", and one that isn't in the resume wasn't mentioned."""
    text = "Front End Developer\nviseven\nFull-time\nJan 2024 to May 2024 (5 months)\nBuilt pages\nFresher\nhome\nFull-time\nJun 2022 to Jan 2024 (1 year 8 months)\nAbility"
    job = {"title": "Frontend Developer", "company": "Viseven India Pvt Ltd", "location": "", "start_month": 10, "start_year": 2022, "end_month": 1, "end_year": 2024, "current": False, "description": "Built pages"}
    part = ps._jobs("naukri", text, [job], [])[0]
    assert (part["how"], part["old"]) == ("edit", "Jan 2024 to May 2024")
    assert {f["k"]: f["v"] for f in part["fields"]} == {"current": False, "start_month": "October", "start_year": "2022", "end_month": "January", "end_year": "2024"}
    assert ps.extra_jobs(text, [job["company"]]) == ["Fresher at home (Jun 2022 to Jan 2024)"]
    same = {**job, "start_month": 1, "start_year": 2024, "end_month": 5}
    assert ps._jobs("naukri", text, [same], [])[0]["ok"]
    linkedin = "Front-End Developer\nViseven India Pvt. Ltd.\nOct 2022 - Jan 2024 · 1 yr 4 mos\nBuilt pages"
    assert ps._jobs("linkedin", linkedin, [job], [])[0]["ok"]
    assert ps._job_change("linkedin", "Viseven India\n2 yrs\nDeveloper\nLead", job) is None, "no dates there: nothing is claimed"
    # the user's LinkedIn: the month was put right and the old title stayed, without a word
    there = "Javascript Developer\nRams Creative Pvt. Ltd.\nJan 2024 - May 2024 · 5 mos\n" + "Created web pages with Babylon.js and Three.js for clients. " * 2 + "\nFrontend Developer\nViseven India Pvt. Ltd.\nOct 2022 - Jan 2024 · 1 yr"
    rams = {**job, "title": "React Developer", "company": "Rams Creative Pvt Ltd", "location": "Jaipur, India", "start_month": 2, "start_year": 2024, "end_month": 5, "end_year": 2024, "description": "Integrated frontend workflows with Node and MongoDB backend services. " * 3}
    part = ps._jobs("linkedin", there, [rams, job], [])[0]
    got = {f["k"]: f["v"] for f in part["fields"]}
    assert (got["title"], got["start_month"], got["location"], "description" in got) == ("React Developer", "February", "Jaipur, India", True)
    assert next(f for f in part["fields"] if f["k"] == "emp_type")["ask"] and got["emp_type"] == "", "never guessed"
    assert ps._kind({"title": "Web Intern"})[0]["v"] == "Internship" and "emp_type" not in {f["k"] for f in ps._job_change("linkedin", there.replace("Pvt. Ltd.\nJan", "Pvt. Ltd. · Full-time\nJan"), rams)["fields"]}
    assert part["sub"] == "React Developer, Feb 2024 to May 2024, what you did" and part["old"].startswith("Javascript Developer\nJan 2024 to May 2024\nCreated")
    assert [f["k"] for f in ps._jobs("linkedin", there, [rams, job], [])[1]["fields"]] == ["description"], "only what is missing"
    now = ps._now_fields({"experience_years": 4.2, "notice_period_days": 30, "current_ctc_lpa": 4.5}, False)
    assert [f["k"] for f in now] == ["exp_years", "exp_months", "notice"], "the salary only when they said yes to it"


def test_lines_a_pdf_broke_are_whole_again():
    got = ps._tidy("Built core modules using Next, React, and\nTypeScript.\nDiagnosed production issues, addressing recurring bugs,\ncomplex UI behavior and recurring\nproduction defects.\nImplemented sustainable \ufb01xes")
    assert got == "• Built core modules using Next, React, and TypeScript.\n• Diagnosed production issues, addressing recurring bugs, complex UI behavior and recurring production defects.\n• Implemented sustainable fixes"
    assert ps._tidy("Built it.") == "Built it."


def test_salary_on_naukri_is_compared_too():
    """With a salary the step came back in every run, though everything stood there (the user's Naukri, 2027-01-02)."""
    shown = "Preferred job role\nFull Stack Developer\nPreferred work location\nBangalore/Bengaluru, Pune\nPreferred annual salary\n₹8,00,000"
    plan = {"headline": {"text": "x", "ok": True}, "about": {"ok": True}, "skills": {"want": [], "add": []}, "notice": {"text": "", "ok": True}}
    cfg = {"search": {"keywords": ["Full Stack Developer"], "locations": ["Bengaluru", "Pune"]}}
    part = lambda pay: next(x for x in ps.parts("naukri", {"career": shown, "experience": "", "education": "", "skills": []}, plan, {"experience": [], "education": [], "skills": []}, {"expected_ctc_lpa": pay}, {"salary": True}, cfg)["parts"] if x["id"] == "nacareer")  # noqa: E731
    assert part(8).get("ok") and not part(9).get("ok")
