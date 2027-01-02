"""Admin figures that used to be wrong: refunds and profit, deleted users' payments, who counts as active / paying,
internal source counters, the user drawer, and the server clock (India time)."""
import os
import time
from datetime import datetime

from agent import admin_api, billing, coins, db

from test_admin import buy, env, make_user, uid  # noqa: F401  (env is a fixture)


def month(d):
    return d["month"]


def test_refunds_counted_when_and_how_much_they_happened(env):
    make_user("r@x.com")
    conn = db.connect()
    buy(conn, "r@x.com", 500, "o_r", paise=19900)
    billing._refund(conn, "o_r", full=False, refunded_paise=5000)  # ₹50 back of ₹199
    m = month(env.get("/api/admin/revenue").json())
    fee = round(199 * admin_api.RAZORPAY_FEE, 2)
    assert m["sales"] == 199 and m["refunds"] == 50
    assert m["profit"] == round(199 - 50 - fee - m["ai_cost"] - m["expenses"], 2)  # the waterfall adds up
    row = conn.execute("SELECT status, refunded_paise, refunded_at FROM payments WHERE order_id = 'o_r'").fetchone()
    assert row["status"] == "partially_refunded" and row["refunded_paise"] == 5000 and row["refunded_at"]
    billing._refund(conn, "o_r", full=True)  # then the rest: the whole amount
    assert month(env.get("/api/admin/revenue").json())["refunds"] == 199


def test_deleting_a_user_keeps_their_payments(env):
    make_user("gone@x.com")
    conn = db.connect()
    buy(conn, "gone@x.com", 500, "o_gone", paise=49900)
    before = month(env.get("/api/admin/revenue").json())["sales"]
    r = env.request("DELETE", f"/api/admin/users/{uid('gone@x.com')}", json={"confirm_email": "gone@x.com"})
    assert r.status_code == 200, r.text
    assert month(env.get("/api/admin/revenue").json())["sales"] == before == 499
    pays = env.get("/api/admin/payments").json()["payments"]
    assert [(p["order_id"], p["email"], p["user_id"]) for p in pays] == [("o_gone", None, None)]


def test_overview_counts_people_not_admins_and_active_means_opened_the_app(env):
    make_user("seen@x.com")
    make_user("idle@x.com")
    conn = db.connect()
    conn.execute("UPDATE users SET last_seen_at = ? WHERE email = 'seen@x.com'", (db._now(),))
    conn.execute("UPDATE users SET last_seen_at = '2020-01-01T00:00:00', created_at = '2020-01-01T00:00:00' "
                 "WHERE email = 'idle@x.com'")
    conn.commit()
    o = env.get("/api/admin/overview").json()
    assert o["users"] == 2  # boss@x.com (the admin) isn't a user of the business
    assert o["active_today"] == 1  # seen@ opened the app today; nobody used AI


def test_paying_and_unused_bought_sparks(env):
    make_user("p@x.com")
    make_user("back@x.com")
    conn = db.connect()
    buy(conn, "p@x.com", 300, "o_p")
    buy(conn, "back@x.com", 300, "o_back")
    billing._refund(conn, "o_back", full=True)  # fully refunded: not paying any more
    coins.grant(conn, uid("p@x.com"), 50, "admin")  # a free gift isn't money owed
    paid = {u["email"] for u in env.get("/api/admin/users?status=paid").json()["users"]}
    assert paid == {"p@x.com"}
    r = env.get("/api/admin/revenue").json()
    assert r["coins_outstanding"] == 300  # only p@'s bought sparks (back@'s were taken back)
    assert r["month"]["new_payers"] <= r["month"]["payers"] == 1


def test_internal_counters_are_not_job_sources(env):
    conn = db.connect()
    db.record_source_usage(conn, "dedupe", jobs=40)
    db.record_source_usage(conn, "serper_discovery", calls=3)
    db.record_source_usage(conn, "greenhouse", calls=2, jobs=12)
    rows = {s["source"]: s for s in env.get("/api/admin/sources").json()["sources"]}
    assert "dedupe" not in rows
    assert rows["serper_discovery"]["jobs_source"] is False and rows["greenhouse"]["jobs_source"] is True


def test_user_drawer_figures(env):
    make_user("d@x.com")
    conn = db.connect()
    u = uid("d@x.com")
    now = db._now()
    for i, applied in enumerate([now, None, None]):
        conn.execute("INSERT INTO jobs (user_id, job_key, title, company, status, applied_at) VALUES (?,?,?,?,?,?)",
                     (u, f"k{i}", "Dev", "Co", "applied" if applied else "new", applied))
    conn.execute("INSERT INTO usage (user_id, kind, billing, created_at) VALUES (?, 'run', 'none', ?)", (u, now))
    conn.execute("INSERT INTO usage (user_id, kind, billing, cost_usd, created_at) VALUES (?, 'score', 'platform', 0.01, ?)",
                 (u, now))
    conn.commit()
    d = env.get(f"/api/admin/users/{u}").json()
    assert d["user"]["jobs"] == 3 and d["user"]["applied"] == 1
    assert [k["kind"] for k in d["ai_last_30_days"]] == ["score"]  # a search isn't AI use


def test_server_clock_is_india_time():
    assert not hasattr(time, "tzset") or os.environ["TZ"] == "Asia/Kolkata"  # Windows: the computer's own clock
    assert datetime.now().astimezone().utcoffset().total_seconds() == 5.5 * 3600

