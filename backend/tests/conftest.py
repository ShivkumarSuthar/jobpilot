"""Keep tests away from the real database and secret: point the app at a temp data dir
before any agent module is imported."""
import os
import tempfile

import pytest

os.environ["JOBPILOT_DATA_DIR"] = tempfile.mkdtemp(prefix="jobpilot-test-")
os.environ["JOBPILOT_SCHEDULER"] = "off"
os.environ["JOBPILOT_BACKUP"] = "off"
for _var in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "APP_URL", "ADMIN_EMAIL"):
    os.environ.pop(_var, None)

# Platform keys from the developer's shell must not leak into tests.
for _var in list(os.environ):
    if _var.startswith("PLATFORM_"):
        del os.environ[_var]


@pytest.fixture(autouse=True)
def _fresh_limits_and_open_signup(monkeypatch):
    """Rate limiters are module-level; reset them per test. Most tests create several users,
    so signup is open here (the real default is closed; test_personal.py covers that)."""
    from agent import api, platform_settings

    for name in ("LIMITER", "EMAIL_LIMITER", "SIGNUP_LIMITER"):
        lim = getattr(api, name, None)
        if lim is not None:
            lim.fails.clear()
    monkeypatch.setitem(platform_settings.DEFAULTS, "signup_open", True)
    yield
