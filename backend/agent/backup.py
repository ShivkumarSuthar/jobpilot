"""Backups of the database and the secret key (without the secret, saved API keys can't be read).

Backups live in backend/backups/ - OUTSIDE backend/data/, so losing the data folder doesn't lose them.

  python -m agent.backup              make a backup now
  python -m agent.backup list         show backups
  python -m agent.backup restore NAME restore one (stop the server first)

The server also makes one automatically at start-up and once a day (JOBPILOT_BACKUP=off disables).
"""
from __future__ import annotations

import logging
import os
import shutil
import sqlite3
import sys
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path

from .paths import BASE_DIR, DATA_DIR

log = logging.getLogger(__name__)

BACKUP_DIR = Path(os.getenv("JOBPILOT_BACKUP_DIR") or BASE_DIR / "backups")
KEEP = 14                       # newest backups to keep
AUTO_EVERY = timedelta(hours=20)


def _db_path() -> Path:
    from . import db  # late import: tests patch db.DB_PATH

    return Path(db.DB_PATH)


def enabled() -> bool:
    return os.getenv("JOBPILOT_BACKUP", "on").lower() != "off"


def list_backups() -> list[Path]:
    if not BACKUP_DIR.exists():
        return []
    return sorted((p for p in BACKUP_DIR.iterdir() if p.is_dir() and p.name.startswith("backup-")), reverse=True)


def make_backup(reason: str = "manual") -> Path | None:
    """Consistent copy even while the server is running (SQLite online backup API)."""
    src = _db_path()
    if not src.exists():
        log.info("Backup skipped: no database yet")
        return None
    target = BACKUP_DIR / f"backup-{datetime.now():%Y%m%d-%H%M%S}-{reason}"
    target.mkdir(parents=True, exist_ok=True)
    # closing(): sqlite3's own "with" only commits; an open handle would lock the file on Windows.
    with closing(sqlite3.connect(src)) as live, closing(sqlite3.connect(target / src.name)) as copy:
        live.backup(copy)
    secret = DATA_DIR / "secret.key"
    if secret.exists():
        shutil.copy2(secret, target / "secret.key")
    for old in list_backups()[KEEP:]:
        shutil.rmtree(old, ignore_errors=True)
    log.info("Backup written to %s", target)
    return target


def auto_backup(reason: str) -> Path | None:
    """Back up if the newest backup is older than AUTO_EVERY. Never raises."""
    if not enabled():
        return None
    try:
        newest = list_backups()[:1]
        if newest and datetime.now() - datetime.fromtimestamp(newest[0].stat().st_mtime) < AUTO_EVERY:
            return None
        return make_backup(reason)
    except Exception:  # noqa: BLE001 - a failed backup must never stop the app
        log.exception("Automatic backup failed")
        return None


def restore(name: str) -> None:
    src = BACKUP_DIR / name
    db_file = src / _db_path().name
    if not db_file.exists():
        raise SystemExit(f"No backup named {name}. Run: python -m agent.backup list")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if _db_path().exists():
        make_backup("before-restore")  # never lose the current state by restoring
    shutil.copy2(db_file, _db_path())
    if (src / "secret.key").exists():
        shutil.copy2(src / "secret.key", DATA_DIR / "secret.key")
    print(f"Restored {name}. Start the server again.")


def main(argv: list[str]) -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if not argv:
        path = make_backup("manual")
        print(f"Backup saved: {path}" if path else "Nothing to back up yet (no database).")
    elif argv[0] == "list":
        backups = list_backups()
        print("\n".join(p.name for p in backups) if backups else "No backups yet.")
    elif argv[0] == "restore" and len(argv) == 2:
        restore(argv[1])
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
