"""Database backup: consistent copy, old copies pruned, foreign files untouched."""
import os
import sqlite3

from agent import backup, db


def test_backup_and_retention(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "app.db")
    conn = db.connect()
    db.create_user(conn, "a@x.com", "A", "hash", {})  # app keeps its connection open, like in production
    dest = tmp_path / "bk"
    dest.mkdir()
    (dest / "app-20200101-000000.db").write_text("old")
    (dest / "notes.txt").write_text("mine")

    out = backup.backup(dest, keep_days=14)
    assert out.exists()
    if os.name != "nt":  # Windows has no Unix permission bits; the server (Linux, Docker) does
        assert oct(out.stat().st_mode)[-3:] == "600"
    copy = sqlite3.connect(out)
    assert copy.execute("SELECT email FROM users").fetchone()[0] == "a@x.com"
    copy.close()
    assert not (dest / "app-20200101-000000.db").exists()  # older than 14 days: removed
    assert (dest / "notes.txt").exists()                     # not ours: kept
    assert not list(dest.glob("*.tmp"))
    os.remove(out)
