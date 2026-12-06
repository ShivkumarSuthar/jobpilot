"""Portal search titles: AI titles made once per profile, and the user's own switches kept."""
import json
from types import SimpleNamespace

from fastapi.testclient import TestClient

from agent import api, db, providers, search_titles, security


def test_clean_titles_and_signature():
    assert search_titles.clean_titles(["Senior React Developer", "Sales Associate", "Lead Generation Executive",
                                       "Software Engineer II", "React Developer", "x", "a b c d e f g"]) == \
        ["React Developer", "Sales Associate", "Lead Generation Executive", "Software Engineer"]
    a = {"search": {"keywords": ["Frontend Developer"], "skills": ["React", "CSS"]}, "profile": {"experience_years": 3}}
    b = {"search": {"keywords": ["Frontend Developer"], "skills": ["CSS", "React"]}, "profile": {"experience_years": 4}}
    c = {"search": {"keywords": ["Frontend Developer"], "skills": ["Angular"]}, "profile": {"experience_years": 3}}
    assert search_titles.signature(a) == search_titles.signature(b)  # skill order, same experience band
    assert search_titles.signature(a) != search_titles.signature(c)


def test_ai_titles_once_per_profile_and_choices(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "t", "email": "t@x.com", "password": "password123"}).status_code == 200
    conn = db.connect()
    uid = conn.execute("SELECT id FROM users WHERE email = 't@x.com'").fetchone()[0]
    cfg = json.loads(conn.execute("SELECT config_json FROM user_settings WHERE user_id = ?", (uid,)).fetchone()[0])
    cfg.setdefault("search", {}).update({"keywords": ["Mechanical Engineer"], "skills": ["AutoCAD", "SolidWorks"]})
    conn.execute("UPDATE user_settings SET config_json = ? WHERE user_id = ?", (json.dumps(cfg), uid))
    conn.commit()

    calls = []

    def fake_ask(**kw):
        calls.append(kw)
        return {"titles": ["Senior Design Engineer", "Mechanical Design Engineer", "AutoCAD Designer"]}

    fake = SimpleNamespace(llm=SimpleNamespace(ask=fake_ask, cost=None), billing="platform", provider="claude",
                           scoring_model="m", writing_model="m")
    monkeypatch.setattr(providers, "make_ai", lambda ctx: fake)

    assert c.get("/api/search-titles").json()["stale"] is True
    made = c.post("/api/search-titles/ai").json()
    assert made["ai"] == ["Design Engineer", "Mechanical Design Engineer", "AutoCAD Designer"] and made["stale"] is False
    c.post("/api/search-titles/ai")
    assert len(calls) == 1  # same profile: no second call

    saved = c.put("/api/search-titles", json={"removed": ["AutoCAD Designer"], "added": ["CAD Engineer", "cad engineer"]}).json()
    assert saved["removed"] == ["AutoCAD Designer"] and saved["added"] == ["CAD Engineer"]
    assert saved["ai"] == made["ai"]  # choices keep the AI titles


def test_skipped_titles_switch_off_once(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "s", "email": "s@x.com", "password": "password123"}).status_code == 200
    conn = db.connect()
    uid = conn.execute("SELECT id FROM users WHERE email = 's@x.com'").fetchone()[0]
    rows = [("Java Developer", "skipped")] * 3 + [("Senior Java Developer", "skipped")] + \
           [("Angular Developer", "skipped")] * 3 + [("Angular Developer", "applied")] + [("PHP Developer", "skipped")] * 2
    for i, (title, status) in enumerate(rows):
        conn.execute("INSERT INTO jobs (user_id, job_key, source, title, company, status) VALUES (?, ?, 'jsearch', ?, 'Acme', ?)",
                     (uid, f"k{i}", title, status))
    conn.commit()

    first = c.get("/api/search-titles").json()
    assert first["auto_off"] == ["Java Developer"]  # 4 skips, none kept; Angular was applied to; PHP only 2 skips
    assert "Java Developer" in first["removed"]
    assert c.get("/api/search-titles").json()["auto_off"] == []  # once

    c.put("/api/search-titles", json={"removed": [], "added": []})  # the user switches it back on
    again = c.get("/api/search-titles").json()
    assert again["auto_off"] == [] and again["removed"] == []  # stays on
