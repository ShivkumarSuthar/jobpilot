"""Auto emails: the admin writes them (Admin -> Auto emails), the scheduler sends them. No code change for a new one.

A rule = who (conditions from CONDITIONS, all must be true), when (days after sign-up), the subject, text and button,
and optionally `reasons`: answers the reader can click ("Got a job", "Too costly"...), so we learn why people stop.

What a rule can never change (so a mistake in one can't spam anybody):
- only people who said yes to these emails (email_consents), with a confirmed address, never admins;
- each rule reaches a person once; at most WEEK_MAX of these emails in 7 days and one a day, over all rules;
- only between SEND_HOURS, India time; always with an unsubscribe link.

`stuck()` is the admin's list of where people stopped, from the same facts the rules use.
"""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import account, db, mailer, platform_settings, security
from .admin_api import PAID_STATUSES, audit
from .config import blank_template_search, search_ready
from .deps import current_user, get_conn, require_admin

log = logging.getLogger(__name__)
router = APIRouter()

WEEK_MAX = 2
SEND_HOURS = (9, 20)      # from 9:00 until 20:00
CHECK_MINUTES = 10        # the scheduler ticks every minute; reading everyone's facts that often is a waste
AWAY_DAYS = 10            # "went quiet" in the admin's list
MAX_REASONS = 6
SEED_KEY = "auto_emails_seeded"

# key -> (what the admin reads, unit of its number or None, test(facts, number)).
CONDITIONS = {
    "no_resume": ("Hasn't added a resume", None, lambda f, n: not f["resume"]),
    "no_role": ("Hasn't chosen a role", None, lambda f, n: not f["role_set"]),
    "no_phone": ("Hasn't verified a mobile number", None, lambda f, n: f["phone_needed"]),
    "no_action": ("Hasn't saved, tailored or applied to any job", None, lambda f, n: not f["acted"]),
    "never_tailored": ("Never tailored a resume", None, lambda f, n: not f["tailored"]),
    "never_applied": ("Never marked a job as applied", None, lambda f, n: not f["applied"]),
    "has_resume": ("Has added a resume", None, lambda f, n: f["resume"]),
    "has_role": ("Has chosen a role", None, lambda f, n: f["role_set"]),
    "has_applied": ("Has applied to a job", None, lambda f, n: f["applied"]),
    "away": ("Hasn't opened ApplyAlter for", "days", lambda f, n: f["away_days"] >= n),
    "sparks_below": ("Has fewer sparks than", "sparks", lambda f, n: f["sparks"] < n),
    "paid": ("Has bought sparks", None, lambda f, n: f["paid"]),
    "not_paid": ("Has never bought sparks", None, lambda f, n: not f["paid"]),
}

# Where people stop, in the order of the first steps. Each person is in the first one that fits.
STAGES = [
    ("email", "Didn't confirm their email", lambda f: not f["email_verified"]),
    ("phone", "Didn't verify their mobile number", lambda f: f["phone_needed"]),
    ("resume", "Didn't add a resume", lambda f: not f["resume"]),
    ("role", "Didn't choose a role", lambda f: not f["role_set"]),
    ("action", "Set up, but did nothing with a job", lambda f: not f["acted"]),
    ("away", f"Used it, then away {AWAY_DAYS}+ days", lambda f: f["away_days"] >= AWAY_DAYS),
    ("active", "Active", lambda f: True),
]

# Pages a button may open (the admin picks one).
PAGES = [("/score", "Resume"), ("/settings", "Settings (role and cities)"), ("/dashboard", "Dashboard"),
         ("/jobs", "Jobs"), ("/tracker", "Tracker"), ("/account", "Account and sparks"),
         ("/chrome-extension", "Chrome extension")]

# Written once as a start, switched off. The admin edits or deletes them like any other.
STARTERS = [
    {"name": "Resume missing, day 1", "after_days": 1, "conditions": [{"key": "no_resume"}],
     "subject": "{name}, your resume is the only step left",
     "body": "Hi {name},\n\nYou made an account, but we don't have your resume yet. Without it we can't tell which "
             "jobs fit you.\n\nUpload a PDF or Word file and we read your skills from it.",
     "button_label": "Add my resume", "button_path": "/score", "reasons": []},
    {"name": "Role missing, day 2", "after_days": 2, "conditions": [{"key": "has_resume"}, {"key": "no_role"}],
     "subject": "Which job are you looking for?",
     "body": "Hi {name},\n\nYour resume is in. Now tell us the job title and cities you want, and we start looking "
             "for new jobs every day.",
     "button_label": "Choose my role", "button_path": "/settings", "reasons": []},
    {"name": "Went quiet: ask why", "after_days": 10, "conditions": [{"key": "away", "value": 10}],
     "subject": "Did something not work for you?",
     "body": "Hi {name},\n\nYou haven't opened ApplyAlter for a while. What was the reason? One click is enough, and "
             "it helps us fix it.",
     "button_label": "Open ApplyAlter", "button_path": "/dashboard",
     "reasons": ["I got a job", "The jobs didn't fit me", "I didn't understand how to use it", "It costs too much",
                 "Something else"]},
]


def _now() -> datetime:
    return datetime.now()  # India time (agent/__init__.py)


def _iso(d: datetime) -> str:
    return d.isoformat(timespec="seconds")


# ------------------------------------------------------------------ permission
def consent(conn, uid: int) -> bool | None:
    """The latest answer to "may we email you reminders?": True, False, or None = never asked."""
    r = conn.execute("SELECT yes FROM email_consents WHERE user_id = ? ORDER BY id DESC LIMIT 1", (uid,)).fetchone()
    return None if r is None else bool(r["yes"])


def set_consent(conn, uid: int, yes: bool, source: str) -> None:
    """Keep every answer, with the words shown and where: the record of what the person agreed to."""
    if consent(conn, uid) == yes:
        return
    conn.execute("INSERT INTO email_consents (user_id, yes, source, wording, created_at) VALUES (?, ?, ?, ?, ?)",
                 (uid, int(yes), source, consent_text(conn), _iso(_now())))
    conn.commit()


def consent_text(conn) -> str:
    return platform_settings.settings(conn)["tips_consent_text"]


# ------------------------------------------------------------------ facts about everyone
def _json(raw, default):
    try:
        return json.loads(raw) if raw else default
    except ValueError:
        return default


def facts(conn, now: datetime | None = None) -> list[dict]:
    """One dict per normal user: what the conditions and the "where they stopped" list look at."""
    now = now or _now()
    phone_mode = account.phone_mode(conn)
    out = []
    for r in conn.execute(
            f"""SELECT u.id, u.name, u.email, u.created_at, u.email_verified, u.phone_verified,
                       COALESCE(u.last_seen_at, u.created_at) AS seen, s.config_json,
                       COALESCE(TRIM(s.resume_text), '') <> '' AS resume,
                       COALESCE(j.acted, 0) AS acted, COALESCE(j.tailored, 0) AS tailored,
                       COALESCE(j.applied, 0) AS applied, COALESCE(l.sparks, 0) AS sparks,
                       p.user_id IS NOT NULL AS paid,
                       (SELECT c.yes FROM email_consents c WHERE c.user_id = u.id ORDER BY c.id DESC LIMIT 1) AS consent
                FROM users u LEFT JOIN user_settings s ON s.user_id = u.id
                LEFT JOIN (SELECT user_id,
                                  SUM(CASE WHEN status <> 'new' OR tailored_resume IS NOT NULL THEN 1 ELSE 0 END) AS acted,
                                  SUM(CASE WHEN tailored_resume IS NOT NULL THEN 1 ELSE 0 END) AS tailored,
                                  SUM(CASE WHEN applied_at IS NOT NULL THEN 1 ELSE 0 END) AS applied
                           FROM jobs GROUP BY user_id) j ON j.user_id = u.id
                LEFT JOIN (SELECT user_id, SUM(remaining) AS sparks FROM coin_lots
                           WHERE remaining > 0 AND expires_at > ? GROUP BY user_id) l ON l.user_id = u.id
                LEFT JOIN (SELECT DISTINCT user_id FROM payments WHERE status IN {PAID_STATUSES}
                           AND user_id IS NOT NULL) p ON p.user_id = u.id
                WHERE u.disabled = 0 AND u.role <> 'admin' ORDER BY u.id DESC""", (_iso(now),)).fetchall():
        cfg = _json(r["config_json"], {})
        out.append({
            "id": r["id"], "name": r["name"], "email": r["email"], "created_at": r["created_at"],
            "last_seen_at": r["seen"], "email_verified": bool(r["email_verified"]),
            "phone_needed": phone_mode and not r["phone_verified"], "resume": bool(r["resume"]),
            "role_set": search_ready(blank_template_search(cfg)) if isinstance(cfg, dict) else False,
            "acted": bool(r["acted"]), "tailored": bool(r["tailored"]), "applied": bool(r["applied"]),
            "sparks": int(r["sparks"]), "paid": bool(r["paid"]), "consent": r["consent"],
            "away_days": (now - datetime.fromisoformat(r["seen"])).days,
            "age_days": (now - datetime.fromisoformat(r["created_at"])).days,
        })
    return out


def fits(rule: dict, f: dict) -> bool:
    return all(CONDITIONS[c["key"]][2](f, c.get("value") or 0) for c in rule["conditions"])


def reachable(f: dict) -> bool:
    """May get auto emails at all: said yes, and the address is proven."""
    return bool(f["consent"]) and f["email_verified"]


def _due(rule: dict, f: dict) -> bool:
    return (reachable(f) and f["age_days"] >= rule["after_days"] and fits(rule, f)
            and (not rule["new_only"] or f["created_at"] >= (rule["enabled_at"] or "9")))


# ------------------------------------------------------------------ rules
def _rule(row) -> dict:
    r = dict(row)
    r["conditions"] = _json(r["conditions"], [])
    r["reasons"] = _json(r["reasons"], [])
    r["enabled"], r["new_only"] = bool(r["enabled"]), bool(r["new_only"])
    return r


def _get(conn, rule_id: int) -> dict:
    row = conn.execute("SELECT * FROM auto_email_rules WHERE id = ?", (rule_id,)).fetchone()
    if not row:
        raise HTTPException(404, "This auto email no longer exists.")
    return _rule(row)


def seed(conn) -> None:
    """The starters, once per database: after that a deleted one stays deleted."""
    if db.get_setting(conn, SEED_KEY) or not db.claim_daily(conn, SEED_KEY, "done"):
        return
    for r in STARTERS:
        _insert(conn, RuleBody(**r))


class Condition(BaseModel):
    key: str
    value: int | None = Field(default=None, ge=1, le=100_000)


class RuleBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    conditions: list[Condition] = Field(min_length=1, max_length=8)
    after_days: int = Field(default=1, ge=0, le=365)
    new_only: bool = True
    subject: str = Field(min_length=3, max_length=120)
    body: str = Field(min_length=10, max_length=2000)
    button_label: str = Field(default="", max_length=40)
    button_path: str = Field(default="", max_length=200)
    reasons: list[str] = Field(default_factory=list, max_length=MAX_REASONS)


def _clean(body: RuleBody) -> dict:
    conds, seen = [], set()
    for c in body.conditions:
        if c.key not in CONDITIONS:
            raise HTTPException(400, f"Unknown condition: {c.key}")
        if c.key in seen:
            continue
        seen.add(c.key)
        label, unit, _ = CONDITIONS[c.key]
        if unit and not c.value:
            raise HTTPException(400, f"\"{label}\" needs a number of {unit}.")
        conds.append({"key": c.key, "value": c.value} if unit else {"key": c.key})
    subject = " ".join(body.subject.split())  # one line: it's an email header
    for word in re.findall(r"\{(\w*)\}", subject + body.body):
        if word not in ("name", "sparks"):
            raise HTTPException(400, f"{{{word}}} isn't something we can fill in. Use {{name}} or {{sparks}}.")
    label, path = body.button_label.strip(), body.button_path.strip()
    if bool(label) != bool(path):
        raise HTTPException(400, "A button needs both its text and the page it opens.")
    if path and not re.fullmatch(r"/(?!/)[\w\-./?=&#]*", path):
        raise HTTPException(400, "The button must open a page of this site, like /score.")
    reasons = list(dict.fromkeys(r for r in (" ".join(x.split())[:60] for x in body.reasons) if r))
    return {"name": " ".join(body.name.split()), "conditions": json.dumps(conds), "after_days": body.after_days,
            "new_only": int(body.new_only), "subject": subject, "body": body.body.strip(), "button_label": label,
            "button_path": path, "reasons": json.dumps(reasons)}


def _insert(conn, body: RuleBody) -> int:
    v = _clean(body)
    cur = conn.execute(f"INSERT INTO auto_email_rules ({', '.join(v)}, enabled, created_at) "
                       f"VALUES ({', '.join('?' * len(v))}, 0, ?)", (*v.values(), _iso(_now())))
    conn.commit()
    return cur.lastrowid


# ------------------------------------------------------------------ the email
def reply_token(uid: int, rule_id: int) -> str:
    return security.keyed_hash("auto-email-reply", f"{uid}:{rule_id}")[:32]


def _content(rule: dict, f: dict) -> dict:
    """What mailer.send_general_email needs for one person."""
    def fill(s: str) -> str:
        return s.replace("{name}", f["name"]).replace("{sparks}", str(f["sparks"]))

    app = mailer.app_url()
    subject, text = " ".join(fill(rule["subject"]).split()), fill(rule["body"])
    blocks = mailer.email_templates.blocks_from_text(text)
    button = None
    if rule["reasons"]:
        link = f"{app}/email-reply?u={f['id']}&r={rule['id']}&t={reply_token(f['id'], rule['id'])}"
        choices = [(reason, f"{link}&c={i}") for i, reason in enumerate(rule["reasons"])]
        blocks.append({"type": "choices", "items": choices})
        text += "\n\n" + "\n".join(f"- {reason}: {url}" for reason, url in choices)
    if rule["button_label"]:
        button = (rule["button_label"], app + rule["button_path"])
        # with answers to click, those are the main thing: the button becomes a plain link
        blocks.append({"type": "secondary_link" if rule["reasons"] else "button", "label": button[0],
                       "url": button[1], "fallback": False})
        text += f"\n\n{button[0]}: {button[1]}"
    return {"subject": subject, "text": text + "\n", "button": button,
            "template": {"headline": subject, "blocks": blocks}}


def _send(rule: dict, f: dict, to: str | None = None) -> None:
    m = _content(rule, f)
    mailer.send_general_email(to or f["email"], m["subject"], m["text"], kind="auto", button=m["button"],
                              unsubscribe_user=f["id"], template=m["template"])


_last_check: dict[str, datetime] = {}


def run_due(now: datetime | None = None, *, force: bool = False) -> int:
    """Send what is due. Called on every scheduler tick; does its work at most every CHECK_MINUTES. A person gets at
    most one email per call. Returns emails sent."""
    now = now or _now()
    if not SEND_HOURS[0] <= now.hour < SEND_HOURS[1] or not mailer.general_configured():
        return 0
    last = _last_check.get(db.scope())
    if not force and last and now - last < timedelta(minutes=CHECK_MINUTES):
        return 0
    _last_check[db.scope()] = now
    conn = db.connect()
    sent = 0
    try:
        rules = [_rule(r) for r in conn.execute("SELECT * FROM auto_email_rules WHERE enabled = 1 ORDER BY id")]
        if not rules:
            return 0
        done = {(r["rule_id"], r["user_id"]) for r in conn.execute("SELECT rule_id, user_id FROM auto_email_sends")}
        week, day = _iso(now - timedelta(days=7)), _iso(now - timedelta(days=1))
        recent = {r["user_id"]: r for r in conn.execute(
            "SELECT user_id, COUNT(*) AS n, MAX(sent_at) AS last FROM auto_email_sends WHERE sent_at > ? "
            "GROUP BY user_id", (week,))}
        for f in facts(conn, now):
            r = recent.get(f["id"])
            if not reachable(f) or (r and (r["n"] >= WEEK_MAX or r["last"] > day)):
                continue
            rule = next((x for x in rules if (x["id"], f["id"]) not in done and _due(x, f)), None)
            if not rule:
                continue
            # The row is the claim: with two server processes only one gets to insert it, and only that one sends.
            cur = conn.execute("INSERT INTO auto_email_sends (rule_id, user_id, sent_at, reasons) VALUES (?, ?, ?, ?) "
                               "ON CONFLICT DO NOTHING", (rule["id"], f["id"], _iso(now), json.dumps(rule["reasons"])))
            conn.commit()
            if cur.rowcount != 1:
                continue
            try:
                conn.park()  # sending only queues the email, on its own connection: don't hold two at once
                _send(rule, f)
                sent += 1
            except Exception as e:  # noqa: BLE001 - one bad address must not stop the others
                from . import errors
                log.warning("Auto email %s to user %s failed: %s", rule["id"], f["id"], e)
                errors.record("scheduler", "auto email", e, user_id=f["id"])
    finally:
        conn.close()
    return sent


# ------------------------------------------------------------------ admin
def _listing(conn) -> dict:
    seed(conn)
    people = facts(conn)
    by_id = {f["id"]: f for f in people}
    sends: dict[int, list] = {}
    for r in conn.execute("SELECT rule_id, user_id, reason, note, replied_at FROM auto_email_sends ORDER BY id DESC"):
        sends.setdefault(r["rule_id"], []).append(r)
    rules = []
    for row in conn.execute("SELECT * FROM auto_email_rules ORDER BY id"):
        r = _rule(row)
        mine = sends.get(r["id"], [])
        answers: dict[str, int] = {}
        for s in mine:
            if s["reason"]:
                answers[s["reason"]] = answers.get(s["reason"], 0) + 1
        r["sent"] = len(mine)
        # got the email and the conditions are no longer true: they added the resume, came back...
        r["moved_on"] = sum(1 for s in mine if s["user_id"] in by_id and not fits(r, by_id[s["user_id"]]))
        r["answers"] = sorted(answers.items(), key=lambda kv: -kv[1])
        r["notes"] = [{"user_id": s["user_id"], "name": by_id[s["user_id"]]["name"], "reason": s["reason"],
                       "note": s["note"]} for s in mine if s["note"] and s["user_id"] in by_id][:20]
        rules.append(r)
    return {"rules": rules, "email_configured": mailer.general_configured(), "consent_text": consent_text(conn),
            "agreed": sum(1 for f in people if reachable(f)), "people": len(people),
            "conditions": [{"key": k, "label": v[0], "unit": v[1]} for k, v in CONDITIONS.items()],
            "pages": [{"path": p, "label": n} for p, n in PAGES],
            "limits": {"week": WEEK_MAX, "from_hour": SEND_HOURS[0], "to_hour": SEND_HOURS[1]}}


@router.get("/api/admin/auto-emails")
def list_rules(_: int = Depends(require_admin), conn=Depends(get_conn)):
    return _listing(conn)


@router.get("/api/admin/stuck-users")
def stuck(stage: str = "", _: int = Depends(require_admin), conn=Depends(get_conn)):
    """How many people stopped at each step, and who (newest first) for one step."""
    counts = {key: 0 for key, _label, _test in STAGES}
    users = []
    for f in facts(conn):
        key = next(k for k, _label, test in STAGES if test(f))
        counts[key] += 1
        if key == stage and len(users) < 200:
            users.append({k: f[k] for k in ("id", "name", "email", "created_at", "last_seen_at")}
                         | {"emails_ok": reachable(f)})
    return {"stages": [{"key": k, "label": label, "count": counts[k]} for k, label, _test in STAGES], "users": users}


@router.post("/api/admin/auto-emails")
def create_rule(body: RuleBody, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    rid = _insert(conn, body)
    audit(conn, admin_id, "auto_email_created", None, body.name)
    return {"id": rid}


@router.put("/api/admin/auto-emails/{rule_id}")
def update_rule(rule_id: int, body: RuleBody, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    _get(conn, rule_id)
    v = _clean(body)
    conn.execute(f"UPDATE auto_email_rules SET {', '.join(f'{k} = ?' for k in v)} WHERE id = ?", (*v.values(), rule_id))
    conn.commit()
    audit(conn, admin_id, "auto_email_changed", None, body.name)
    return {"id": rule_id}


class SwitchBody(BaseModel):
    on: bool


@router.post("/api/admin/auto-emails/{rule_id}/switch")
def switch_rule(rule_id: int, body: SwitchBody, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    r = _get(conn, rule_id)
    if body.on and not mailer.general_configured():
        raise HTTPException(400, "Set up general emails (Brevo) first, under Admin -> Email & site.")
    if body.on != r["enabled"]:
        # "only new people" counts from the moment it goes on
        conn.execute("UPDATE auto_email_rules SET enabled = ?, enabled_at = ? WHERE id = ?",
                     (int(body.on), _iso(_now()) if body.on else None, rule_id))
        conn.commit()
        audit(conn, admin_id, "auto_email_on" if body.on else "auto_email_off", None, r["name"])
    return {"id": rule_id, "enabled": body.on}


@router.delete("/api/admin/auto-emails/{rule_id}")
def delete_rule(rule_id: int, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    r = _get(conn, rule_id)
    conn.execute("DELETE FROM auto_email_rules WHERE id = ?", (rule_id,))
    conn.commit()
    audit(conn, admin_id, "auto_email_deleted", None, r["name"])
    return {"ok": True}


def _draft(body: RuleBody) -> dict:
    return _rule({**_clean(body), "id": 0, "enabled": 0, "enabled_at": None})


@router.post("/api/admin/auto-emails/preview")
def preview(body: RuleBody, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    """The email as it will look, and how many people fit right now. Nothing is saved or sent."""
    rule = _draft(body)
    m = _content(rule, {"id": admin_id, "name": "Asha", "sparks": 40})
    fitting = [f for f in facts(conn) if f["age_days"] >= rule["after_days"] and fits(rule, f)]
    return {"subject": m["subject"], "fits": len(fitting), "can_email": sum(1 for f in fitting if reachable(f)),
            "html": mailer.render_html(m["subject"], m["text"], button=m["button"], kind="auto", template=m["template"],
                                       footer=["Don't want these emails? Unsubscribe."])}


@router.post("/api/admin/auto-emails/test")
def send_test(body: RuleBody, admin_id: int = Depends(require_admin), conn=Depends(get_conn)):
    if not mailer.general_configured():
        raise HTTPException(400, "Set up general emails (Brevo) first, under Admin -> Email & site.")
    me = db.user_by_id(conn, admin_id)
    _send(_draft(body), {"id": admin_id, "name": me["name"], "sparks": 40, "email": me["email"]})
    return {"ok": True, "to": me["email"]}


# ------------------------------------------------------------------ the user's side
@router.get("/api/public/email-consent")
def consent_wording(conn=Depends(get_conn)):
    """The words beside the sign-up checkbox (the admin can change them)."""
    return {"text": consent_text(conn)}


class ConsentBody(BaseModel):
    yes: bool
    source: str = Field(default="settings", pattern="^(settings|prompt)$")


@router.post("/api/auth/email-consent")
def answer_consent(body: ConsentBody, uid: int = Depends(current_user), conn=Depends(get_conn)):
    set_consent(conn, uid, body.yes, body.source)
    return {"yes": body.yes}


def _reply_row(conn, u: int, r: int, t: str):
    row = (conn.execute("SELECT * FROM auto_email_sends WHERE user_id = ? AND rule_id = ?", (u, r)).fetchone()
           if security.same(reply_token(u, r), t) else None)
    if not row:
        raise HTTPException(400, "This link is not valid any more. You can reply to the email instead.")
    return row


@router.get("/api/email/reply")
def reply_options(u: int, r: int, t: str = "", conn=Depends(get_conn)):
    """The answers offered in that email. Changes nothing: mail scanners open links, so only the POST records one."""
    row = _reply_row(conn, u, r, t)
    return {"reasons": _json(row["reasons"], []), "answered": row["reason"]}


class ReplyBody(BaseModel):
    choice: int = Field(ge=0, lt=MAX_REASONS)
    note: str = Field(default="", max_length=500)


@router.post("/api/email/reply")
def reply(body: ReplyBody, u: int, r: int, t: str = "", conn=Depends(get_conn)):
    row = _reply_row(conn, u, r, t)
    reasons = _json(row["reasons"], [])  # as they were in that email, even if the admin changed them since
    if body.choice >= len(reasons):
        raise HTTPException(400, "Pick one of the answers.")
    conn.execute("UPDATE auto_email_sends SET reason = ?, note = ?, replied_at = ? WHERE id = ?",
                 (reasons[body.choice], body.note.strip() or None, _iso(_now()), row["id"]))
    conn.commit()
    return {"ok": True}
