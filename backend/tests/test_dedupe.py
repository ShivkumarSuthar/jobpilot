from datetime import datetime, timezone

import pytest

from agent import db
from agent.dedupe import Seen, city_key, dedupe, title_key
from agent.sources import Job, Query


@pytest.fixture()
def conn(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    return db.connect()


def J(src, sid, title, company, location, desc="react javascript typescript", url="https://x"):
    return Job(src, sid, title, company, location, url, desc)


def ids(kept):
    return [j.key for j, _ in kept]


def test_keys_fold_noise():
    assert title_key("Senior React.js Developer – Banking Domain (4-5 yrs)") == title_key(
        "Senior React.js Developer - Banking Domain")
    assert title_key("React Developer 3+ years") == title_key("React Developer")
    assert city_key("Bengaluru, Karnataka, IN") == city_key("Bangalore") == "bangalore"
    assert city_key("Remote - India") == city_key("Anywhere in the World") == "remote"


def test_same_posting_twice_keeps_one():
    kept = [(J("jsearch", "a", "Senior React.js Developer – Banking Domain (4-5 Yrs)", "Virtualyyst", "Pune, Maharashtra, IN"), []),
            (J("jsearch", "b", "Senior React.js Developer – Banking Domain (4-5 Yrs)", "Virtualyyst", "Pune, Maharashtra, IN"), [])]
    out, dropped = dedupe(kept)
    assert len(out) == 1 and dropped == 1


def test_company_name_variants_match():
    kept = [(J("himalayas", "1", "Developer- React JS - Offshore", "Photon Interactive UK", "India"), []),
            (J("himalayas", "2", "Developer- React JS - Offshore", "Photon", "India"), []),
            (J("adzuna", "3", "React Developer", "Acme Technologies Pvt Ltd", "Bengaluru"), []),
            (J("jsearch", "4", "React Developer", "ACME", "Bangalore, Karnataka"), [])]
    out, dropped = dedupe(kept)
    assert dropped == 2 and len(out) == 2


def test_different_city_or_company_stays():
    kept = [(J("greenhouse", "1", "Senior Software Engineer", "okta", "Bengaluru, India"), []),
            (J("greenhouse", "2", "Senior Software Engineer", "okta", "Pune, India"), []),
            (J("adzuna", "3", "Senior Software Engineer", "Oktane Systems", "Bengaluru"), []),     # not "okta"
            (J("adzuna", "4", "Software Engineer", "Johnson Controls", "Pune"), []),
            (J("adzuna", "5", "Software Engineer", "Johnson & Johnson", "Pune"), [])]
    out, dropped = dedupe(kept)
    assert dropped == 0 and len(out) == 5


def test_best_copy_survives_in_original_order():
    short = J("adzuna", "s", "React Developer", "Acme", "Pune", desc="react")
    board = J("greenhouse", "g", "React Developer", "acme", "Pune", desc="react " * 5)
    longer = J("jsearch", "l", "React Developer", "Acme Inc", "Pune", desc="react " * 50)
    other = J("adzuna", "o", "Vue Developer", "Acme", "Pune")
    out, dropped = dedupe([(short, []), (other, []), (board, []), (longer, [])])
    assert dropped == 2
    assert ids(out) == ["adzuna:o", "greenhouse:g"]  # company board wins, list order kept


def test_matches_previously_saved_jobs():
    seen = Seen()
    seen.add("React Developer", "Acme Pvt Ltd", "Bengaluru, Karnataka")
    out, dropped = dedupe([(J("jsearch", "new-id", "React Developer", "Acme", "Bangalore"), [])], seen)
    assert out == [] and dropped == 1


def test_pipeline_skips_duplicates_today_and_across_days(conn, tmp_path, monkeypatch):
    from agent import account, pipeline, security

    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    uid = account.signup(conn, "d@x.com", "D", "password123")
    now = datetime.now(timezone.utc).isoformat()

    def job(src, sid, company):
        return Job(src, sid, "React Developer", company, "Pune", "u", "react javascript typescript", posted=now)

    day1 = [job("adzuna", "1", "Acme"), job("jsearch", "x1", "Acme Pvt Ltd")]
    monkeypatch.setattr(pipeline, "plan", lambda cfg, keys: ([Query("t:1", "t", lambda: day1)], []))
    res = pipeline.run(account.context(conn, uid), use_ai=False, progress=lambda m: None)
    assert (res.new_jobs, res.duplicates) == (1, 1)

    # Next day: same job again under a new ID, plus the already-saved one (same key: not a "duplicate").
    day2 = [job("adzuna", "1", "Acme"), job("jsearch", "x2", "ACME"), job("adzuna", "9", "Other Co")]
    monkeypatch.setattr(pipeline, "plan", lambda cfg, keys: ([Query("t:2", "t", lambda: day2)], []))
    res = pipeline.run(account.context(conn, uid), use_ai=False, progress=lambda m: None)
    assert (res.new_jobs, res.duplicates) == (1, 1)
    assert db.connect().execute("SELECT COUNT(*) FROM jobs WHERE user_id = ?", (uid,)).fetchone()[0] == 2


def test_same_company_board_ids_are_separate_openings():
    # Okta's own Greenhouse board listed two "Senior Software Engineer" roles in Bengaluru: two teams, two jobs.
    kept = [(J("greenhouse", "okta-1", "Senior Software Engineer", "okta", "Bengaluru, India"), []),
            (J("greenhouse", "okta-2", "Senior Software Engineer", "okta", "Bengaluru, India"), []),
            (J("jsearch", "z", "Senior Software Engineer", "Okta", "Bangalore"), [])]  # aggregator copy
    out, dropped = dedupe(kept)
    assert dropped == 1 and ids(out) == ["greenhouse:okta-1", "greenhouse:okta-2"]


def test_role_in_brackets_is_kept():
    assert title_key("Senior Software Engineer (NetSuite Developer)") != title_key("Senior Software Engineer")
    assert title_key("React Developer (5+ years exp)") == title_key("React Developer")
    kept = [(J("greenhouse", "1", "Senior Software Engineer", "okta", "Bengaluru"), []),
            (J("adzuna", "2", "Senior Software Engineer (NetSuite Developer)", "Okta", "Bengaluru"), [])]
    assert dedupe(kept)[1] == 0
