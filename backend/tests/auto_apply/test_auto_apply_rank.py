"""The order: what a post asks for, and where each kind of job lands for a React/Next.js person who is weak in Node.js."""
import json
from datetime import date
from pathlib import Path

import pytest
from agent.apply_ready import levels, rank, roles, words

ME = {"levels": {"React": "strong", "Next.js": "strong", "TypeScript": "strong", "REST APIs": "strong", "Redux": "ok",
                 "Tailwind CSS": "ok", "Git": "ok", "Node.js": "weak"},
      "shown": {"React", "Next.js", "TypeScript", "JavaScript", "HTML", "CSS", "REST APIs", "Redux", "Tailwind CSS", "Git", "Node.js"},
      "years": 3, "cities": ["Bengaluru", "Pune"], "remote_ok": True,
      "roles": [{"name": n, "aliases": roles.aliases_for(n)} for n in ("React Developer", "Frontend Developer", "MERN Stack Developer")]}
TODAY = date(2026, 12, 25)
SAMPLES = json.loads((Path(__file__).with_name("samples.json")).read_text(encoding="utf-8"))
F = frozenset


def asks(line):
    return rank._asks(line, words.in_text(line + " javascript api"))


def job(title="React Developer", desc="Requirements:\n- React, JavaScript", **k):
    return {"title": title, "company": "Acme", "location": "Pune", "url": "", "description": desc + "\n" + "Real team, real work. " * 15, **k}


@pytest.mark.parametrize("line, expected", [
    ("React and Angular", [F(["React"]), F(["Angular"])]),
    ("React or Angular", [F(["React", "Angular"])]),
    ("React, Angular or Vue", [F(["React", "Angular", "Vue"])]),
    ("HTML, CSS, JavaScript, React or Angular", [F(["HTML"]), F(["CSS"]), F(["JavaScript"]), F(["React", "Angular"])]),
    ("HTML/CSS, React, Redux", [F(["HTML", "CSS"]), F(["React"]), F(["Redux"])]),
    ("databases such as MongoDB, PostgreSQL", [F(["MongoDB", "PostgreSQL"])]),
    ("AWS, Azure or similar", [F(["AWS", "Azure"])]),
    ("Python, Java, Node.js or Go on the server", [F(["Python", "Java", "Node.js"])]),
    ("React, Python or Java", [F(["React"]), F(["Python", "Java"])]),
    ("MERN", [F(["Express.js"]), F(["MongoDB"]), F(["Node.js"]), F(["React"])]),
])
def test_or_and_lists(line, expected):
    assert sorted(map(sorted, asks(line))) == sorted(map(sorted, expected))


def test_nice_to_have_and_company_text_are_not_required():
    p = rank.read_post("React Developer", "Requirements:\n- React\n- Docker is a plus\nGood to have:\n- Kubernetes\nRequirements for all:\n- Redux\n"
                                          "About us:\nOur platform team uses Kafka")
    must = {s for a in p["must"] for s in a}
    assert must == {"React", "Redux"}
    assert set(p["nice"]) == {"Docker", "Kubernetes"}


@pytest.mark.parametrize("text, days", [("2026-12-20", 5), ("2026-12-20T10:00:00Z", 5), ("3 hours ago", 0), ("Reposted 2 weeks ago", 14),
                                        ("30+ days ago", 30), ("yesterday", 1), ("", None), ("soon", None)])
def test_age(text, days):
    assert rank.age_days(text, TODAY) == days


@pytest.fixture(scope="module")
def ranked():
    return rank.rank(SAMPLES, ME, today=TODAY, max_age=7)


@pytest.mark.parametrize("s", [s for s in SAMPLES if s["expect"] in rank.GROUPS], ids=lambda s: s["title"] + "/" + s["company"])
def test_samples_land_where_a_person_would_put_them(ranked, s):
    got = next(j for j in ranked["jobs"] if j["url"] == s["url"])
    assert got["group"] == s["expect"], got["why"]


def test_samples_removed_with_the_reason(ranked):
    kinds = {j["url"]: j["kind"] for j in ranked["removed"]}
    for s in SAMPLES:
        if s["expect"] in ("scam", "closed", "old"):
            assert kinds.pop(s["url"]) == s["expect"]
    assert not kinds
    assert ranked["duplicates"] == 1
    assert all(j["reason"] for j in ranked["removed"])


def test_order_is_group_then_ghost_then_changes_then_newest(ranked):
    keys = [rank.order_key(j) for j in ranked["jobs"]]
    assert keys == sorted(keys)
    groups = [j["group"] for j in ranked["jobs"]]
    assert groups == sorted(groups, key=rank.GROUPS.index)
    talent_pool = next(j for j in ranked["jobs"] if "Talent Pool" in j["title"])
    assert talent_pool["ghost"] and talent_pool["group"] == "ready"
    assert [j for j in ranked["jobs"] if j["group"] == "ready"][-1] is talent_pool


def test_weak_node_in_a_react_job_is_named_not_buried():
    v = rank.judge(job(desc="Requirements:\n- React, JavaScript, REST APIs\n- Node.js"), ME, TODAY)
    assert v["group"] == "small" and "Node.js weak" in v["why"]


def test_known_but_not_in_the_resume_is_a_change():
    v = rank.judge(job(desc="Requirements:\n- React, Redux"), {**ME, "shown": {"React"}}, TODAY)
    assert v["group"] == "small" and v["hidden"] == ["Redux"] and v["changes"] == 1


def test_same_job_from_three_searches_is_one_entry_with_all_roles():
    a = job(url="https://www.linkedin.com/jobs/view/react-dev-4012345678/?trk=x", found_for=["React Developer"])
    b = {**a, "url": "https://in.linkedin.com/jobs/view/4012345678", "found_for": ["Frontend Developer"], "description": ""}
    c = {**a, "url": "https://www.linkedin.com/jobs/search/?currentJobId=4012345678", "found_for": ["MERN Stack Developer"]}
    other_city = {**a, "url": "https://www.linkedin.com/jobs/view/4099999999", "location": "Chennai"}
    jobs, dup = rank.unique([b, a, c, other_city])
    assert dup == 2 and len(jobs) == 2
    assert jobs[0]["found_for"] == ["Frontend Developer", "React Developer", "MERN Stack Developer"]
    assert jobs[0]["description"]  # the copy with the text is kept


def test_applied_before_is_removed_even_when_posted_again():
    done = [{"title": "Sr. React Developer", "company": "Acme Pvt Ltd", "location": "Pune, India", "url": "https://x.com/old"}]
    r = rank.rank([job("Senior React Developer", url="https://x.com/new")], ME, done, TODAY)
    assert not r["jobs"] and r["removed"][0]["kind"] == "applied"


def test_a_list_card_without_text_is_never_called_ready():
    v = rank.judge({"title": "React Developer", "company": "A", "location": "Pune", "description": ""}, ME, TODAY)
    assert v["group"] == "unsure"
    assert rank.judge({"title": "Angular Developer", "company": "A", "location": "Pune", "description": ""}, ME, TODAY)["group"] == "gap"


def test_levels_from_resume(resume):
    got = levels.suggest(resume)
    assert got["React"] == "strong" and got["REST APIs"] == "ok"
    assert got["Node.js"] == "weak"          # only in the skills list
    assert got["CSS"] != "weak"              # listed only, but part of React work
    names = roles.suggest(levels.with_implied(got))
    assert "React Developer" in names and "Next.js Developer" in names and "MERN Stack Developer" not in names


def test_the_users_own_word_beats_what_a_skill_implies():
    assert levels.with_implied({"Next.js": "strong", "React": "weak"})["React"] == "weak"


def test_role_names_in_titles():
    rs = [{"name": n, "aliases": roles.aliases_for(n)} for n in ("React Developer", "Next.js Developer", "Java Developer")]
    assert roles.matching("Sr. ReactJS Developer - Pune", rs) == ["React Developer"]
    assert roles.matching("NextJS Developer", rs) == ["Next.js Developer"]
    assert roles.matching("JavaScript Developer", rs) == []


@pytest.mark.parametrize("title, fits", [("React Developer | 8+ Years", False), ("React Developer (2-4 years)", True)])
def test_years_written_only_in_the_title(title, fits):
    why = rank._experience(job(title), 3)
    assert (why is None) is fits


def test_a_title_that_names_nothing_comes_after_one_that_names_the_role():
    bare = lambda title, company: {"title": title, "company": company, "location": "Pune", "url": "", "description": ""}
    out = rank.rank([bare("Software Engineer", "One"), bare("React Developer", "Two")], ME, today=TODAY, max_age=7)
    assert [j["title"] for j in out["jobs"]] == ["React Developer", "Software Engineer"]
