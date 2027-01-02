"""Roles from skills, and few requests to the job sites (user, 2027-01-02): agent/roles.py, sources.plan, jobpool."""
from datetime import datetime, timedelta

import pytest
from test_personalize import _client, upload

from agent import db, jobpool, prefilter, roles
from agent.config import default_config, validate_config
from agent.jobpool import Quota
from agent.sources import Job, Query, SourceKeys, plan

KEYS = SourceKeys("id", "key", "jk", "jsk", careerjet_affid="cj")
MERN = """Aman Rao
Full Stack Developer
React, Node.js, Express.js, MongoDB, Redux, JavaScript, HTML, CSS, REST API, Git. React apps and Node.js services since 2022."""
ACCOUNTS = """Neha Jain
Senior Accountant
Tally Prime, GST returns, TDS, bank reconciliation, balance sheet, accounts payable, MS Excel reports. GST and TDS filing."""


# ------------------------------------------------------------------ skills -> roles
def test_mern_skills_give_every_name_of_the_job():
    got = roles.suggest(skills=["mongodb", "react js", "node js"])["roles"]
    for want in ("Full Stack Developer", "MERN Stack Developer", "React Developer", "Node.js Developer", "Frontend Developer",
                 "Backend Developer", "Software Engineer"):
        assert want in got
    assert len(got) <= roles.MAX_ROLES and not any("Angular" in r or "Senior" in r for r in got)


def test_work_the_table_does_not_know_keeps_the_persons_own_title():
    assert roles.suggest(skills=["Baking"], current="Sr. Pastry Chef")["roles"] == ["Pastry Chef"]
    assert "pastry chef" in roles.title_words(["Pastry Chef"])
    for nothing in ("", "Student", "Fresher", "N/A"):
        assert roles.suggest(skills=["Baking"], current=nothing)["roles"] == []


@pytest.mark.parametrize("text, first, never", [
    (ACCOUNTS, "Accountant", "Developer"),
    ("Staff Nurse, City Hospital\nGNM, ICU, patient care, vital signs", "Staff Nurse", "Developer"),
    ("AutoCAD, SolidWorks, CNC, quality control, lean manufacturing", "Mechanical Engineer", "Software"),
    ("Recruitment, onboarding, payroll, employee engagement, talent acquisition", "HR Executive", "Developer"),
    ("Selenium, TestNG, manual testing, test cases, Postman", "QA Engineer", "Backend"),
    ("AWS Kubernetes Docker Terraform Jenkins Linux", "DevOps Engineer", "Frontend"),
    ("React, Next.js, TypeScript, Redux, HTML, CSS", "Frontend Developer", "Backend"),
])
def test_every_field_gets_its_own_roles(text, first, never):
    got = roles.suggest(text)["roles"]
    assert got[0] == first and not any(never in r for r in got)


def test_too_little_gives_no_roles():
    assert roles.suggest("Hello, I am a person.")["roles"] == []


def test_every_title_is_found_by_its_own_words():
    for area in roles.AREAS:
        for t in area.titles:
            assert roles._has(t.name.lower(), t.words) or t.name in ("Visual Designer",), t.name


def test_title_words_and_a_role_we_do_not_know():
    assert roles.names_role("Sr. ReactJS Engineer", ["React Developer"]) and not roles.names_role("Java Developer", ["JavaScript Developer"])
    assert not roles.names_role("JavaScript Developer", ["Java Developer"])
    assert roles.names_role("Pega Architect", ["Pega Architect"]) and "pega architect" in roles.title_words(["Pega Architect"])
    assert "engineer" in roles.title_words(["React Developer"]) and "engineer" not in roles.title_words(["Accountant"])
    assert not roles.is_software(["Software Tester", "Power BI Developer"])


# ------------------------------------------------------------------ through the API
def test_resume_fills_the_roles_and_new_roles_bring_their_words(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    assert "React Developer" in upload(c, MERN)["personalized"]["keywords"]
    cfg = c.get("/api/config").json()
    assert "full stack" in cfg["search"]["title_must_include"]
    cfg["search"]["keywords"] = ["Accountant"]           # the user changes their mind
    cfg = c.put("/api/config", json=cfg).json()
    words = cfg["search"]["title_must_include"]
    assert "accountant" in words and "full stack" not in words and "engineer" not in words
    cfg["search"]["title_must_include"] = [*words, "cost controller"]   # a word of their own stays
    c.put("/api/config", json=cfg)
    cfg["search"]["keywords"] = ["Accountant", "Tax Associate"]
    after = c.put("/api/config", json=cfg).json()["search"]["title_must_include"]
    assert "cost controller" in after and "tax" in after


def test_accountant_gets_skills_of_their_work(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    assert upload(c, ACCOUNTS)["personalized"]["keywords"][0] == "Accountant"
    assert {"gst", "tds"} <= set(c.get("/api/config").json()["search"]["skills"])


def test_suggest_route_follows_the_skills(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch)
    assert "Flutter Developer" in c.post("/api/roles/suggest", json={"skills": ["Flutter", "Dart"]}).json()["roles"]
    assert c.post("/api/roles/suggest", json={"skills": []}).json()["roles"] == []


# ------------------------------------------------------------------ few requests
def cfg_for(kws, cities, **src):
    c = default_config("A")
    c["search"].update(keywords=kws, title_must_include=[], title_exclude=[], locations=cities, remote_ok=True, skills=["react"])
    c["sources"].update(jooble=True, jsearch=True, careerjet=True, adzuna={"enabled": True, "country": "in"}, **src)
    return validate_config(c)


def keys(cfg, source):
    return [q.key for q in plan(cfg, KEYS)[0] if q.source == source]


def test_spellings_and_city_names_are_one_search():
    a = cfg_for(["React Developer", "ReactJS Developer", "Next.js Developer"], ["Bengaluru"])
    b = cfg_for(["React.js Developer"], ["Bangalore"])
    assert keys(a, "adzuna") == keys(b, "adzuna") == ["adzuna:in:react developer:bangalore"]
    assert keys(cfg_for(["Accountant"], ["Delhi NCR"]), "adzuna") == ["adzuna:in:accountant:delhi"]


def test_free_sites_are_asked_the_same_for_everybody():
    a, b = cfg_for(["React Developer", "Backend Developer"], ["Pune"]), cfg_for(["Accountant"], ["Jaipur"])
    for src in ("remotive", "remoteok", "jobicy"):
        assert keys(a, src) == keys(b, src) and len(keys(a, src)) <= 3


def job(n, title="React Developer", loc="Pune", source="adzuna", desc="React " * 80, **kw):
    return Job(source=source, source_id=str(n), title=title, company=f"C{n}", location=loc, url=f"https://x/{n}", description=desc,
               posted=datetime.now().isoformat(), **kw)


def old(conn, key, hours):
    conn.execute("UPDATE fetch_cache SET fetched_at = ? WHERE query_key = ?",
                 ((datetime.now() - timedelta(hours=hours)).isoformat(timespec="seconds"), key))
    conn.commit()


def test_roles_take_turns_and_all_get_asked(tmp_path):
    conn = db.connect()
    asked = []
    qs = [Query(f"adzuna:{i}", "adzuna", lambda i=i: asked.append(i) or [job(i)], ttl_hours=24) for i in range(10)]
    first = jobpool.collect(conn, qs)
    assert sorted(asked) == [0, 1, 2, 3, 4, 5] and len(first.jobs) == 6 and not first.notes
    for i in range(6):
        old(conn, f"adzuna:{i}", 30 - i)
    jobpool.collect(conn, qs)
    assert sorted(asked[6:]) == [0, 1, 6, 7, 8, 9]    # the ones never asked, then the ones asked longest ago


def test_refresh_asks_only_for_what_is_new_and_keeps_the_rest(tmp_path):
    conn = db.connect()
    asked = []
    q = Query("adzuna:x", "adzuna", lambda: asked.append(0) or [job(1), job(2)], ttl_hours=24,
              run_since=lambda days: asked.append(days) or [job(3)])
    jobpool.collect(conn, [q])
    old(conn, "adzuna:x", 30)
    res = jobpool.collect(conn, [q])
    assert asked == [0, 3] and {j.source_id for j in res.jobs} == {"1", "2", "3"}
    old(conn, "adzuna:x", 24 * 20)              # away for weeks: everything again
    jobpool.collect(conn, [q])
    assert asked[-1] == 0


def test_a_search_with_nothing_new_waits_twice_as_long(tmp_path):
    conn = db.connect()
    asked = []
    q = Query("adzuna:x", "adzuna", lambda: asked.append(1) or [job(1)], ttl_hours=24)
    jobpool.collect(conn, [q])
    old(conn, "adzuna:x", 30)
    jobpool.collect(conn, [q])                  # the same job again
    old(conn, "adzuna:x", 30)
    jobpool.collect(conn, [q])
    assert len(asked) == 2
    old(conn, "adzuna:x", 50)
    jobpool.collect(conn, [q])
    assert len(asked) == 3


def test_stored_jobs_reach_a_user_who_never_searched_for_them(tmp_path):
    conn = db.connect()
    jobpool.collect(conn, [Query("adzuna:in:frontend developer:pune", "adzuna", lambda: [
        job(1), job(2, "Accountant", desc="Tally GST"), job(3, loc="Chennai"), job(4, "Frontend Engineer", loc="Remote", remote=True)])])
    got = {j.source_id for j in jobpool.matching(conn, cfg_for(["React Developer"], ["Pune"]))}
    assert got == {"1", "4"}
    assert jobpool.matching(conn, {**cfg_for(["React Developer"], ["Pune"]), "sources": {"adzuna": {"enabled": False}}}) == []


def test_many_users_cost_few_requests(tmp_path):
    """Twelve people with the same kind of work in two cities: the second to the twelfth ask nothing."""
    conn = db.connect()
    calls = {"n": 0}

    def fake(cfg):
        out = []
        for q in plan(cfg, KEYS)[0]:
            if q.source == "adzuna":
                out.append(Query(q.key, q.source, lambda k=q.key: calls.__setitem__("n", calls["n"] + 1) or [job(k)], ttl_hours=q.ttl_hours))
        return out

    people = [cfg_for(k, [c]) for k in (["React Developer"], ["ReactJS Developer", "React.js Developer"], ["React Engineer"]) for c in ("Pune", "Bangalore", "Bengaluru", "Pune")]
    for p in people:
        jobpool.collect(conn, fake(p), {"adzuna": Quota(200, "day")})
    assert calls["n"] == 2


# ------------------------------------------------------------------ the free filter
def test_filter_words_are_whole_words():
    c = cfg_for(["React Developer"], ["Pune"])
    c["search"]["title_exclude"] = ["intern"]
    keep = [j.title for j, _ in prefilter.prefilter([job(1, "React Engineer, Internal Tools"), job(2, "React Internship"), job(3, "React Intern")], c)]
    assert keep == ["React Engineer, Internal Tools"]


def test_short_ad_needs_the_role_in_its_title():
    c = cfg_for(["React Developer"], ["Pune"])
    c["search"]["skills"] = ["react", "redux", "jest"]
    got = [j.title for j, _ in prefilter.prefilter([job(1, "ReactJS Developer", desc="Join us"), job(2, "Engineer", desc="Join us")], c)]
    assert got == ["ReactJS Developer"]


def test_delhi_ncr_is_all_its_cities():
    c = cfg_for(["React Developer"], ["Delhi NCR"])
    jobs = [job(i, loc=x, desc="react redux") for i, x in enumerate(["Noida, UP", "Gurugram", "Delhi", "Pune"])]
    assert [j.location for j, _ in prefilter.prefilter(jobs, c)] == ["Noida, UP", "Gurugram", "Delhi"]
