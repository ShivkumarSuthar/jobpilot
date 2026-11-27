"""Back up the database: a consistent copy even while the app is running (SQLite's online backup API).

    python -m agent.backup                    # -> backend/data/backups/app-YYYYmmdd-HHMMSS.db
    python -m agent.backup --dest /mnt/backup --keep 14

Run it once a day (cron example in README). Copies older than --keep days are deleted.

IMPORTANT: saved API keys inside the database are encrypted with APP_SECRET (or data/secret.key).
A backup is only useful together with that secret, so keep the secret somewhere safe too, but NOT in the
same place as the backups (whoever has both can read the keys).
"""
from __future__ import annotations

import argparse
import sqlite3
import sys
from datetime import datetime, timedelta
from pathlib import Path

from . import db

PREFIX = "app-"


def backup(dest: Path, keep_days: int) -> Path:
    if not db.DB_PATH.exists():
        raise SystemExit(f"No database at {db.DB_PATH}")
    dest.mkdir(parents=True, exist_ok=True)
    out = dest / f"{PREFIX}{datetime.now():%Y%m%d-%H%M%S}.db"
    tmp = out.with_suffix(".tmp")
    src = sqlite3.connect(f"file:{db.DB_PATH}?mode=ro", uri=True)
    dst = sqlite3.connect(tmp)
    try:
        src.backup(dst)
        ok = dst.execute("PRAGMA integrity_check").fetchone()[0]
    finally:
        dst.close()
        src.close()
    if ok != "ok":
        tmp.unlink(missing_ok=True)
        raise SystemExit(f"Backup failed the integrity check: {ok}")
    tmp.replace(out)  # only a complete, checked file gets the final name
    out.chmod(0o600)  # it holds personal data

    cutoff = datetime.now() - timedelta(days=keep_days)
    for old in dest.glob(f"{PREFIX}*.db"):
        try:
            stamp = datetime.strptime(old.stem[len(PREFIX):], "%Y%m%d-%H%M%S")
        except ValueError:
            continue  # not one of ours
        if stamp < cutoff and old != out:
            old.unlink()
    return out


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--dest", type=Path, default=db.DB_PATH.parent / "backups", help="folder for backups")
    p.add_argument("--keep", type=int, default=14, help="delete backups older than this many days")
    args = p.parse_args(argv)
    out = backup(args.dest, max(1, args.keep))
    print(f"Backup written: {out} ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main(sys.argv[1:])
