"""Brand colour variant chosen in Admin: validated, sent to the website (public bootstrap) and the extension (/me)."""
import pytest
from fastapi.testclient import TestClient

from agent import api, cms_seo, db, platform_settings, security


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(security, "SECRET_FILE", tmp_path / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", tmp_path)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    c = TestClient(api.app)
    assert c.post("/api/auth/signup", json={"name": "U", "email": "palette@x.com", "password": "password123"}).status_code == 200
    return c


def test_default_is_empty_and_values_are_checked():
    conn = db.connect()
    assert platform_settings.settings(conn)["brand_palette"] == ""
    assert platform_settings.save_settings(conn, {"brand_palette": " Forest "})["brand_palette"] == "forest"
    with pytest.raises(platform_settings.SettingsError, match="brand_palette"):
        platform_settings.save_settings(conn, {"brand_palette": "neon"})
    platform_settings.save_settings(conn, {"brand_palette": ""})


def test_website_and_extension_get_the_variant(client):
    conn = db.connect()
    platform_settings.save_settings(conn, {"brand_palette": "riso"})
    cms_seo.reset_cache()
    assert client.get("/api/public/seo/bootstrap").json()["global"]["brand_palette"] == "riso"
    assert client.get("/api/auth/me").json()["brand_palette"] == "riso"
    platform_settings.save_settings(conn, {"brand_palette": ""})
    cms_seo.reset_cache()
    assert client.get("/api/auth/me").json()["brand_palette"] == ""
