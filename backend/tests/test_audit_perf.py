"""Performance fixes from the 2026-12-24 re-audit (PRODUCT-AUDIT-2026-12.md): the same answers, fewer reads."""
import io
import zipfile

from fastapi.testclient import TestClient

from agent import api, coins, db, docx_fill, pdf_style, trust
from tests.test_audit_security import _add_jobs, _conn, _docx
from tests.test_mfa import env, signup  # noqa: F401 - env is a fixture
from tests.test_seo_jobs import pool  # noqa: F401 - fixture

ADMIN = "boss@x.com"


def test_stats_numbers_from_one_query(env):
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    conn = _conn()
    _add_jobs(conn, uid, 3)
    _add_jobs(conn, uid, 2, "applied")
    conn.execute("UPDATE jobs SET score = 80 WHERE user_id = ? AND status = 'new'", (uid,))
    conn.execute("UPDATE jobs SET score = 61 WHERE user_id = ? AND status = 'applied' AND job_key LIKE '%-0-%'", (uid,))
    conn.commit()
    conn.close()
    s = c.get("/api/stats").json()
    assert s["total_jobs"] == 5 and s["counts"]["new"] == 3 and s["counts"]["applied"] == 2
    assert s["avg_score"] == round((80 * 3 + 61) / 4, 1)


def test_job_counts_route(env):
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    conn = _conn()
    _add_jobs(conn, uid, 4)
    _add_jobs(conn, uid, 1, "interview")
    conn.close()
    r = c.get("/api/jobs/counts").json()
    assert r["total"] == 5 and r["counts"]["new"] == 4 and r["counts"]["interview"] == 1


def test_offline_copy_is_the_same_bytes_every_time():
    # the print cache is keyed by this copy, so two uploads of one file must give one key
    src = _docx({"word/document.xml": "<w:document>hi</w:document>", "word/_rels/document.xml.rels": "<Relationships/>"})
    a = docx_fill._offline_copy(src)
    assert a == docx_fill._offline_copy(src)
    assert zipfile.ZipFile(io.BytesIO(a)).read("word/document.xml") == b"<w:document>hi</w:document>"


def test_pdf_style_read_is_cached_and_copied(monkeypatch):
    calls = []
    monkeypatch.setattr(pdf_style, "_read", lambda data: calls.append(1) or {"fonts": {"body": "Arimo"}})
    pdf_style._READ_CACHE.clear()
    first = pdf_style.read(b"%PDF-1 same")
    first["fonts"]["body"] = "changed"  # a caller changing its copy must not change the cache
    assert pdf_style.read(b"%PDF-1 same")["fonts"]["body"] == "Arimo" and len(calls) == 1


def test_pool_context_title_filter_in_sql(env):
    conn = _conn()
    conn.executemany(
        "INSERT INTO job_pool (job_key, source, title, company, location, fetched_at, first_seen) VALUES (?,?,?,?,?,?,?)",
        [("a", "x", "Senior  Data-Engineer", "BigCo", "Pune", "2026-12-01", "2026-12-01"),
         ("b", "x", "senior data engineer", "BigCo", "Delhi", "2026-12-01", "2026-12-01"),
         ("c", "x", "Product Manager", "BigCo", "Pune", "2026-12-01", "2026-12-01")])
    conn.commit()
    ctx = trust.pool_context(conn, [{"job_key": "a", "company": "BigCo", "title": "Senior Data Engineer"}])
    key = ("bigco", "senior data engineer")
    assert ctx["places"][key] == {"pune", "delhi"} and ("bigco", "product manager") not in ctx["places"]
    conn.close()


def test_seed_from_preview_reads_descriptions_only_for_picked_jobs(env, pool):  # noqa: F811
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    r = c.post("/api/jobs/seed-from-preview", json={"role": "react-developer", "city": "bangalore"})
    assert r.status_code == 200 and r.json()["seeded"] > 0
    conn = _conn()
    row = conn.execute("SELECT description FROM jobs WHERE user_id = ? LIMIT 1", (uid,)).fetchone()
    assert "React" in row["description"]  # the full post still arrives
    # an emptied list does not re-seed again and again
    for _ in range(4):
        conn.execute("DELETE FROM jobs WHERE user_id = ?", (uid,))
        conn.commit()
        c.post("/api/jobs/seed-from-preview", json={"role": "react-developer", "city": "bangalore"})
    assert conn.execute("SELECT COUNT(*) FROM jobs WHERE user_id = ?", (uid,)).fetchone()[0] == 0
    conn.close()


def test_resume_uploads_are_limited_per_account(env):
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    for _ in range(api.RESUME_UPLOAD_LIMITER.MAX_FAILS):
        api.RESUME_UPLOAD_LIMITER.fail(f"u{uid}")
    r = c.post("/api/resume", files={"file": ("r.txt", b"x" * 100, "text/plain")})
    assert r.status_code == 429


def test_signup_gift_check_takes_no_lock_for_a_returning_identity(env, monkeypatch):
    c = TestClient(api.app)
    uid = signup(c, "again@x.com")["id"]
    conn = _conn()
    conn.execute("DELETE FROM coin_lots WHERE user_id = ?", (uid,))
    conn.commit()
    monkeypatch.setattr(coins, "was_deleted_before", lambda conn, uid: True)
    monkeypatch.setattr(coins, "_db_lock", lambda *a: (_ for _ in ()).throw(AssertionError("locked")))
    assert coins.ensure_signup(conn, uid) is False
    conn.close()


def test_jobs_indexes_exist(env):
    conn = _conn()
    names = {r[0] for r in conn.execute("SELECT indexname FROM pg_indexes WHERE tablename = 'jobs'")}
    assert {"idx_jobs_user_fetched", "idx_jobs_user_score"} <= names
    conn.close()


def test_change_for_another_account_is_refused(env):
    # the extension trusts its account for a minute; a write sent for the old account after a switch is refused
    c = TestClient(api.app)
    uid = signup(c, ADMIN)["id"]
    other = str(uid + 99)
    r = c.put("/api/resume", json={"text": "x" * 80}, headers={"X-Expect-Account": other})
    assert r.status_code == 409 and r.headers["X-Account"] == str(uid)
    assert c.get("/api/jobs/counts", headers={"X-Expect-Account": other}).status_code == 200  # reads still answer
    assert c.post("/api/jobs/find", json={"url": "https://x.com/a"},
                  headers={"X-Expect-Account": str(uid)}).status_code == 200
