"""Claude's real bill, from Anthropic's Usage and Cost Analytics API, next to what ApplyAlter worked out itself.

Our own per-call cost (usage.cost_usd) uses the real token counts Claude returns with each answer, priced from
llm.PRICES. The bill can still differ (price changes, discounts, calls made outside the app on the same
organization). This module fetches the real daily cost with an Admin API key (sk-ant-admin..., set by the admin)
and keeps the last result in settings, so pages read it without calling Anthropic each time.

`factor()` = real / ours over full days both sides have data for. The coin economics multiply their per-action
costs by it, so coin prices follow the real bill. Anthropic's report has no per-action split: that part stays
ours, scaled.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from . import db

SETTING = "claude_bill"
CACHE_MINUTES = 60          # the report lags 4-24 hours: fetching more often shows nothing new
MIN_OURS_USD = 0.50         # below this our own total is too small to compare
FACTOR_RANGE = (0.5, 3.0)   # outside this something else is going on (another app on the same organization)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _ours_by_day(conn, since: datetime) -> dict[str, float]:
    out: dict[str, float] = {}
    for r in conn.execute("SELECT substr(created_at, 1, 10) AS d, SUM(cost_usd) AS usd FROM usage "
                          "WHERE billing = 'platform' AND provider <> 'gemini' AND created_at >= ? "
                          "GROUP BY substr(created_at, 1, 10)",
                          (since.astimezone().replace(tzinfo=None).isoformat(timespec="seconds"),)):  # usage times are local
        out[r["d"]] = float(r["usd"] or 0)
    return out


def _fetch_real(admin_key: str, since: datetime, until: datetime) -> dict[str, float]:
    """USD per UTC day from Anthropic (amount is in cents, as a decimal string)."""
    import anthropic

    client = anthropic.Anthropic(api_key=admin_key)
    out: dict[str, float] = {}
    for item in client.beta.organization.analytics.cost.list(
            starting_at=since, ending_at=until, time_bucket_width="1d", limit=1000):
        day = item.starting_at.astimezone(timezone.utc).strftime("%Y-%m-%d")
        out[day] = out.get(day, 0.0) + float(item.cost.amount) / 100
    return out


def cached(conn) -> dict | None:
    v = db.get_setting(conn, SETTING)
    return v if isinstance(v, dict) else None


def refresh(conn, admin_key: str | None, days: int = 30, force: bool = False) -> dict:
    """The bill for the last `days` days (cached for CACHE_MINUTES). Never raises: errors go in `error`."""
    if not admin_key:
        return {"connected": False}
    old = cached(conn)
    if old and not force and old.get("fetched_at"):
        age = _now() - datetime.fromisoformat(old["fetched_at"])
        if age < timedelta(minutes=CACHE_MINUTES) and old.get("days_requested") == days:
            return old
    until = _now().replace(minute=0, second=0, microsecond=0)
    since = (until - timedelta(days=days)).replace(hour=0)
    try:
        real = _fetch_real(admin_key, since, until)
    except Exception as e:  # noqa: BLE001 - shown to the admin as is
        out = {**(old or {}), "connected": True, "error": f"Could not read the bill from Anthropic: {e}"[:300]}
        return out
    ours = _ours_by_day(conn, since)
    days_out = []
    for i in range(days + 1):
        d = (since + timedelta(days=i)).strftime("%Y-%m-%d")
        if d in real or d in ours:
            days_out.append({"date": d, "real_usd": round(real.get(d, 0.0), 4), "ours_usd": round(ours.get(d, 0.0), 4)})
    # compare only days Anthropic has finished reporting: up to yesterday, and only days it reported at all
    yesterday = (until - timedelta(days=1)).strftime("%Y-%m-%d")
    done = [x for x in days_out if x["date"] <= yesterday and x["date"] in real]
    real_sum = sum(x["real_usd"] for x in done)
    ours_sum = sum(x["ours_usd"] for x in done)
    fac = None
    if ours_sum >= MIN_OURS_USD and real_sum > 0:
        f = real_sum / ours_sum
        if FACTOR_RANGE[0] <= f <= FACTOR_RANGE[1]:
            fac = round(f, 3)
    out = {"connected": True, "error": None, "fetched_at": _now().isoformat(timespec="seconds"),
           "days_requested": days, "days": days_out,
           "real_total_usd": round(sum(real.values()), 4), "ours_total_usd": round(sum(ours.values()), 4),
           "compared_real_usd": round(real_sum, 4), "compared_ours_usd": round(ours_sum, 4), "factor": fac}
    db.set_setting(conn, SETTING, out)
    return out


def factor(conn) -> float | None:
    """real / ours from the last fetched bill, or None when it can't be trusted (or isn't connected)."""
    c = cached(conn)
    return c.get("factor") if c and c.get("connected") and not c.get("error") else None
