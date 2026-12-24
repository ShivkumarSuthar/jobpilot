"""Auto-fix: a NEW error becomes a GitHub issue that an AI turns into a pull request.

Flow (user, 2026-12-21): errors.record -> maybe_open() -> GitHub issue labelled `auto-fix` + `agent:<first AI>`
-> the repo's .github/workflows/autofix.yml runs that AI (Claude, falling back to Gemini, then Codex) on the
code, and the workflow itself commits the change and opens a PR. Nothing is ever merged or deployed by this: the
admin reviews the PR. If no AI can fix it, the workflow comments on the issue so the error is never lost.

Limits: off until the admin turns it on and saves a repo + token; one issue per error (its fingerprint), at most
`autofix_daily_limit` a day (the admin's "Send to auto-fix" button skips that limit). The issue text is the
already-scrubbed log minus the user's email and IP: the repo must be private, but it needs no personal data.

Never raises into the caller: errors.record must not fail because GitHub is down.
"""
from __future__ import annotations

import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

import requests

from . import db, platform_settings

log = logging.getLogger(__name__)

API = "https://api.github.com"
LABEL = "auto-fix"
TIMEOUT = 15
_SKIP_SOURCES = {"report", "browser"}  # a user's "Report this problem" note; browser crashes come from an open, logged-out endpoint (/api/client-error), so anyone could write them: the admin sends those by hand
MERGED_KEY = "autofix_merged"  # {fingerprint: date} of fixes merged in the last COME_BACK_DAYS
COME_BACK_DAYS = 3             # a merged fix may wait this long for a deploy: no new issue for it meanwhile
STATUS_TTL = 60                # seconds a GitHub answer is reused (the admin list refreshes often)


class AutofixError(Exception):
    """Shown to the admin as is (not set up, GitHub refused...)."""


def _config(conn) -> tuple[dict, str | None]:
    return platform_settings.settings(conn), platform_settings.key(conn, "github_autofix_token")


def ready(conn) -> bool:
    st, token = _config(conn)
    return bool(st.get("autofix_enabled") and st.get("autofix_repo") and token)


def _today_count(conn) -> int:
    row = conn.execute("SELECT COUNT(*) AS n FROM app_errors WHERE issue_at >= ?", (db.today(),)).fetchone()
    return int(row["n"] or 0)


def _claim(conn, fp: str) -> bool:
    """Mark the error as sent before calling GitHub, so two servers (or a retry) never open two issues."""
    cur = conn.execute("UPDATE app_errors SET issue_at = ? WHERE fingerprint = ? AND issue_at IS NULL",
                       (datetime.now().isoformat(timespec="seconds"), fp))
    conn.commit()
    return (cur.rowcount or 0) > 0


def maybe_open(conn, fp: str, spawn) -> None:
    """Called by errors.record for every error; acts only on the first time a new one is seen."""
    try:
        row = conn.execute("SELECT source, count FROM app_errors WHERE fingerprint = ?", (fp,)).fetchone()
        if not row or row["count"] != 1 or row["source"] in _SKIP_SOURCES or not ready(conn):
            return
        if fp in _recently_merged(conn):
            return  # its fix is merged but maybe not deployed yet: the list shows "came back after fix"
        st, _ = _config(conn)
        if _today_count(conn) >= int(st.get("autofix_daily_limit") or 0):
            return  # over today's limit: the admin can still send it by hand
        if not _claim(conn, fp):
            return
        spawn(lambda: _open_in_background(fp))
    except Exception:  # noqa: BLE001
        log.exception("auto-fix: could not queue an issue")


def _open_in_background(fp: str) -> None:
    conn = db.connect()
    try:
        _open(conn, fp)
    except Exception:  # noqa: BLE001
        log.exception("auto-fix: could not open an issue")
        # let it be tried again (by hand or when it is next new)
        conn.execute("UPDATE app_errors SET issue_at = NULL WHERE fingerprint = ? AND issue_url IS NULL", (fp,))
        conn.commit()
    finally:
        conn.close()


def open_now(conn, fp: str) -> str:
    """Admin button: open the issue now, whatever today's count (still needs a repo + token)."""
    st, token = _config(conn)
    if not (st.get("autofix_repo") and token):
        raise AutofixError("Auto-fix is not set up: save the GitHub repo and token in Admin -> Ops -> Auto-fix first.")
    row = conn.execute("SELECT issue_url FROM app_errors WHERE fingerprint = ?", (fp,)).fetchone()
    if not row:
        raise AutofixError("That error is gone (marked fixed).")
    if row["issue_url"]:
        return row["issue_url"]
    conn.execute("UPDATE app_errors SET issue_at = ? WHERE fingerprint = ?",
                 (datetime.now().isoformat(timespec="seconds"), fp))
    conn.commit()
    try:
        return _open(conn, fp)
    except Exception:
        conn.execute("UPDATE app_errors SET issue_at = NULL WHERE fingerprint = ? AND issue_url IS NULL", (fp,))
        conn.commit()
        raise


def _headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "applyalter-autofix"}


def _ensure_labels(repo: str, token: str, agent: str) -> None:
    for name, color in ((LABEL, "d73a4a"), (f"agent:{agent}", "5319e7")):
        r = requests.post(f"{API}/repos/{repo}/labels", headers=_headers(token), timeout=TIMEOUT,
                          json={"name": name, "color": color})
        if r.status_code not in (201, 422):  # 422 = already there
            raise AutofixError(f"GitHub refused to create the label {name} ({r.status_code}): check the token's access")


def _open(conn, fp: str) -> str:
    st, token = _config(conn)
    repo, agent = st.get("autofix_repo"), st.get("autofix_agent") or "claude"
    row = conn.execute("SELECT * FROM app_errors WHERE fingerprint = ?", (fp,)).fetchone()
    if not row or not repo or not token:
        raise AutofixError("Auto-fix is not set up")
    _ensure_labels(repo, token, agent)
    title = f"[auto-fix] {row['kind']} in {row['place']}"[:200]
    r = requests.post(f"{API}/repos/{repo}/issues", headers=_headers(token), timeout=TIMEOUT,
                      json={"title": title, "body": issue_body(dict(row)), "labels": [LABEL, f"agent:{agent}"]})
    if r.status_code != 201:
        raise AutofixError(f"GitHub refused the issue ({r.status_code}): check the repo name and the token's access")
    url = r.json().get("html_url") or ""
    conn.execute("UPDATE app_errors SET issue_url = ? WHERE fingerprint = ?", (url, fp))
    conn.commit()
    return url


def _no_personal_data(text: str) -> str:
    text = re.sub(r"[\w.+-]+@[\w-]+\.[\w.-]+", "[email]", text)
    return re.sub(r"(?m)^IP: .*$", "IP: [hidden]", text)


def issue_body(row: dict) -> str:
    detail = _no_personal_data(row.get("detail") or "")[-12000:].replace("```", "'''")
    message = _no_personal_data(row.get("message") or "")
    return (
        f"An error was recorded by the live app for the first time. The AI in `.github/workflows/autofix.yml` "
        f"will try to fix it and open a pull request; nothing is merged without review.\n\n"
        f"- **Where:** `{row.get('source')}` · `{row.get('place')}`\n"
        f"- **Error:** `{row.get('kind')}`: {message}\n"
        f"- **First seen:** {row.get('first_at')}\n"
        f"- **Fingerprint:** `{row.get('fingerprint')}`\n\n"
        f"<!-- autofix-log -->\n```text\n{detail}\n```\n"
    )


# ------------------------------------------------------------------ status for the admin's error list
_cache: dict[str, tuple[float, dict]] = {}
_cache_lock = threading.Lock()


def _recently_merged(conn) -> dict:
    raw = db.get_setting(conn, MERGED_KEY) or {}
    cutoff = (datetime.now() - timedelta(days=COME_BACK_DAYS)).date().isoformat()
    return {fp: day for fp, day in raw.items() if day >= cutoff} if isinstance(raw, dict) else {}


def _remember_merged(conn, fp: str) -> None:
    merged = _recently_merged(conn)  # also drops the old ones
    merged[fp] = db.today()
    db.set_setting(conn, MERGED_KEY, merged)
    conn.commit()


def _issue_number(url: str) -> int | None:
    m = re.search(r"/issues/(\d+)$", url or "")
    return int(m.group(1)) if m else None


def _github_status(repo: str, token: str, number: int) -> dict:
    """One issue's state on GitHub: its labels and the PR the workflow opened on branch autofix/issue-<n>."""
    key = f"{repo}#{number}"
    with _cache_lock:
        hit = _cache.get(key)
        if hit and time.monotonic() - hit[0] < STATUS_TTL:
            return hit[1]
    h = _headers(token)
    issue = requests.get(f"{API}/repos/{repo}/issues/{number}", headers=h, timeout=TIMEOUT)
    issue.raise_for_status()
    info = issue.json()
    labels = {lb.get("name") for lb in info.get("labels") or []}
    owner = repo.split("/")[0]
    pulls = requests.get(f"{API}/repos/{repo}/pulls", headers=h, timeout=TIMEOUT,
                         params={"state": "all", "head": f"{owner}:autofix/issue-{number}"})
    pulls.raise_for_status()
    pr = (pulls.json() or [None])[0]
    out: dict = {"status": "working", "pr_url": None, "agent": None}
    if pr:
        out["pr_url"] = pr.get("html_url")
        m = re.search(r"Written by \*\*(\w+)\*\*", pr.get("body") or "")
        out["agent"] = m.group(1) if m else None
        out["status"] = ("merged" if pr.get("merged_at") else "pr_open" if pr.get("state") == "open" else "closed")
    elif "needs-human" in labels:
        out["status"] = "needs_human"
    elif info.get("state") == "closed":
        out["status"] = "closed"
    with _cache_lock:
        _cache[key] = (time.monotonic(), out)
    return out


def with_status(conn, rows: list[dict]) -> tuple[list[dict], int]:
    """Add `autofix_status` (+ `autofix_pr_url`, `autofix_agent`) to the admin's error rows, read from GitHub.

    sending = issue being opened; working = the AI is on it; pr_open = a fix waits for review; needs_human = no AI
    could fix it; closed = closed without a merge; came_back = its fix was merged in the last few days but the error
    happened again (not deployed yet, or the fix didn't work); unknown = GitHub didn't answer.
    A merged fix marks its error fixed (removed from the list): returns the rows left and how many were removed."""
    merged_recently = _recently_merged(conn)
    st, token = _config(conn)
    repo = st.get("autofix_repo")
    todo = [r for r in rows if r.get("issue_url") and _issue_number(r["issue_url"])]
    found: dict[str, dict] = {}
    if todo and repo and token:
        def one(r):
            try:
                return r["fingerprint"], _github_status(repo, token, _issue_number(r["issue_url"]))
            except Exception:  # noqa: BLE001 - GitHub down or token without access: show "unknown"
                log.warning("auto-fix: could not read the status of %s", r["issue_url"], exc_info=True)
                return r["fingerprint"], {"status": "unknown", "pr_url": None, "agent": None}
        with ThreadPoolExecutor(max_workers=8) as pool:
            found = dict(pool.map(one, todo))
    kept, removed = [], 0
    from . import errors
    for r in rows:
        s = found.get(r["fingerprint"])
        if s and s["status"] == "merged":
            _remember_merged(conn, r["fingerprint"])
            errors.resolve(conn, r["fingerprint"])
            removed += 1
            continue
        if s:
            r.update(autofix_status=s["status"], autofix_pr_url=s["pr_url"], autofix_agent=s["agent"])
        elif r.get("issue_at") and not r.get("issue_url"):
            r["autofix_status"] = "sending"
        elif r["fingerprint"] in merged_recently:
            r["autofix_status"] = "came_back"
        else:
            r["autofix_status"] = None
        kept.append(r)
    return kept, removed
