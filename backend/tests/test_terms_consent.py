"""The record of who agreed to the Terms and Privacy Policy, when and to which version."""
from __future__ import annotations

import re
from pathlib import Path

from fastapi.testclient import TestClient

from agent import account, api, db
from test_oauth import app_env, callback, fake_provider, setup_provider, start  # noqa: F401 (app_env is a fixture)

APP = Path(__file__).resolve().parents[2] / "frontend" / "src" / "app"


def _rows(uid):
    return [dict(r) for r in db.connect().execute("SELECT * FROM terms_consents WHERE user_id = ? ORDER BY id", (uid,))]


def _signup(c, email, **more):
    return c.post("/api/auth/signup", json={"name": "N", "email": email, "password": "password123", **more})


def test_ticked_box_is_recorded_with_the_versions(app_env):  # noqa: F811
    c = TestClient(api.app)
    me = _signup(c, "a@x.com", terms=True).json()
    [row] = _rows(me["id"])
    assert row["source"] == "signup" and row["created_at"]
    assert (row["terms_version"], row["privacy_version"]) == (account.TERMS_VERSION, account.PRIVACY_VERSION)
    assert account.export_data(db.connect(), me["id"])["terms_consents"][0]["source"] == "signup"


def test_unticked_is_refused_and_an_old_extension_records_nothing(app_env):  # noqa: F811
    c = TestClient(api.app)
    assert _signup(c, "b@x.com", terms=False).status_code == 400
    assert db.user_by_email(db.connect(), "b@x.com") is None
    me = _signup(c, "c@x.com").json()
    assert _rows(me["id"]) == []


def test_google_records_once_for_a_new_account_only(app_env, monkeypatch):  # noqa: F811
    setup_provider("google")
    fake_provider(monkeypatch, userinfo={"email": "g@x.com", "email_verified": True, "name": "G"})
    for _ in range(2):  # the second time is a login
        c = TestClient(api.app)
        callback(c, start(c)["state"][0])
    rows = _rows(db.user_by_email(db.connect(), "g@x.com")["id"])
    assert [r["source"] for r in rows] == ["google"]


def test_versions_match_the_pages():
    for page, version in (("terms", account.TERMS_VERSION), ("privacy", account.PRIVACY_VERSION)):
        text = (APP / page / "page.tsx").read_text(encoding="utf-8")
        assert re.search(r'updated="([^"]+)"', text).group(1) == version
