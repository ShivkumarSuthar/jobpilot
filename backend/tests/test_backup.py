"""Backups: made outside data/, include the secret, survive a deleted data folder, restore works."""
import shutil

from agent import account, backup, db, security


def setup(tmp_path, monkeypatch):
    data = tmp_path / "data"
    monkeypatch.setattr(db, "DB_PATH", data / "app.db")
    monkeypatch.setattr(backup, "DATA_DIR", data)
    monkeypatch.setattr(backup, "BACKUP_DIR", tmp_path / "backups")
    monkeypatch.setattr(security, "SECRET_FILE", data / "secret.key")
    monkeypatch.setattr(security, "DATA_DIR", data)
    monkeypatch.setattr("agent.account.BASE_DIR", tmp_path)
    monkeypatch.setenv("JOBPILOT_BACKUP", "on")
    return data


def test_backup_and_restore_after_data_loss(tmp_path, monkeypatch):
    data = setup(tmp_path, monkeypatch)
    conn = db.connect()
    uid = account.signup(conn, "me@x.com", "Me", "password123")
    account.set_key(conn, uid, "gemini_key", "AIzaSECRET")
    conn.close()

    b = backup.make_backup("test")
    assert (b / "app.db").exists() and (b / "secret.key").exists()

    shutil.rmtree(data)                          # what happened on 26 Nov
    backup.restore(b.name)
    conn = db.connect()
    ctx = account.context(conn, db.user_by_email(conn, "me@x.com")["id"])
    assert ctx.gemini_key == "AIzaSECRET"        # secret restored too, so the key still decrypts


def test_auto_backup_once_a_day(tmp_path, monkeypatch):
    setup(tmp_path, monkeypatch)
    db.connect().close()
    assert backup.auto_backup("startup") is not None
    assert backup.auto_backup("startup") is None  # recent backup exists


def test_keeps_only_newest(tmp_path, monkeypatch):
    setup(tmp_path, monkeypatch)
    monkeypatch.setattr(backup, "KEEP", 2)
    db.connect().close()
    for i in range(4):
        (tmp_path / "backups" / f"backup-2026010{i}-000000-x").mkdir(parents=True)
    backup.make_backup("new")
    assert len(backup.list_backups()) == 2


def test_no_database_no_backup(tmp_path, monkeypatch):
    setup(tmp_path, monkeypatch)
    assert backup.make_backup() is None
