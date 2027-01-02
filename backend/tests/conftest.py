"""Keep tests away from the real database and secret: point the app at a temp data dir and a Postgres test
database before any agent module is imported.

Tests run on Postgres, like production. The test database is emptied for each test, so never point this at a
database that holds data: by default the one `npm run db` starts (docker-compose.dev.yml), else
APPLYALTER_TEST_DATABASE_URL."""
import os
import tempfile

os.environ["APPLYALTER_DATA_DIR"] = tempfile.mkdtemp(prefix="applyalter-test-")
os.environ["APPLYALTER_SCHEDULER"] = "off"
os.environ["APPLYALTER_TESTING"] = "1"
os.environ["BCRYPT_ROUNDS"] = "4"  # bcrypt at 12 rounds was over half the suite's time (hundreds of sign-ups)
os.environ["GEOIP_AUTO_DOWNLOAD"] = "off"  # no 130 MB download; tests fake geo.lookup
os.environ.pop("GEOIP_DB", None)
# Never the real database from backend/.env*: always the test database.
DEFAULT_TEST_DATABASE_URL = "postgresql://applyalter:applyalter@localhost:5433/applyalter_test"
os.environ["DATABASE_URL"] = os.environ.get("APPLYALTER_TEST_DATABASE_URL") or DEFAULT_TEST_DATABASE_URL
for _var in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "APP_URL", "ADMIN_EMAIL", "RESEND_API_KEY",
             "RESEND_FROM_EMAIL", "RESEND_FROM_NAME", "RESEND_WEBHOOK_SECRET", "BREVO_API_KEY", "BREVO_FROM_EMAIL", "BREVO_FROM_NAME",
             "SUPPORT_REPLY_TO", "MSG91_AUTH_KEY", "MSG91_TEMPLATE_ID", "MSG91_FLOW_URL", "MSG91_OTP_CHANNEL",
             "MSG91_WA_INTEGRATED_NUMBER", "MSG91_WA_TEMPLATE_NAME", "MSG91_WA_NAMESPACE", "MSG91_WA_LANG",
             "MSG91_WA_URL", "SMS_OTP_DEV",
             "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_AUTOFIX_TOKEN", "TRUSTED_IP_HEADER",
             "TRUSTED_IP_SECRET", "PROXY_HOPS", "SITE_REFRESH_SECRET"):
    os.environ.pop(_var, None)
# Nobody is admin automatically: tests name their owner/admin accounts here, like ADMIN_EMAILS on a server.
os.environ["ADMIN_EMAILS"] = "boss@x.com,admin@x.com,a@x.com"

# Platform keys from the developer's shell must not leak into tests.
for _var in list(os.environ):
    if _var.startswith("PLATFORM_"):
        del os.environ[_var]

# ...nor from backend/.env*, which agent.__init__ loads on import. load_dotenv never overrides a variable that
# already exists, so pin every key-like name found there to "" (the app treats "" as "not set").
_backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for _env_name in (".env", ".env.development", ".env.production"):
    _env_file = os.path.join(_backend_dir, _env_name)
    if os.path.exists(_env_file):
        with open(_env_file, encoding="utf-8") as _f:
            for _line in _f:
                _name = _line.split("=", 1)[0].strip().removeprefix("export ").strip()
                if _name.startswith(("PLATFORM_", "SMTP_", "RESEND_", "BREVO_", "MSG91_", "SMS_OTP_",
                                      "GOOGLE_CLIENT_", "GITHUB_CLIENT_", "LINKEDIN_CLIENT_", "GITHUB_AUTOFIX_")) or _name in ("APP_URL", "SUPPORT_REPLY_TO", "SITE_REFRESH_SECRET"):
                    os.environ[_name] = ""


import pytest  # noqa: E402

from agent import db as _db  # noqa: E402



def pytest_sessionstart(session):
    """Say clearly when the test database isn't there, instead of failing every test."""
    import psycopg

    try:
        psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=5).close()
    except psycopg.Error as e:
        pytest.exit(f"Can't reach the test database ({e.__class__.__name__}). Start it with `npm run db` "
                    "(docker-compose.dev.yml), or set APPLYALTER_TEST_DATABASE_URL to an empty Postgres database.",
                    returncode=3)


@pytest.fixture()
def old_database():
    """Build an old-style database by hand, before the app's first connect upgrades it (migration tests).
    old_database("CREATE TABLE users (...); INSERT INTO users ...")"""
    from agent import pg

    def make(sql: str) -> None:
        _db.start_empty()
        conn = pg.connect(os.environ["DATABASE_URL"])
        try:
            conn.executescript(pg.schema_sql(sql))
            conn.commit()
        finally:
            conn.close()

    return make


@pytest.fixture(autouse=True)
def _own_database(request):
    """Every test gets its own empty database: emptied at the test's first connect (tests that never touch the
    database cost nothing)."""
    _db.TEST_SCOPE = request.node.nodeid
    yield
    _db.TEST_SCOPE = None


@pytest.fixture(autouse=True)
def _clear_rate_limits():
    """Rate limiters are process-wide; start every test with a clean slate."""
    from agent import api

    for lim in (api.LIMITER, api.IP_LIMITER, api.EMAIL_LIMITER, api.SIGNUP_LIMITER, api.REPORT_LIMITER,
                api.MFA_USER_LIMITER, api.MFA_DAY_LIMITER, api.RESUME_UPLOAD_LIMITER,
                api.RESUME_SAVE_LIMITER, api.SEED_LIMITER, api.PHONE_IP_LIMITER, api.PHONE_CODE_LIMITER,
                api.EMAIL_CHANGE_LIMITER, api.EMAIL_CHECK_LIMITER):
        lim.fails.clear()
    from agent import market

    market.clear_caches()  # the in-memory pool copy and saved scores belong to the previous test's database
    from agent import memo

    memo.clear_all()
    from agent.admin import users as admin_users

    admin_users.clear_stage_cache()  # the Users list's stage counts belong to the previous test's database
    yield


def pytest_configure(config):
    config.addinivalue_line("markers", "blank_new_user: a new account starts with an empty search, as in the app")


@pytest.fixture(autouse=True)
def _example_search(request, monkeypatch):
    """Most tests need a user who can run a search right away, so they keep the template's example search.
    The real app starts new users with an empty one: tests of that are marked blank_new_user."""
    if request.node.get_closest_marker("blank_new_user"):
        return
    from agent import account

    monkeypatch.setattr(account, "blank_template_search", lambda cfg: cfg)


@pytest.fixture(autouse=True)
def _no_dns(monkeypatch):
    """Sign-up asks DNS whether the email's domain exists; tests never touch the network."""
    from agent import email_check

    email_check._cache.clear()
    monkeypatch.setattr(email_check, "_lookup", lambda domain: False)


@pytest.fixture(autouse=True)
def _no_catalog_sweep_in_daily_pass(monkeypatch):
    """The daily pass reads the company catalog over the network first; tests never touch the network
    (tests/test_catalog.py calls catalog.sweep() itself, with fake readers)."""
    from agent import catalog

    monkeypatch.setattr(catalog, "AUTO_SWEEP", False)
