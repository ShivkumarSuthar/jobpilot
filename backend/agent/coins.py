"""Coins: users pay for AI actions with coins instead of plans. The one place for these rules.

  Every AI action costs a few coins (RATES). The defaults are set for Claude Haiku 5.5 at roughly 2-3x the AI cost
  after GST and Razorpay's fee; the admin can change them (Admin -> Coins) without a deploy.
  Coins come in lots, each with its own expiry (like a mobile data pack: a top-up doesn't change the others):
    signup    SIGNUP_COINS free coins (100, about 14 full job applications), once, when the account may use AI
              (email confirmed); valid signup_days
    purchase  a coin pack bought through Razorpay (PACKS); valid purchase_days
    reward    REPORT_REWARD coins for reporting a problem the server really had; free coins, so valid signup_days
    admin     coins an admin gives (support, beta testers); never expire
    daily     daily_coins free coins a user claims once a day, Monday to Friday (India time), never at weekends;
              valid daily_days. Claiming streak_days weekdays in a row (a weekend doesn't break it) adds a
              daily_bonus lot of streak_bonus coins. See claim_daily().
  The admin sets signup_days and purchase_days (Admin -> Coins); 0 = never expire (the default). A lot that never
  expires has expires_at = NEVER. A changed setting applies to coins given from then on.
  Spending takes from the lot that expires first. A failed AI call gives its coins back (refund()).
  Searches, saved results, the tracker and everything without AI cost nothing. Admins pay like users (so the
  numbers are real); an admin who runs out gives themself coins in Admin -> Users.

  Money: a pack's price includes GST when the operator charges GST. Packs are NOT refundable (refund policy page,
  since Dec 2026); money goes back only for a payment that went wrong (taken without coins, or charged twice), which
  an admin records (revoke_order). refundable() and REFUND_HOURS / REFUND_MAX_USE are the old rule, no longer shown.
"""
from __future__ import annotations

import json
import math
import threading
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from . import db

# The name users see for coins (UI, emails, messages). Code, API paths and the database keep "coins".
UNIT = "sparks"
UNIT_ONE = "spark"
UNIT_TITLE = "Sparks"


def unit(n: int) -> str:
    """'1 spark', '450 sparks'."""
    return f"{n:,} {UNIT_ONE if n == 1 else UNIT}"


# ------------------------------------------------------------------ defaults (admin-editable, see config())
DEFAULT_RATES: dict[str, int] = {
    "score": 1,            # AI match score for one job
    "email": 1,            # email to the recruiter
    "linkedin_note": 1,    # LinkedIn connection note
    "social_post": 1,      # "open to work" posts
    "form_answer": 1,      # one AI-written answer to a question on a job application form (per question)
    "resume_bullet": 1,    # rewrite one bullet point inside Resume Builder
    "resume_summary": 1,   # write a resume summary inside Resume Builder
    "resume_import": 1,    # AI-structured import of a messy uploaded PDF into Resume Builder
    "cover_letter": 2,
    "resume_review": 2,    # AI review of the base resume
    "resume": 3,           # resume tailored to one job
    "resume_update": 1,    # an earlier tailored resume adapted to a similar job (one small AI pass)
    "kit": 3,              # application kit (resume points + cover letter + message in one call)
    "interview_prep": 3,   # interview prep pack
    "people": 3,           # recruiter / hiring-manager search for one company (saved results are free)
    "warm": 3,             # alumni / ex-colleague search for one company (saved results are free)
    "profile_rewrite": 1,  # AI headline + summary for one job-portal profile (the audit itself is free)
    "email_find": 1,       # one verified work email (only charged when a verified email is found; saved ones are free)
    "mock_interview": 8,   # one mock interview (up to MAX_MOCK_TURNS answers)
}
LABELS: dict[str, str] = {
    "score": "AI match score", "email": "Recruiter email", "linkedin_note": "LinkedIn note",
    "social_post": "Open-to-work post", "form_answer": "Application answer",
    "resume_bullet": "Builder: rewrite bullet", "resume_summary": "Builder: write summary",
    "resume_import": "Builder: AI resume import", "cover_letter": "Cover letter", "resume_review": "Resume review",
    "resume": "Tailored resume", "resume_update": "Resume reused and updated", "kit": "Application kit", "interview_prep": "Interview prep",
    "people": "Recruiter search", "warm": "Alumni & ex-colleague search", "email_find": "Verified email",
    "profile_rewrite": "Portal profile rewrite",
    "mock_interview": "Mock interview",
    "signup": "Welcome sparks", "purchase": "Sparks bought", "admin": "Sparks from ApplyAlter",
    "admin_deduct": "Sparks adjusted by ApplyAlter",
    "refund": "Returned (AI call failed)", "revoked": "Purchase refunded",
    "reward": "Thanks for reporting a problem",
    "referral": "Invite bonus",
    "daily": "Daily sparks",
    "daily_bonus": "Streak bonus",
    "owed": "Owed: AI cost more than your sparks",
    "owed_repaid": "Paid back from daily sparks",
}

REPORT_REWARD = 10       # bonus coins for reporting a problem the server really had (see api.report_problem)
REPORT_WINDOW_MIN = 30   # the problem must have been recorded for this user within this many minutes


def give_report_reward(conn, uid: int, now: datetime | None = None) -> int:
    """REPORT_REWARD coins for reporting a problem, when the server itself recorded an error for this user in the
    last REPORT_WINDOW_MIN minutes (so a made-up report earns nothing), at most once a day. Coins given (or 0)."""
    now = _now(now)
    with _lock(uid):
        if conn.execute("SELECT 1 FROM coin_lots WHERE user_id = ? AND source = 'reward' AND created_at > ? LIMIT 1",
                        (uid, _iso(now - timedelta(days=1)))).fetchone():
            return 0
        # app_errors.last_at is local time (errors.py); browser crashes can be posted by anyone, so they don't count
        since = (datetime.now() - timedelta(minutes=REPORT_WINDOW_MIN)).isoformat(timespec="seconds")
        if not conn.execute("SELECT 1 FROM app_errors WHERE last_user = ? AND last_at >= ? "
                            "AND source NOT IN ('browser', 'report') LIMIT 1", (uid, since)).fetchone():
            return 0
        grant(conn, uid, REPORT_REWARD, "reward", days=config(conn)["signup_days"], note=LABELS["reward"],
              now=now)  # same lock
    return REPORT_REWARD


@dataclass(frozen=True)
class Pack:
    code: str
    name: str
    price_inr: int
    coins: int


DEFAULT_PACKS: dict[str, Pack] = {
    "c99": Pack("c99", "Starter", 99, 450),
    "c199": Pack("c199", "Popular", 199, 1000),
    "c499": Pack("c499", "Pro", 499, 2700),
}
DEFAULT_SIGNUP_COINS = 100  # about 14 full job applications at the default rates (7 coins each)
DEFAULT_SIGNUP_DAYS = 0     # free coins' validity in days; 0 = never expire
DEFAULT_PURCHASE_DAYS = 0   # bought coins' validity in days; 0 = never expire
DEFAULT_DAILY_ENABLED = 1   # daily coins on weekdays
DEFAULT_DAILY_COINS = 5     # coins per weekday claim
DEFAULT_DAILY_DAYS = 7      # daily coins expire after a week, so they can't be hoarded
DEFAULT_STREAK_DAYS = 5     # weekdays claimed in a row for the bonus (Monday to Friday is one streak)
DEFAULT_STREAK_BONUS = 10   # bonus coins on the last day of a streak
INDIA = ZoneInfo("Asia/Kolkata")
NEVER = "9999-12-31T23:59:59"  # coin_lots.expires_at of a lot that never expires
EXPIRING_SOON_DAYS = 7

REFUND_HOURS = 24
REFUND_MAX_USE = 0.10
MAX_MOCK_TURNS = 15           # answers in one mock interview (the AI calls a mock's coins cover)
GST_RATE = 0.18               # used only for the admin's margin figures (prices include GST when charged)
RAZORPAY_FEE = 0.0236         # 2% + 18% GST on the fee

CONFIG_KEY = "coins_config"
LIMITS = {"rate": (0, 1000), "price_inr": (1, 100_000), "coins": (1, 1_000_000), "signup_coins": (0, 10_000),
          "signup_days": (0, 3650), "purchase_days": (0, 3650), "daily_enabled": (0, 1), "daily_coins": (1, 1000),
          "daily_days": (0, 365), "streak_days": (2, 30), "streak_bonus": (0, 10_000),
          "custom_enabled": (0, 1), "custom_min_inr": (1, 100_000), "custom_max_coins": (1, 1_000_000),
          "referral_enabled": (0, 1), "referral_coins": (1, 10_000), "referral_max_month": (0, 1000)}
DAILY_DEFAULTS = {"daily_enabled": DEFAULT_DAILY_ENABLED, "daily_coins": DEFAULT_DAILY_COINS,
                  "daily_days": DEFAULT_DAILY_DAYS, "streak_days": DEFAULT_STREAK_DAYS,
                  "streak_bonus": DEFAULT_STREAK_BONUS}
# Custom amount: the user types how many sparks they want; the price follows the packs' rates (see custom_quote).
# The admin sets the smallest payment (Razorpay's fee makes tiny ones not worth it) and the most sparks at once.
CUSTOM_DEFAULTS = {"custom_enabled": 1, "custom_min_inr": 50, "custom_max_coins": 25_000}
# Invite a friend (agent/referral.py): both get `referral_coins` once the friend's account is verified; one user
# earns at most `referral_max_month` invite bonuses a month (0 = no limit), so fake sign-ups can't farm sparks.
REFERRAL_DEFAULTS = {"referral_enabled": 1, "referral_coins": 50, "referral_max_month": 20}
# Admin-editable whole-number settings next to the rates and packs (daily sparks, custom amount, invites).
EXTRA_DEFAULTS = {**DAILY_DEFAULTS, **CUSTOM_DEFAULTS, **REFERRAL_DEFAULTS}

_user_locks: dict[int, threading.RLock] = {}
_locks_lock = threading.Lock()


class NotEnoughCoins(Exception):
    """The user can't pay for this action. The API answers 402 with the message."""

    def __init__(self, kind: str, need: int, have: int, units: int = 1):
        self.kind, self.need, self.have = kind, need, have
        what = LABELS.get(kind, kind) + (f" x{units}" if units > 1 else "")
        super().__init__(f"{what} costs {unit(need)} and you have "
                         f"{have}. Buy sparks in Account to keep going.")


class CoinError(Exception):
    """Bad input (admin settings, an unknown pack, a mock interview that isn't running)."""


def _iso(t: datetime) -> str:
    return t.isoformat(timespec="seconds")


def _now(now: datetime | None = None) -> datetime:
    return now or datetime.now()


def expiry(days: int, now: datetime | None = None) -> str:
    """expires_at for a lot valid `days` from now; 0 (or less) = never expires."""
    return NEVER if days <= 0 else _iso(_now(now) + timedelta(days=days))


def _lock(uid: int) -> threading.RLock:
    """One lock per user (re-entrant): serialises a user's coin changes inside this process. Across processes
    _db_lock does the same, so both are taken where coins move."""
    with _locks_lock:
        return _user_locks.setdefault(uid, threading.RLock())


_ADVISORY_KEY = 7301  # first half of the Postgres advisory lock key for "this user's sparks"


def _db_lock(conn, uid: int) -> None:
    """Postgres lock on this user's sparks until the transaction ends (the next commit or rollback), so two server
    processes can't both spend the same lot. Take it before reading the lots a change is based on."""
    conn.execute("SELECT pg_advisory_xact_lock(?::int, ?::int)", (_ADVISORY_KEY, int(uid)))


# ------------------------------------------------------------------ deleted accounts
def _norm_email(email: str) -> str:
    """One spelling per mailbox: lower case, no +tag, and no dots for Gmail (they all reach the same inbox)."""
    email = (email or "").strip().lower()
    local, _, domain = email.partition("@")
    if not domain:
        return email
    local = local.split("+", 1)[0]
    if domain in ("gmail.com", "googlemail.com"):
        local, domain = local.replace(".", ""), "gmail.com"
    return f"{local}@{domain}"


def identity_hashes(email: str | None, phone: str | None) -> list[tuple[str, str]]:
    """[(kind, keyed hash)] of an email and a verified mobile number, for deleted_identities (db.delete_user). The
    hash is keyed with the server secret, so the table holds nothing that reads back as an email or a number."""
    from . import security

    out = []
    if email and _norm_email(email):
        out.append(("email", security.keyed_hash("deleted-identity", "email:" + _norm_email(email))))
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())[-10:]
    if len(digits) == 10:
        out.append(("phone", security.keyed_hash("deleted-identity", "phone:" + digits)))
    return out


def was_deleted_before(conn, uid: int) -> bool:
    """This account's email or verified number belonged to an account that was deleted: no second welcome sparks
    or invite bonus for it."""
    u = conn.execute("SELECT email, phone, phone_verified FROM users WHERE id = ?", (uid,)).fetchone()
    if not u:
        return False
    hashes = identity_hashes(u["email"], u["phone"] if u["phone_verified"] else None)
    return any(conn.execute("SELECT 1 FROM deleted_identities WHERE kind = ? AND hash = ?", h).fetchone()
               for h in hashes)


# ------------------------------------------------------------------ settings
def config(conn) -> dict:
    """Rates, packs, the free coins and validity as they are now (defaults + the admin's changes)."""
    raw = db.get_setting(conn, CONFIG_KEY) or {}
    rates = dict(DEFAULT_RATES)
    rates.update({k: int(v) for k, v in (raw.get("rates") or {}).items() if k in DEFAULT_RATES})
    packs = {}
    for code, p in DEFAULT_PACKS.items():
        over = (raw.get("packs") or {}).get(code) or {}
        packs[code] = Pack(code, p.name, int(over.get("price_inr", p.price_inr)), int(over.get("coins", p.coins)))
    return {
        "rates": rates,
        "packs": packs,
        "signup_coins": int(raw.get("signup_coins", DEFAULT_SIGNUP_COINS)),
        "signup_days": int(raw.get("signup_days", DEFAULT_SIGNUP_DAYS)),
        "purchase_days": int(raw.get("purchase_days", DEFAULT_PURCHASE_DAYS)),
        **{k: int(raw.get(k, d)) for k, d in EXTRA_DEFAULTS.items()},
    }


def _custom_price(packs: list[Pack], n: int) -> int:
    """Whole rupees for n sparks: the rate of the biggest pack n reaches (below the smallest pack, its rate),
    rounded up. So a custom amount never costs less per spark than the pack of that size."""
    tier = packs[0]
    for p in packs:
        if p.coins <= n:
            tier = p
    return math.ceil(n * tier.price_inr / tier.coins)


def custom_limits(cfg: dict) -> dict:
    """The smallest and largest custom amount in sparks (the smallest is the first count reaching the minimum
    payment)."""
    packs = sorted(cfg["packs"].values(), key=lambda p: p.coins)
    low = packs[0]
    n = max(1, (cfg["custom_min_inr"] - 1) * low.coins // low.price_inr + 1)
    while n < cfg["custom_max_coins"] and _custom_price(packs, n) < cfg["custom_min_inr"]:
        n += 1
    return {"enabled": bool(cfg["custom_enabled"]), "min_inr": cfg["custom_min_inr"], "min_coins": n,
            "max_coins": cfg["custom_max_coins"]}


def custom_quote(cfg: dict, n) -> dict:
    """Price of n sparks bought as a custom amount, and a pack that gives at least as many for no more money
    (shown as "take this instead"). Raises CoinError when custom amounts are off or n is out of range."""
    lim = custom_limits(cfg)
    if not lim["enabled"]:
        raise CoinError("Custom amounts aren't on sale right now. Pick one of the packs.")
    try:
        n = int(n)
    except (TypeError, ValueError) as e:
        raise CoinError("Enter how many sparks you want, as a whole number.") from e
    if n > lim["max_coins"]:
        raise CoinError(f"You can buy up to {lim['max_coins']:,} sparks at a time.")
    packs = sorted(cfg["packs"].values(), key=lambda p: p.coins)
    price = _custom_price(packs, n)
    if price < lim["min_inr"]:
        raise CoinError(f"The smallest custom buy is ₹{lim['min_inr']} ({lim['min_coins']:,} sparks).")
    better = [p for p in packs if p.coins >= n and p.price_inr <= price]
    best = min(better, key=lambda p: (p.price_inr, -p.coins)) if better else None
    return {"coins": n, "price_inr": price,
            "better": {"code": best.code, "name": best.name, "coins": best.coins, "price_inr": best.price_inr}
            if best else None}


def rate(conn, kind: str) -> int:
    return config(conn)["rates"].get(kind, 0)


def save_config(conn, patch: dict) -> dict:
    """Change rates, packs, the free coins or validity, e.g. {"rates": {"resume": 4}, "packs": {"c199": {"coins":
    1200}}, "signup_coins": 50, "purchase_days": 365}. A value equal to the default is dropped. Days: 0 = never
    expire. Coins already given keep their expiry."""
    cur = db.get_setting(conn, CONFIG_KEY) or {}
    out = {"rates": dict(cur.get("rates") or {}), "packs": {k: dict(v) for k, v in (cur.get("packs") or {}).items()}}
    for k in ("signup_coins", "signup_days", "purchase_days", *EXTRA_DEFAULTS):
        if k in cur:
            out[k] = cur[k]

    def num(name: str, v, limit: str) -> int:
        try:
            v = int(v)
        except (TypeError, ValueError) as e:
            raise CoinError(f"{name} must be a whole number.") from e
        lo, hi = LIMITS[limit]
        if not lo <= v <= hi:
            raise CoinError(f"{name} must be between {lo} and {hi}.")
        return v

    for kind, v in (patch.get("rates") or {}).items():
        if kind not in DEFAULT_RATES:
            raise CoinError(f"Unknown action {kind!r}.")
        v = num(LABELS[kind], v, "rate")
        if v == DEFAULT_RATES[kind]:
            out["rates"].pop(kind, None)
        else:
            out["rates"][kind] = v
    for code, vals in (patch.get("packs") or {}).items():
        if code not in DEFAULT_PACKS:
            raise CoinError(f"Unknown pack {code!r}.")
        row = out["packs"].get(code, {})
        for field in ("price_inr", "coins"):
            if field in (vals or {}):
                v = num(f"{DEFAULT_PACKS[code].name} {field.replace('_inr', '')}", vals[field], field)
                if v == getattr(DEFAULT_PACKS[code], field):
                    row.pop(field, None)
                else:
                    row[field] = v
        if row:
            out["packs"][code] = row
        else:
            out["packs"].pop(code, None)
    defaults = {"signup_coins": DEFAULT_SIGNUP_COINS, "signup_days": DEFAULT_SIGNUP_DAYS,
                "purchase_days": DEFAULT_PURCHASE_DAYS, **EXTRA_DEFAULTS}
    for k, d in defaults.items():
        if k in patch:
            v = num(k.replace("_", " ").capitalize(), patch[k], k)
            if v == d:
                out.pop(k, None)
            else:
                out[k] = v
    db.set_setting(conn, CONFIG_KEY, out)
    return config(conn)


# ------------------------------------------------------------------ balance
def balance(conn, uid: int, now: datetime | None = None) -> int:
    row = conn.execute("SELECT COALESCE(SUM(remaining), 0) FROM coin_lots WHERE user_id = ? AND remaining > 0 "
                       "AND expires_at > ?", (uid, _iso(_now(now)))).fetchone()
    return int(row[0] or 0)


def spent_today(conn, uid: int, now: datetime | None = None) -> int:
    """Coins this user spent today (failed AI calls given back are not counted)."""
    day = _now(now).strftime("%Y-%m-%d")
    row = conn.execute("SELECT COALESCE(-SUM(delta), 0) FROM coin_ledger WHERE user_id = ? AND delta < 0 "
                       "AND refunded = 0 AND kind NOT IN ('revoked', 'admin_deduct') AND created_at >= ?", (uid, day)).fetchone()
    return int(row[0] or 0)


def lots(conn, uid: int, now: datetime | None = None) -> list[dict]:
    """Coins the user still has, by expiry (soonest first, the order they are spent in; NEVER sorts last).
    expires_at is null for a lot that never expires."""
    rows = [dict(r) for r in conn.execute(
        "SELECT id, source, coins, remaining, expires_at, created_at FROM coin_lots WHERE user_id = ? "
        "AND remaining > 0 AND expires_at > ? ORDER BY expires_at, id", (uid, _iso(_now(now))))]
    for r in rows:
        if r["expires_at"] == NEVER:
            r["expires_at"] = None
    return rows


def owed(conn, uid: int) -> int:
    """Sparks this user still owes (see settle_extra / claim_daily)."""
    row = conn.execute("SELECT owed FROM spark_debts WHERE user_id = ?", (uid,)).fetchone()
    return int(row["owed"]) if row else 0


def _set_owed(conn, uid: int, n: int, now: datetime) -> None:
    conn.execute("INSERT INTO spark_debts (user_id, owed, updated_at) VALUES (?,?,?) "
                 "ON CONFLICT(user_id) DO UPDATE SET owed = excluded.owed, updated_at = excluded.updated_at",
                 (uid, max(0, n), _iso(now)))


def has_purchased(conn, uid: int) -> bool:
    return conn.execute("SELECT 1 FROM coin_lots WHERE user_id = ? AND source = 'purchase' LIMIT 1",
                        (uid,)).fetchone() is not None


def summary(conn, uid: int, is_admin: bool = False, now: datetime | None = None, daily: bool = True) -> dict:
    """What the app shows next to the user's name: balance, what expires soon, the price list. `daily`: False for
    admins (daily sparks are a gift for users; an admin gives their own account sparks from Admin -> Users)."""
    now = _now(now)
    cfg = config(conn)
    soon = _iso(now + timedelta(days=EXPIRING_SOON_DAYS))
    row = conn.execute("SELECT COALESCE(SUM(remaining), 0), MIN(expires_at) FROM coin_lots WHERE user_id = ? "
                       "AND remaining > 0 AND expires_at > ? AND expires_at <= ?", (uid, _iso(now), soon)).fetchone()
    # Coins in lots that haven't expired, spent or not: the "of" in "87 of 100 left".
    total = conn.execute("SELECT COALESCE(SUM(coins), 0) FROM coin_lots WHERE user_id = ? AND expires_at > ?",
                         (uid, _iso(now))).fetchone()
    bal = balance(conn, uid, now)
    return {
        "balance": bal,
        "total": max(int(total[0] or 0), bal),
        "admin": is_admin,
        "expiring_soon": int(row[0] or 0),
        "expiring_at": row[1],
        "rates": cfg["rates"],
        "labels": {k: LABELS[k] for k in DEFAULT_RATES},
        "daily": None if is_admin or not daily else daily_status(conn, uid, cfg=cfg),
        "owed": 0 if is_admin else owed(conn, uid),
        # the account menu shows "Invite a friend" only while invites are on
        "invites": not is_admin and bool(cfg["referral_enabled"]),
    }


# ------------------------------------------------------------------ daily coins (weekdays only)
class DailyError(Exception):
    """No daily coins right now (weekend, already claimed, switched off). The API answers 400 with the message."""


def india_today(now: datetime | None = None) -> date:
    """Today in India: the day changes at midnight IST whatever the server's own time zone is."""
    if now is None:
        return datetime.now(INDIA).date()
    return now.astimezone(INDIA).date() if now.tzinfo else now.date()


def previous_weekday(d: date) -> date:
    d -= timedelta(days=1)
    while d.weekday() >= 5:  # Saturday, Sunday
        d -= timedelta(days=1)
    return d


def next_weekday(d: date) -> date:
    d += timedelta(days=1)
    while d.weekday() >= 5:
        d += timedelta(days=1)
    return d


def _last_claim(conn, uid: int, before: date):
    return conn.execute("SELECT day, streak FROM daily_claims WHERE user_id = ? AND day < ? ORDER BY day DESC LIMIT 1",
                        (uid, before.isoformat())).fetchone()


def _streak_before(conn, uid: int, today: date) -> int:
    """Weekdays claimed in a row up to the weekday before `today` (0 when that day was missed)."""
    last = _last_claim(conn, uid, today)
    return int(last["streak"]) if last and last["day"] == previous_weekday(today).isoformat() else 0


def daily_status(conn, uid: int, today: date | None = None, cfg: dict | None = None) -> dict:
    """What the app shows: can they claim today, the streak, and how far the bonus is."""
    cfg = cfg or config(conn)
    today = today or india_today()
    weekend = today.weekday() >= 5
    row = conn.execute("SELECT streak, coins, bonus FROM daily_claims WHERE user_id = ? AND day = ?",
                       (uid, today.isoformat())).fetchone()
    n = cfg["streak_days"]
    if row:
        streak = int(row["streak"])
    else:
        # At the weekend the streak from Friday still counts towards Monday.
        streak = _streak_before(conn, uid, next_weekday(today) if weekend else today)
    done = streak % n if streak else 0
    if row and done == 0:
        done = n  # today's claim finished a streak
    return {
        "enabled": bool(cfg["daily_enabled"]),
        "weekend": weekend,
        "claimed_today": row is not None,
        "available": bool(cfg["daily_enabled"]) and not weekend and row is None,
        "coins": cfg["daily_coins"],
        "days_valid": cfg["daily_days"],
        "streak": streak,
        "streak_days": n,
        "streak_progress": done,          # e.g. 3 of 5
        "bonus": cfg["streak_bonus"],
        "next_claim": (today if not weekend and row is None else next_weekday(today)).isoformat(),
    }


def claim_daily(conn, uid: int, today: date | None = None, now: datetime | None = None) -> dict:
    """Give today's daily coins (and the streak bonus on the last day of a streak). Weekdays only, once a day."""
    cfg = config(conn)
    today = today or india_today()
    if not cfg["daily_enabled"]:
        raise DailyError("Daily sparks are switched off right now.")
    if today.weekday() >= 5:
        raise DailyError("Daily sparks are given Monday to Friday. Come back on Monday.")
    now = _now(now)
    with _lock(uid):
        _db_lock(conn, uid)
        if conn.execute("SELECT 1 FROM daily_claims WHERE user_id = ? AND day = ?", (uid, today.isoformat())).fetchone():
            conn.commit()  # ends the lock
            nxt = next_weekday(today)
            when = "tomorrow" if (nxt - today).days == 1 else f"on {nxt.strftime('%A')}"
            raise DailyError(f"You've already collected today's sparks. Come back {when}.")
        streak = _streak_before(conn, uid, today) + 1
        bonus = cfg["streak_bonus"] if cfg["streak_bonus"] and streak % cfg["streak_days"] == 0 else 0
        conn.execute("INSERT INTO daily_claims (user_id, day, streak, coins, bonus, created_at) VALUES (?,?,?,?,?,?)",
                     (uid, today.isoformat(), streak, cfg["daily_coins"], bonus, _iso(now)))
        lot_ids = [grant(conn, uid, cfg["daily_coins"], "daily", days=cfg["daily_days"], note=LABELS["daily"], now=now)]
        if bonus:
            lot_ids.append(grant(conn, uid, bonus, "daily_bonus", days=cfg["daily_days"],
                                 note=f"{cfg['streak_days']}-day streak bonus", now=now))
        repaid, left = _repay_from_daily(conn, uid, lot_ids, cfg["daily_coins"] + bonus, now)
    return {"coins": cfg["daily_coins"], "bonus": bonus, "streak": streak, "balance": balance(conn, uid, now),
            "daily": daily_status(conn, uid, today, cfg), "repaid": repaid, "owed": left}


def _repay_from_daily(conn, uid: int, lot_ids: list[int], given: int, now: datetime) -> tuple[int, int]:
    """What the user owes comes out of the daily sparks just given (never out of bought ones: buying must not
    look like it gave less). Returns (paid back now, still owed). Runs inside claim_daily's lock."""
    debt = owed(conn, uid)
    if debt <= 0 or given <= 0:
        return 0, debt
    pay = min(debt, given)
    _db_lock(conn, uid)  # grant() committed, which ended the earlier lock
    rows = conn.execute(f"SELECT id, remaining FROM coin_lots WHERE id IN ({','.join('?' * len(lot_ids))}) "
                        "ORDER BY id", lot_ids).fetchall()
    taken = _drain_lots(conn, rows, pay)
    pay = sum(n for _, n in taken)
    left = debt - pay
    _set_owed(conn, uid, left, now)
    note = (f"{pay} of today's daily sparks paid back what you owed" + (f"; {left} still owed" if left else "; all paid back"))
    conn.execute("INSERT INTO coin_ledger (user_id, delta, kind, lots, note, created_at) VALUES (?,?,?,?,?,?)",
                 (uid, -pay, "owed_repaid", json.dumps(taken), note[:200], _iso(now)))
    conn.commit()
    from . import notify
    if left:
        notify.push(conn, uid, "sparks_owed", "sparks_owed", f"You still owe {unit(left)}",
                    f"{unit(pay)} of today's daily sparks paid back part of it. The rest comes out of your next daily "
                    "sparks.", "/account#coins")
    else:
        notify.resolve(conn, uid, "sparks_owed")
    return pay, left


# ------------------------------------------------------------------ adding coins
def grant(conn, uid: int, coins: int, source: str, *, days: int = 0, order_id: str | None = None, note: str = "",
          now: datetime | None = None) -> int:
    """Add a lot of `coins` valid `days` (0 = never expires). Returns the lot id."""
    if coins <= 0:
        raise CoinError("Sparks must be more than 0.")
    now = _now(now)
    with _lock(uid):
        cur = conn.execute(
            "INSERT INTO coin_lots (user_id, source, coins, remaining, expires_at, order_id, note, created_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (uid, source, coins, coins, expiry(days, now), order_id, note[:200] or None, _iso(now)))
        lot_id = cur.lastrowid
        conn.execute("INSERT INTO coin_ledger (user_id, delta, kind, note, created_at) VALUES (?,?,?,?,?)",
                     (uid, coins, source, note[:200] or None, _iso(now)))
        conn.commit()
    return lot_id


# 1 Spark covers up to 10 paise (Rs 0.10) of raw AI cost (~2x margin on the Rs 0.20 Popular pack).
PAISE_PER_SPARK = 10


def sparks_for_cost(usd: float, paise_per_spark: int = PAISE_PER_SPARK) -> int:
    """Whole sparks required for `usd` of raw AI token cost (0 when usd <= 0)."""
    if usd <= 0 or paise_per_spark <= 0:
        return 0
    from .llm import USD_TO_INR
    return max(1, math.ceil((usd * USD_TO_INR * 100.0) / paise_per_spark))


def _active_lots(conn, uid: int, now: datetime):
    return conn.execute(
        "SELECT id, remaining FROM coin_lots WHERE user_id = ? AND remaining > 0 "
        "AND expires_at > ? ORDER BY expires_at, id",
        (uid, _iso(now)),
    ).fetchall()


def _drain_lots(conn, rows, amount: int, kind: str = "spend") -> list[list[int]]:
    """Deduct `amount` across `rows` (soonest-expiring first) and return [[lot_id, n], ...]. Each UPDATE only
    succeeds while the lot still holds n (a lot never goes below 0, even if something changed it after `rows` was
    read): if one doesn't, everything taken so far is rolled back and NotEnoughCoins is raised."""
    taken, left = [], amount
    for r in rows:
        n = min(left, r["remaining"])
        if n <= 0:
            continue
        cur = conn.execute("UPDATE coin_lots SET remaining = remaining - ? WHERE id = ? AND remaining >= ?",
                           (n, r["id"], n))
        if cur.rowcount != 1:
            conn.rollback()
            raise NotEnoughCoins(kind, amount, amount - left)
        taken.append([r["id"], n])
        left -= n
        if not left:
            break
    return taken


def deduct(conn, uid: int, coins: int, *, note: str = "", now: datetime | None = None) -> int:
    """Remove `coins` from the user's active lots (soonest-expiring first). Returns coins removed."""
    if coins <= 0:
        raise CoinError("Sparks must be more than 0.")
    now = _now(now)
    with _lock(uid):
        _db_lock(conn, uid)
        rows = _active_lots(conn, uid, now)
        have = sum(r["remaining"] for r in rows)
        if have < coins:
            conn.commit()  # ends the lock
            raise CoinError(f"User only has {have} active {UNIT_ONE if have == 1 else UNIT}.")
        try:
            taken = _drain_lots(conn, rows, coins)
        except NotEnoughCoins as e:
            raise CoinError("The balance changed meanwhile. Try again.") from e
        conn.execute(
            "INSERT INTO coin_ledger (user_id, delta, kind, note, lots, created_at) VALUES (?,?,?,?,?,?)",
            (uid, -coins, "admin_deduct", note[:200] or None, json.dumps(taken), _iso(now)),
        )
        conn.commit()
    return coins


def ensure_signup(conn, uid: int, now: datetime | None = None) -> bool:
    """Give the welcome coins once. Call only for accounts that may use AI (email confirmed when required).
    True when they were given now. Never for an email or number whose account was deleted before (delete + sign up
    again must not be a way to get more free sparks; see db.delete_user)."""
    cfg = config(conn)
    if cfg["signup_coins"] <= 0:
        return False
    if conn.execute("SELECT 1 FROM coin_lots WHERE user_id = ? AND source = 'signup' LIMIT 1", (uid,)).fetchone():
        return False
    if was_deleted_before(conn, uid):  # a plain read: these accounts never get the gift, so no lock on every /me
        return False
    with _lock(uid):  # two requests at once must not both give the gift
        _db_lock(conn, uid)
        if conn.execute("SELECT 1 FROM coin_lots WHERE user_id = ? AND source = 'signup' LIMIT 1",
                        (uid,)).fetchone() or was_deleted_before(conn, uid):
            conn.commit()  # ends the lock
            return False
        grant(conn, uid, cfg["signup_coins"], "signup", days=cfg["signup_days"], note=LABELS["signup"], now=now)
    return True


# ------------------------------------------------------------------ spending
def spend(conn, uid: int, kind: str, *, job_id: int | None = None, is_admin: bool = False,
          now: datetime | None = None, units: int = 1) -> int | None:
    """Take the coins for one AI action before it runs (`units` of it: 3 form answers cost 3x the rate).
    Returns the ledger id to pass to refund() if the action fails, or None when nothing was taken (admins, or an
    action that costs 0). Raises NotEnoughCoins."""
    if kind not in DEFAULT_RATES:
        raise ValueError(kind)
    if units < 1:
        raise ValueError(units)
    if is_admin:
        return None
    need = rate(conn, kind) * units
    if need <= 0:
        return None
    now = _now(now)
    with _lock(uid):
        _db_lock(conn, uid)
        rows = _active_lots(conn, uid, now)
        have = sum(r["remaining"] for r in rows)
        if have < need:
            conn.commit()  # ends the lock
            raise NotEnoughCoins(kind, need, have, units)
        taken = _drain_lots(conn, rows, need, kind)
        cur = conn.execute("INSERT INTO coin_ledger (user_id, delta, kind, job_id, lots, created_at) "
                           "VALUES (?,?,?,?,?,?)", (uid, -need, kind, job_id, json.dumps(taken), _iso(now)))
        conn.commit()
    if have - need < need:  # not enough left to do this again: say so once (a purchase clears it)
        from . import notify
        notify.push(conn, uid, "sparks_low", "low_sparks", f"Only {unit(have - need)} left",
                    "Add more before your next AI action so it doesn't stop halfway.", "/account?buy=1", once=True)
    return cur.lastrowid


def settle_extra(conn, uid: int, kind: str, *, usd: float, ledger_id: int | None = None,
                 already_taken: int | None = None, job_id: int | None = None,
                 is_admin: bool = False, now: datetime | None = None) -> dict:
    """After a successful AI action, settle any extra sparks required by actual token cost (`usd`) beyond the
    minimum upfront `already_taken`. Deducts at most the user's remaining balance so balance never goes negative;
    the rest (`absorbed`) is written down as owed and comes out of their next daily sparks (claim_daily), and the
    user is told what happened and why (a ledger line + a notice)."""
    if already_taken is None:
        if ledger_id:
            row = conn.execute("SELECT delta FROM coin_ledger WHERE id = ?", (ledger_id,)).fetchone()
            already_taken = max(0, -int(row["delta"])) if row else 0
        else:
            already_taken = 0
    if is_admin or usd <= 0:
        return {"charged": already_taken, "extra": 0, "needed": already_taken, "absorbed": 0}
    needed = max(already_taken, sparks_for_cost(usd))
    extra_need = max(0, needed - already_taken)
    if extra_need == 0:
        return {"charged": already_taken, "extra": 0, "needed": needed, "absorbed": 0}
    now = _now(now)
    with _lock(uid):
        _db_lock(conn, uid)
        rows = _active_lots(conn, uid, now)
        have = sum(r["remaining"] for r in rows)
        take = min(extra_need, have)
        absorbed = extra_need - take
        if take > 0:
            try:
                taken = _drain_lots(conn, rows, take, kind)
            except NotEnoughCoins:  # can't happen under the lock; if it does, the rest is owed like any shortfall
                take, absorbed = 0, extra_need
                _db_lock(conn, uid)
        if take > 0:
            note = (
                f"Token usage ({needed} sparks total)"
                if absorbed == 0
                else f"Token usage ({already_taken + take} of {needed} sparks; {absorbed} covered)"
            )
            conn.execute(
                "INSERT INTO coin_ledger (user_id, delta, kind, job_id, lots, note, created_at) VALUES (?,?,?,?,?,?,?)",
                (uid, -take, kind, job_id, json.dumps(taken), note[:200], _iso(now)),
            )
            conn.commit()
        total_owed = owed(conn, uid)
        if absorbed > 0:
            total_owed += absorbed
            _set_owed(conn, uid, total_owed, now)
            label = LABELS.get(kind, "AI action")
            conn.execute(
                "INSERT INTO coin_ledger (user_id, delta, kind, job_id, note, created_at) VALUES (?,?,?,?,?,?)",
                (uid, 0, "owed", job_id,
                 f"{label} cost {unit(needed)}; you had {unit(already_taken + take)}. {unit(absorbed)} owed, "
                 "taken from your next daily sparks"[:200], _iso(now)),
            )
            conn.commit()
    if absorbed > 0:
        from . import notify
        notify.push(conn, uid, "sparks_owed", "sparks_owed", f"You owe {unit(total_owed)}",
                    f"Your {LABELS.get(kind, 'AI action').lower()} needed {unit(needed)}, more than you had left. We "
                    f"finished it anyway. The {unit(total_owed)} will come out of your next daily sparks, or add "
                    "sparks to keep going now.", "/account#coins")
    return {"charged": already_taken + take, "extra": take, "needed": needed, "absorbed": absorbed,
            "owed": total_owed if absorbed > 0 else None}


def refund(conn, ledger_id: int | None, now: datetime | None = None) -> None:
    """Give back the coins of a spend whose AI call failed (to the same lots), once."""
    if not ledger_id:
        return
    row = conn.execute("SELECT * FROM coin_ledger WHERE id = ?", (ledger_id,)).fetchone()
    if not row or row["refunded"] or row["delta"] >= 0:
        return
    with _lock(row["user_id"]):
        _db_lock(conn, row["user_id"])
        cur = conn.execute("UPDATE coin_ledger SET refunded = 1 WHERE id = ? AND refunded = 0", (ledger_id,))
        if not cur.rowcount:
            conn.commit()
            return
        for lot_id, n in json.loads(row["lots"] or "[]"):
            conn.execute("UPDATE coin_lots SET remaining = remaining + ? WHERE id = ?", (int(n), int(lot_id)))
        conn.execute("INSERT INTO coin_ledger (user_id, delta, kind, job_id, note, created_at) VALUES (?,?,?,?,?,?)",
                     (row["user_id"], -row["delta"], "refund", row["job_id"], row["kind"], _iso(_now(now))))
        conn.commit()


def give_back(conn, ledger_id: int | None, n: int) -> int:
    """Give back `n` of a spend's coins (an action charged up front for more than it used, e.g. form answers the
    AI left to the user). They go back to the lots they came from, the last taken first, and the spend's ledger line
    shrinks to what was really used. All of it = refund(). Returns the coins given back."""
    if not ledger_id or n <= 0:
        return 0
    row = conn.execute("SELECT * FROM coin_ledger WHERE id = ?", (ledger_id,)).fetchone()
    if not row or row["refunded"] or row["delta"] >= 0:
        return 0
    if n >= -row["delta"]:
        refund(conn, ledger_id)
        return -row["delta"]
    with _lock(row["user_id"]):
        _db_lock(conn, row["user_id"])
        row = conn.execute("SELECT * FROM coin_ledger WHERE id = ?", (ledger_id,)).fetchone()
        if row["refunded"] or -row["delta"] <= n:
            conn.commit()  # ends the lock
            return 0
        lots_ = json.loads(row["lots"] or "[]")
        left = n
        for item in reversed(lots_):
            back = min(left, int(item[1]))
            if back:
                conn.execute("UPDATE coin_lots SET remaining = remaining + ? WHERE id = ?", (back, int(item[0])))
                item[1] = int(item[1]) - back
                left -= back
            if not left:
                break
        conn.execute("UPDATE coin_ledger SET delta = delta + ?, lots = ? WHERE id = ?",
                     (n, json.dumps([x for x in lots_ if x[1] > 0]), ledger_id))
        conn.commit()
    return n


def mock_turn_allowed(conn, uid: int, job_id: int) -> None:
    """A mock interview's answers are covered by the coins paid at its start, up to MAX_MOCK_TURNS.
    Raises CoinError when no mock is running for this job or it is finished."""
    start = conn.execute("SELECT MAX(created_at) FROM usage WHERE user_id = ? AND kind = 'mock_interview' "
                         "AND job_id = ?", (uid, job_id)).fetchone()[0]
    if not start:
        raise CoinError("Start the mock interview first.")
    turns = conn.execute("SELECT COUNT(*) FROM usage WHERE user_id = ? AND kind = 'mock_turn' AND job_id = ? "
                         "AND created_at >= ?", (uid, job_id, start)).fetchone()[0]
    if turns >= MAX_MOCK_TURNS:
        raise CoinError("This mock interview is finished. Start a new one to practise again.")


# ------------------------------------------------------------------ purchases and refunds
def revoke_order(conn, order_id: str, now: datetime | None = None) -> int:
    """A refunded purchase: its unused coins are removed. Returns the coins removed."""
    row = conn.execute("SELECT * FROM coin_lots WHERE order_id = ? AND source = 'purchase'", (order_id,)).fetchone()
    if not row or row["remaining"] <= 0:
        return 0
    with _lock(row["user_id"]):
        _db_lock(conn, row["user_id"])
        n = conn.execute("SELECT remaining FROM coin_lots WHERE id = ?", (row["id"],)).fetchone()[0]
        if n <= 0:
            conn.commit()  # ends the lock
            return 0
        conn.execute("UPDATE coin_lots SET remaining = 0 WHERE id = ?", (row["id"],))
        conn.execute("INSERT INTO coin_ledger (user_id, delta, kind, note, created_at) VALUES (?,?,?,?,?)",
                     (row["user_id"], -n, "revoked", order_id, _iso(_now(now))))
        conn.commit()
        return n


def refundable(conn, order_id: str, now: datetime | None = None) -> bool:
    """The refund rule: within REFUND_HOURS of buying and less than REFUND_MAX_USE of the pack's coins used."""
    row = conn.execute("SELECT * FROM coin_lots WHERE order_id = ? AND source = 'purchase'", (order_id,)).fetchone()
    if not row:
        return False
    if _now(now) - datetime.fromisoformat(row["created_at"]) > timedelta(hours=REFUND_HOURS):
        return False
    return (row["coins"] - row["remaining"]) < row["coins"] * REFUND_MAX_USE


# ------------------------------------------------------------------ expiry reminders
REMIND_BEFORE = timedelta(days=3)
REMIND_FROM_HOUR = 9  # no emails at night
# Daily sparks (and the streak bonus) are small, come every weekday and show in the app, so an email each time one
# expires would be ~5 a week: they get none. Bought, welcome, invite, reward and admin sparks are reminded.
NO_REMINDER_SOURCES = ("daily", "daily_bonus")


def due_expiry_reminders(conn, now: datetime | None = None) -> list[tuple[int, int, str]]:
    """Users whose unused coins expire within REMIND_BEFORE: [(user_id, coins, expires_at)], each lot once.
    Lots that never expire (NEVER) and daily sparks (NO_REMINDER_SOURCES) are never due."""
    now = _now(now)
    if now.hour < REMIND_FROM_HOUR:
        return []
    out: dict[int, list] = {}
    for r in conn.execute("SELECT id, user_id, remaining, expires_at FROM coin_lots WHERE remaining > 0 "
                          "AND reminded_at IS NULL AND expires_at > ? AND expires_at <= ? "
                          f"AND source NOT IN ({','.join('?' * len(NO_REMINDER_SOURCES))})",
                          (_iso(now), _iso(now + REMIND_BEFORE), *NO_REMINDER_SOURCES)).fetchall():
        cur = conn.execute("UPDATE coin_lots SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL",
                           (_iso(now), r["id"]))
        conn.commit()
        if cur.rowcount:  # claimed: sent once even with several processes
            o = out.setdefault(r["user_id"], [0, r["expires_at"]])
            o[0] += r["remaining"]
            o[1] = min(o[1], r["expires_at"])
    return [(uid, n, when) for uid, (n, when) in out.items()]


# ------------------------------------------------------------------ history
def history(conn, uid: int, limit: int = 100) -> list[dict]:
    out = []
    for r in conn.execute("SELECT l.id, l.delta, l.kind, l.job_id, l.refunded, l.note, l.created_at, "
                          "j.title AS job_title, j.company AS job_company FROM coin_ledger l "
                          "LEFT JOIN jobs j ON j.id = l.job_id AND j.user_id = l.user_id "
                          "WHERE l.user_id = ? ORDER BY l.id DESC LIMIT ?", (uid, max(1, min(500, limit)))):
        d = dict(r)
        d["label"] = LABELS.get(d["kind"], d["kind"])
        if d["kind"] == "refund" and d["note"]:
            d["label"] = f"Returned: {LABELS.get(d['note'], d['note'])} failed"
        d["refunded"] = bool(d["refunded"])
        out.append(d)
    return out


# ------------------------------------------------------------------ admin: cost vs. price
def economics(conn, days: int = 30, factor: float | None = None) -> dict:
    """For the admin: per AI action, the real average AI cost (from usage), the coin price, and the margin.
    Net per coin uses the Popular pack, after GST and Razorpay's fee. `factor` (claude_bill.factor): real bill /
    our own figure; when set, every cost is scaled by it so the margins follow what Claude actually charged."""
    from .llm import USD_TO_INR

    cfg = config(conn)
    pack = cfg["packs"]["c199"]
    gross_per_coin = pack.price_inr / pack.coins
    net_per_coin = gross_per_coin / (1 + GST_RATE) * (1 - RAZORPAY_FEE)
    since = _iso(_now() - timedelta(days=days))
    real = {r["kind"]: dict(r) for r in conn.execute(
        "SELECT kind, COUNT(*) AS n, AVG(cost_usd) AS avg_usd, MAX(cost_usd) AS max_usd FROM usage "
        "WHERE billing = 'platform' AND created_at >= ? GROUP BY kind", (since,))}
    rows = []
    for kind, coins_ in cfg["rates"].items():
        r = real.get(kind) or {}
        if kind == "mock_interview":  # a mock's answers are separate AI calls covered by its start price
            turns = real.get("mock_turn") or {}
            starts = r.get("n") or 0
            avg = ((r.get("avg_usd") or 0) * starts + (turns.get("avg_usd") or 0) * (turns.get("n") or 0)) / starts \
                if starts else None
        else:
            avg = r.get("avg_usd")
        scale = factor or 1.0
        if avg is not None:
            avg *= scale
        avg_inr = round(avg * USD_TO_INR, 3) if avg is not None else None
        income = round(coins_ * net_per_coin, 3)
        rows.append({"kind": kind, "label": LABELS[kind], "coins": coins_, "uses": r.get("n") or 0,
                     "avg_cost_inr": avg_inr,
                     "max_cost_inr": round((r.get("max_usd") or 0) * scale * USD_TO_INR, 3) if r else None,
                     "income_inr": income,
                     "margin_pct": round(100 * (income - avg_inr) / income, 1) if avg_inr is not None and income else None})
    total_cost_inr = 0.0
    total_coins_used = 0
    worst_per_coin: float | None = None
    for row in rows:
        u, c_inr, c_rate = row["uses"], row["avg_cost_inr"], row["coins"]
        if u and c_inr is not None and c_rate > 0:
            total_cost_inr += float(c_inr) * int(u)
            total_coins_used += int(c_rate) * int(u)
            per_c = float(c_inr) / int(c_rate)
            worst_per_coin = per_c if worst_per_coin is None else max(worst_per_coin, per_c)
    avg_cost_per_coin = round(total_cost_inr / total_coins_used, 4) if total_coins_used else None
    monthly_signups = conn.execute(
        "SELECT COUNT(*) FROM users WHERE role != 'admin' AND created_at >= ?", (since,)
    ).fetchone()[0] or 0
    return {"days": days, "net_per_coin_inr": round(net_per_coin, 4), "gross_per_coin_inr": round(gross_per_coin, 4),
            "avg_cost_per_coin_inr": avg_cost_per_coin,
            "worst_cost_per_coin_inr": round(worst_per_coin, 4) if worst_per_coin is not None else None,
            "monthly_signups": int(monthly_signups),
            "gst_rate": GST_RATE, "razorpay_fee": RAZORPAY_FEE,
            "usd_to_inr": USD_TO_INR, "rows": rows, "bill_factor": factor,
            "note": "Net per spark = Popular pack price / sparks, after 18% GST (if you charge it) and Razorpay's fee. "
                    "Average AI cost comes from the last calls of each kind."}
