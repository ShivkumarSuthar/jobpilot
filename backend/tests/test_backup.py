"""Database backup with pg_dump: a checked dump that restores, old copies pruned, foreign files untouched, and the
password never on the command line."""
import os
from pathlib import Path
import shutil
import subprocess

import pytest

from agent import backup, db

needs_tools = pytest.mark.skipif(not (shutil.which("pg_dump") and shutil.which("pg_restore")),
                                 reason="PostgreSQL client tools (pg_dump, pg_restore) not installed")


@needs_tools
def test_backup_restores_and_old_copies_are_pruned(tmp_path):
    conn = db.connect()
    db.create_user(conn, "a@x.com", "A", "hash", {})  # the app keeps its connection open, like in production
    dest = tmp_path / "bk"
    dest.mkdir()
    (dest / "app-20200101-000000.dump").write_text("old")
    (dest / "notes.txt").write_text("mine")

    out = backup.backup(dest, keep_days=14)
    assert out.exists() and out.suffix == ".dump"
    if os.name != "nt":  # Windows has no Unix permission bits; the server (Linux, Docker) does
        assert oct(out.stat().st_mode)[-3:] == "600"
    assert not (dest / "app-20200101-000000.dump").exists()  # older than 14 days: removed
    assert (dest / "notes.txt").exists()                       # not ours: kept
    assert not list(dest.glob("*.tmp"))

    # It really restores: into an empty database, the user is there.
    db.start_empty()
    env = {**os.environ, **backup.libpq_env(db.DATABASE_URL)}
    r = subprocess.run(["pg_restore", "--no-owner", "--dbname", env["PGDATABASE"], str(out)], env=env,
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    db.reset_ready()
    assert db.connect().execute("SELECT email FROM users").fetchone()[0] == "a@x.com"


def test_password_is_passed_in_the_environment():
    env = backup.libpq_env("postgresql://app:s%40cret@db.example.com:6543/applyalter?sslmode=require&channel_binding=require")
    assert env == {"PGHOST": "db.example.com", "PGPORT": "6543", "PGDATABASE": "applyalter", "PGUSER": "app",
                   "PGPASSWORD": "s@cret", "PGSSLMODE": "require", "PGCHANNELBINDING": "require"}
    with pytest.raises(SystemExit):
        backup.libpq_env("mysql://x@y/z")


def test_failed_dump_leaves_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr(backup, "_tool", lambda name: "pg_dump")

    def fake_run(cmd, **kw):
        for arg in cmd:
            if str(arg).startswith("--file="):
                Path(str(arg).split("=", 1)[1]).write_bytes(b"partial")
        return backup.subprocess.CompletedProcess(cmd, 1, stdout="", stderr="dump failed")

    monkeypatch.setattr(backup.subprocess, "run", fake_run)
    with pytest.raises(SystemExit):
        backup.backup(tmp_path, keep_days=14)
    assert not list(tmp_path.iterdir())
