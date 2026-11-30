"""All file locations, relative to the backend/ folder (works from any cwd)."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
# APPLYALTER_DATA_DIR (or the older JOBPILOT_DATA_DIR) lets a deployment or a test run keep the database elsewhere.
DATA_DIR = Path(os.getenv("APPLYALTER_DATA_DIR") or os.getenv("JOBPILOT_DATA_DIR") or BASE_DIR / "data")


def _is_temporary(path: Path) -> bool:
    """A folder the host may wipe on restart (/tmp, /var/tmp, the system temp folder)."""
    import tempfile

    p = path.resolve()
    temps = {Path("/tmp").resolve(), Path("/var/tmp").resolve(), Path(tempfile.gettempdir()).resolve()}
    return any(p == t or t in p.parents for t in temps)


def storage_problems(database_url: str, app_secret: str) -> list[str]:
    """What would be lost when the server restarts with these settings. Empty when nothing would be.

    The database is always Postgres (DATABASE_URL). Render's free plan keeps the data folder in /tmp (render.yaml),
    which is fine only because APP_SECRET comes from the host: a generated secret.key there would change on every
    restart (everyone logged out, saved keys unreadable)."""
    problems = []
    if not database_url:
        problems.append("DATABASE_URL is not set: ApplyAlter keeps its data in Postgres")
    if not _is_temporary(DATA_DIR):
        return problems
    if not app_secret:
        problems.append(f"the server secret would be in {DATA_DIR / 'secret.key'} and change on restart (everyone "
                        "logged out, saved keys unreadable): set APP_SECRET")
    return problems
