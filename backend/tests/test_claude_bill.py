"""Claude's real bill next to our own figure; the factor that scales coin costs."""
from datetime import datetime, timedelta

from agent import claude_bill, coins, db


def test_bill_factor(monkeypatch):
    conn = db.connect()
    uid = conn.execute("INSERT INTO users (email, name, password_hash, created_at) VALUES ('bill@x.com', 'b', 'x', ?) "
                       "RETURNING id", (datetime.now().isoformat(),)).fetchone()[0]
    two_days_ago = (datetime.now() - timedelta(days=2)).replace(hour=12)
    conn.execute("INSERT INTO usage (user_id, kind, billing, provider, cost_usd, created_at) VALUES (?, 'resume', "
                 "'platform', 'claude', 1.0, ?)", (uid, two_days_ago.isoformat(timespec="seconds")))
    conn.commit()
    day = two_days_ago.strftime("%Y-%m-%d")  # noon local is the same date in UTC for India

    assert claude_bill.refresh(conn, None) == {"connected": False}

    monkeypatch.setattr(claude_bill, "_fetch_real", lambda key, since, until: {day: 1.25})
    out = claude_bill.refresh(conn, "sk-ant-admin-test", force=True)
    assert out["error"] is None and out["factor"] == 1.25
    assert claude_bill.factor(conn) == 1.25

    row = next(r for r in coins.economics(conn, factor=claude_bill.factor(conn))["rows"] if r["kind"] == "resume")
    plain = next(r for r in coins.economics(conn)["rows"] if r["kind"] == "resume")
    assert abs(row["avg_cost_inr"] - plain["avg_cost_inr"] * 1.25) < 0.01

    def boom(*a):
        raise RuntimeError("401 invalid admin key")
    monkeypatch.setattr(claude_bill, "_fetch_real", boom)
    assert "invalid admin key" in claude_bill.refresh(conn, "sk-ant-admin-test", force=True)["error"]
