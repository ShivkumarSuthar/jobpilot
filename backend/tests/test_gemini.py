"""Gemini provider tests with a fake client: no network, no real key."""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from google.genai import errors

from agent import api, db, gemini, providers, security
from agent.llm import LLMError

AVAILABLE = [
    "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro",
    "gemini-3-flash-preview", "gemini-3.5-flash-lite", "gemini-3.6-flash",
    "gemini-3.6-flash-image", "gemini-3.6-flash-tts",
]


def test_pick_model_prefers_newest_stable():
    assert gemini.pick_model(AVAILABLE, "scoring") == "gemini-3.5-flash-lite"
    assert gemini.pick_model(AVAILABLE, "writing") == "gemini-3.6-flash"


def test_pick_model_falls_back():
    assert gemini.pick_model(["gemini-2.5-flash"], "scoring") == "gemini-2.5-flash"
    assert gemini.pick_model([], "writing") is None


def fake_response(text, finish="STOP"):
    return SimpleNamespace(
        text=text,
        candidates=[SimpleNamespace(finish_reason=SimpleNamespace(name=finish))],
        usage_metadata=SimpleNamespace(prompt_token_count=100, candidates_token_count=20, thoughts_token_count=5),
    )


@pytest.fixture()
def fast(monkeypatch):
    monkeypatch.setattr(gemini, "MIN_SECONDS_BETWEEN_CALLS", 0)
    monkeypatch.setattr(gemini, "RATE_LIMIT_WAIT", 0)


def make_client(monkeypatch, responses):
    calls = []

    def generate_content(model, contents, config):
        calls.append({"model": model, "config": config})
        r = responses.pop(0)
        if isinstance(r, Exception):
            raise r
        return r

    g = gemini.Gemini("fake-key")
    g.client = SimpleNamespace(models=SimpleNamespace(generate_content=generate_content))
    return g, calls


def test_ask_json_and_free_cost(monkeypatch, fast):
    g, calls = make_client(monkeypatch, [fake_response('{"score": 80}')])
    out = g.ask(model="gemini-3.5-flash-lite", system="s", user="u", schema={"type": "object"})
    assert out == {"score": 80}
    assert calls[0]["config"].response_mime_type == "application/json"
    assert g.cost.usd == 0 and g.cost.calls == 1 and g.cost.output_tokens == 25
    assert "free tier" in g.cost.summary()


def test_ask_retries_on_rate_limit(monkeypatch, fast):
    limited = errors.ClientError(429, {"error": {"message": "quota", "status": "RESOURCE_EXHAUSTED"}})
    g, calls = make_client(monkeypatch, [limited, fake_response("hello")])
    assert g.ask(model="m", system="s", user="u") == "hello"
    assert len(calls) == 2


def test_ask_gives_up_with_clear_message(monkeypatch, fast):
    limited = errors.ClientError(429, {"error": {"message": "quota", "status": "RESOURCE_EXHAUSTED"}})
    g, _ = make_client(monkeypatch, [limited, limited, limited])
    with pytest.raises(LLMError, match="free limit reached"):
        g.ask(model="m", system="s", user="u")


def test_ask_truncated(monkeypatch, fast):
    g, _ = make_client(monkeypatch, [fake_response("partial", finish="MAX_TOKENS")])
    with pytest.raises(LLMError, match="cut off"):
        g.ask(model="m", system="s", user="u")


def test_no_key():
    with pytest.raises(LLMError, match="Gemini API key"):
        gemini.Gemini(None)


# ------------------------------------------------------------------ API
@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    providers._gemini_models.clear()
    api.LIMITER.fails.clear()
    c = TestClient(api.app)
    c.post("/api/auth/signup", json={"name": "T", "email": "g@x.com", "password": "password123"})
    return c


def test_new_users_default_to_gemini(client):
    assert client.get("/api/config").json()["ai"]["provider"] == "gemini"
    stats = client.get("/api/stats").json()
    assert stats["ai_provider"] == "gemini" and stats["ai_key_set"] is False


def test_save_gemini_key_and_list_models(client, monkeypatch):
    monkeypatch.setattr(gemini, "list_models", lambda key: AVAILABLE)
    r = client.put("/api/keys", json={"gemini_key": "AIzaSyFAKEFAKEFAKE1234"})
    assert r.status_code == 200 and r.json()["gemini"]["set"]
    assert "AIzaSyFAKEFAKEFAKE1234" not in r.text
    assert client.get("/api/stats").json()["ai_key_set"] is True
    m = client.get("/api/models/gemini").json()
    assert m["auto_scoring"] == "gemini-3.5-flash-lite" and m["auto_writing"] == "gemini-3.6-flash"


def test_bad_gemini_key_rejected(client, monkeypatch):
    def bad(key):
        raise LLMError("This Gemini API key is not valid.")

    monkeypatch.setattr(gemini, "list_models", bad)
    r = client.put("/api/keys", json={"gemini_key": "wrong"})
    assert r.status_code == 400 and "not valid" in r.json()["detail"]


def test_migration_adds_gemini_column(tmp_path, monkeypatch):
    import sqlite3

    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.execute("CREATE TABLE user_settings (user_id INTEGER PRIMARY KEY, config_json TEXT NOT NULL)")
    old.commit()
    old.close()
    monkeypatch.setattr(db, "DB_PATH", path)
    cols = {r[1] for r in db.connect().execute("PRAGMA table_info(user_settings)")}
    assert "gemini_key" in cols
