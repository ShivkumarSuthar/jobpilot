"""Back up the database: a pg_dump of the Postgres database (DATABASE_URL), checked before it is kept.

    python -m agent.backup                    # -> backend/data/backups/app-YYYYmmdd-HHMMSS.dump
    python -m agent.backup --dest /mnt/backup --keep 14

Needs the PostgreSQL client tools (pg_dump, pg_restore) of the server's major version or newer. Copies older than
--keep days are deleted. Restore: pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" app-....dump

The password never goes on the command line (other users of the machine could read it there): the connection
details are passed to pg_dump in environment variables.

IMPORTANT: saved API keys inside the database are encrypted with APP_SECRET (or data/secret.key).
A backup is only useful together with that secret, so keep the secret somewhere safe too, but NOT in the
same place as the backups (whoever has both can read the keys).
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from . import db
from .paths import DATA_DIR

PREFIX = "app-"


def _tool(name: str) -> str:
    path = shutil.which(name)
    if not path:
        raise SystemExit(f"{name} not found. Install the PostgreSQL client tools (the server's major version or newer).")
    return path


def libpq_env(url: str) -> dict[str, str]:
    """postgresql://user:pass@host:port/db?sslmode=require -> PGUSER, PGPASSWORD, PGHOST, PGPORT, PGDATABASE..."""
    u = urlparse(url)
    if u.scheme not in ("postgres", "postgresql"):
        raise SystemExit("DATABASE_URL must start with postgresql://")
    env = {"PGHOST": u.hostname or "", "PGPORT": str(u.port or 5432), "PGDATABASE": unquote(u.path.lstrip("/")),
           "PGUSER": unquote(u.username or ""), "PGPASSWORD": unquote(u.password or "")}
    names = {"sslmode": "PGSSLMODE", "sslrootcert": "PGSSLROOTCERT", "channel_binding": "PGCHANNELBINDING",
             "options": "PGOPTIONS", "connect_timeout": "PGCONNECT_TIMEOUT"}
    for k, v in parse_qs(u.query).items():
        if k in names:
            env[names[k]] = v[-1]
    return {k: v for k, v in env.items() if v}


def backup(dest: Path, keep_days: int) -> Path:
    if not db.DATABASE_URL:
        raise SystemExit(db.NO_DATABASE_MSG)
    dest.mkdir(parents=True, exist_ok=True)
    out = dest / f"{PREFIX}{datetime.now():%Y%m%d-%H%M%S}.dump"
    tmp = out.with_suffix(".tmp")
    env = {**os.environ, **libpq_env(db.DATABASE_URL)}
    env.pop("DATABASE_URL", None)
    dump = subprocess.run([_tool("pg_dump"), "--format=custom", "--no-owner", "--no-privileges", f"--file={tmp}"],
                          env=env, capture_output=True, text=True)
    if dump.returncode != 0:
        tmp.unlink(missing_ok=True)
        raise SystemExit(f"pg_dump failed: {dump.stderr.strip()[:500]}")
    check = subprocess.run([_tool("pg_restore"), "--list", str(tmp)], capture_output=True, text=True)
    if check.returncode != 0 or "TABLE DATA" not in check.stdout:
        tmp.unlink(missing_ok=True)
        raise SystemExit(f"The backup didn't pass its check (pg_restore --list): {check.stderr.strip()[:300]}")
    tmp.replace(out)  # only a complete, checked file gets the final name
    out.chmod(0o600)  # it holds personal data

    cutoff = datetime.now() - timedelta(days=keep_days)
    for old in dest.iterdir():
        if not old.name.startswith(PREFIX) or old.suffix != ".dump":
            continue
        try:
            stamp = datetime.strptime(old.stem[len(PREFIX):], "%Y%m%d-%H%M%S")
        except ValueError:
            continue  # not one of ours
        if stamp < cutoff and old != out:
            old.unlink()
    return out


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--dest", type=Path, default=DATA_DIR / "backups", help="folder for backups")
    p.add_argument("--keep", type=int, default=14, help="delete backups older than this many days")
    args = p.parse_args(argv)
    out = backup(args.dest, max(1, args.keep))
    print(f"Backup written: {out} ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main(sys.argv[1:])
