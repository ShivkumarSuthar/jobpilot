import pytest
from fastapi.testclient import TestClient

from agent import api, config, db, people, security
from agent.config import ConfigError, default_config, validate_config
from agent.sources import Job


def org(name, headline, snippet=""):
    return {"link": f"https://in.linkedin.com/in/{name.lower().replace(' ', '-')}",
            "title": f"{name} - {headline} | LinkedIn", "snippet": snippet}


def test_config_lists_validated():
    cfg = default_config()
    assert cfg["profile"]["colleges"] == [] and cfg["profile"]["past_companies"] == []
    cfg["profile"]["colleges"] = [" IIT Delhi ", "IIT Delhi", "", "NIT Trichy"]
    assert validate_config(cfg)["profile"]["colleges"] == ["IIT Delhi", "NIT Trichy"]
    cfg["profile"]["past_companies"] = ["a", "b", "c", "d", "e", "f"]
    with pytest.raises(ConfigError):
        validate_config(cfg)
    cfg["profile"]["past_companies"] = "Acme"
    with pytest.raises(ConfigError):
        validate_config(cfg)
    old = {"profile": {"name": "x"}}
    assert config.fill_defaults(old)["profile"]["colleges"] == []


def test_suggest_colleges():
    r = "B.Tech - Indian Institute of Technology Delhi, 2019\nM.Tech, IIIT Hyderabad (2021)\nSkills: React"
    assert people.suggest_colleges(r) == ["Indian Institute of Technology Delhi", "IIIT Hyderabad"]
    assert people.suggest_colleges("") == []


def test_warm_terms_capped():
    cfg = default_config()
    cfg["profile"]["colleges"] = ["A", "B", "C"]
    cfg["profile"]["past_companies"] = ["X", "Y", "Z"]
    assert [t["term"] for t in people.warm_terms(cfg)] == ["A", "B", "X", "Y"]


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "A", "email": "w@x.com", "password": "password123"})
    return c


def test_find_warm_filters_and_caches(client, monkeypatch):
    conn = db.connect()
    uid = db.user_by_email(conn, "w@x.com")["id"]
    jid = db.insert_job(conn, uid, Job("t", "1", "Frontend Engineer", "Razorpay", "Bangalore", "u", "react"), [])
    cfg = client.get("/api/config").json()
    assert client.post(f"/api/jobs/{jid}/warm").status_code == 400  # no serper key
    monkeypatch.setattr(api, "_serper_key", lambda conn: "KEY")
    assert "Settings" in client.post(f"/api/jobs/{jid}/warm").json()["detail"]  # no terms yet
    cfg["profile"]["colleges"] = ["IIT Delhi"]
    cfg["profile"]["past_companies"] = ["Acme"]
    assert client.put("/api/config", json=cfg).status_code == 200

    calls = []

    def fake_serper(key, q):
        calls.append(q)
        if "IIT Delhi" in q:
            return [org("Priya Sharma", "SDE 2 at Razorpay", "IIT Delhi alumna. Payments."),
                    org("Rahul K", "Engineer at Razorpay", "BITS Pilani")]  # not from IIT Delhi -> dropped
        return [org("Neha J", "Senior Engineer - Razorpay", "Previously at Acme for 3 years")]

    monkeypatch.setattr(people, "_serper", fake_serper)
    from agent import plans
    plans.add_pass(conn, uid, "max")  # people search is part of the paid plans
    r = client.post(f"/api/jobs/{jid}/warm").json()
    g = {x["term"]: x for x in r["groups"]}
    assert [p["name"] for p in g["IIT Delhi"]["people"]] == ["Priya Sharma"]
    assert [p["name"] for p in g["Acme"]["people"]] == ["Neha J"]
    assert len(calls) == 2 and 'site:linkedin.com/in "Razorpay" "IIT Delhi"' in calls
    client.post(f"/api/jobs/{jid}/warm")
    assert len(calls) == 2  # cached
    got = client.get(f"/api/jobs/{jid}/warm").json()
    assert got["configured"] and got["groups"][0]["people"][0]["name"] == "Priya Sharma"


def test_suggest_endpoint(client):
    conn = db.connect()
    uid = db.user_by_email(conn, "w@x.com")["id"]
    conn.execute("UPDATE user_settings SET resume_text = 'B.E., NIT Trichy, 2018' WHERE user_id = ?", (uid,))
    conn.commit()
    assert client.get("/api/profile/suggest-colleges").json()["colleges"] == ["NIT Trichy"]
