"""Keep tests away from the real database and secret: point the app at a temp data dir
before any agent module is imported."""
import os
import tempfile

os.environ["APPLYALTER_DATA_DIR"] = tempfile.mkdtemp(prefix="applyalter-test-")
os.environ["APPLYALTER_SCHEDULER"] = "off"
# Never the real database from backend/.env. Set APPLYALTER_TEST_DATABASE_URL to run the tests on a Postgres
# test database (emptied before each test); without it they use throwaway SQLite files.
os.environ["DATABASE_URL"] = os.environ.get("APPLYALTER_TEST_DATABASE_URL", "")
PG_TESTS = bool(os.environ["DATABASE_URL"])
for _var in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "APP_URL", "ADMIN_EMAIL"):
    os.environ.pop(_var, None)
# Nobody is admin automatically: tests name their owner/admin accounts here, like ADMIN_EMAILS on a server.
os.environ["ADMIN_EMAILS"] = "boss@x.com,admin@x.com,a@x.com"

# Platform keys from the developer's shell must not leak into tests.
for _var in list(os.environ):
    if _var.startswith("PLATFORM_"):
        del os.environ[_var]

# ...nor from backend/.env, which agent.api loads on import. load_dotenv never overrides a variable that
# already exists, so pin every key-like name found there to "" (the app treats "" as "not set").
_env_file = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
if os.path.exists(_env_file):
    with open(_env_file, encoding="utf-8") as _f:
        for _line in _f:
            _name = _line.split("=", 1)[0].strip().removeprefix("export ").strip()
            if _name.startswith(("PLATFORM_", "SMTP_")) or _name == "APP_URL":
                os.environ[_name] = ""


import pytest  # noqa: E402

if PG_TESTS:
    from agent import db as _db

    _db.PG_RESET_PER_PATH = True


@pytest.fixture(autouse=True)
def _clear_rate_limits():
    """Rate limiters are process-wide; start every test with a clean slate."""
    from agent import api

    for lim in (api.LIMITER, api.IP_LIMITER, api.EMAIL_LIMITER, api.SIGNUP_LIMITER):
        lim.fails.clear()
    yield


def pytest_collection_modifyitems(config, items):
    """On Postgres, skip tests that build an old SQLite file by hand (upgrades of SQLite databases, backups)."""
    if not PG_TESTS:
        return
    import inspect

    skip = pytest.mark.skip(reason="SQLite-file test (upgrade/backup); not applicable to Postgres")
    for item in items:
        try:
            src = inspect.getsource(item.function)
        except (OSError, TypeError):
            continue
        if "sqlite3" in src or "executescript" in src or "reset_ready" in src or "backup" in item.nodeid:
            item.add_marker(skip)


def pytest_configure(config):
    config.addinivalue_line("markers", "blank_new_user: a new account starts with an empty search, as in the app")
    config.addinivalue_line("markers", "plan_gate: a new account must choose a plan before using the app, as in the app")


@pytest.fixture(autouse=True)
def _plan_already_chosen(request, monkeypatch):
    """Most tests use features right after signing up. The real app first asks every new user to choose a
    plan (account.gate): tests of that are marked plan_gate."""
    if request.node.get_closest_marker("plan_gate"):
        return
    from agent import account

    monkeypatch.setattr(account, "PLAN_GATE", False)


@pytest.fixture(autouse=True)
def _example_search(request, monkeypatch):
    """Most tests need a user who can run a search right away, so they keep the template's example search.
    The real app starts new users with an empty one: tests of that are marked blank_new_user."""
    if request.node.get_closest_marker("blank_new_user"):
        return
    from agent import account

    monkeypatch.setattr(account, "blank_template_search", lambda cfg: cfg)
