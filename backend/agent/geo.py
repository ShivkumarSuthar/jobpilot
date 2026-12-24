"""Where users are: country, state and city from their IP address, looked up offline. The IP itself is never stored.

The lookup uses DB-IP's free "IP to City Lite" database (CC BY 4.0: "IP Geolocation by DB-IP", https://db-ip.com,
credited on the Privacy page and in Admin). Nothing is sent to another company. The file (about 130 MB) lives in
<data dir>/geo/ and is downloaded in the background at startup when missing or older than a month
(GEOIP_AUTO_DOWNLOAD=off to stop that; GEOIP_DB=/path/file.mmdb to use your own copy, e.g. MaxMind GeoLite2-City).

Accuracy: country and state are good. The city is a guess on mobile data (Jio / Airtel traffic often leaves from a
hub city such as Mumbai or Delhi), and a VPN shows the VPN's location.

Saved per user: signup_country/region/city (at sign-up) and last_country/region/city (at each login, and at most
hourly while active).
"""
from __future__ import annotations

import gzip
import hmac
import ipaddress
import logging
import os
import shutil
import threading
import time
from datetime import date, datetime

import requests

from .paths import DATA_DIR

log = logging.getLogger(__name__)

URL = "https://download.db-ip.com/free/dbip-city-lite-{month}.mmdb.gz"
MAX_AGE_DAYS = 35  # DB-IP publishes a new file at the start of each month
ATTRIBUTION = "IP Geolocation by DB-IP (https://db-ip.com)"

_lock = threading.Lock()
_reader = None
_reader_mtime = 0.0
_updating = False


def db_path():
    from pathlib import Path

    return Path(os.getenv("GEOIP_DB") or DATA_DIR / "geo" / "dbip-city-lite.mmdb")


# ------------------------------------------------------------------ the visitor's address
def is_local(host: str) -> bool:
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return ip.is_loopback or ip.is_private


def client_ip(request, local=None) -> str:
    """The visitor's IP address.

    The browser talks to the Next.js server, which forwards /api/* here, so the direct peer is that server.
    In production a reverse proxy in front (Caddy / nginx, for HTTPS) adds the visitor's address as the
    last entry of X-Forwarded-For. That header is only trusted when the request came from our own
    server (a local / private address); a request reaching the backend directly can't fake it.
    """
    peer = request.client.host if request.client else ""
    # Behind Vercel + Cloudflare + Caddy the forwarded chain can hold the proxy's address instead of the visitor's
    # (open /api/admin/ip-check as admin to see what arrives). TRUSTED_IP_HEADER names the header that carries the visitor,
    # e.g. x-vercel-forwarded-for; with TRUSTED_IP_SECRET set, it is believed only when the proxy also sends
    # x-applyalter-proxy with that secret (anyone can send a header straight to the API address).
    named = (os.getenv("TRUSTED_IP_HEADER") or "").strip().lower()
    if named and (local or is_local)(peer):
        secret = os.getenv("TRUSTED_IP_SECRET") or ""
        proof = request.headers.get("x-applyalter-proxy", "")
        if not secret or hmac.compare_digest(proof, secret):
            first = (request.headers.get(named) or "").split(",")[0].strip()
            try:
                return str(ipaddress.ip_address(first))
            except ValueError:
                pass
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded and (local or is_local)(peer):
        # PROXY_HOPS=2 when two proxies add an entry (Vercel -> Render): the visitor is 2nd from the end.
        parts = [p.strip() for p in forwarded.split(",")]
        hops = max(1, int(os.getenv("PROXY_HOPS") or 1))
        last = parts[-hops] if len(parts) >= hops else parts[0]
        try:
            return str(ipaddress.ip_address(last))
        except ValueError:
            pass
    return peer


# ------------------------------------------------------------------ lookup
def _get_reader():
    global _reader, _reader_mtime
    path = db_path()
    try:
        mtime = path.stat().st_mtime
    except OSError:
        return None
    if _reader is not None and mtime == _reader_mtime:
        return _reader
    with _lock:
        if _reader is None or mtime != _reader_mtime:
            try:
                import maxminddb

                old, _reader = _reader, maxminddb.open_database(str(path))
                _reader_mtime = mtime
                if old is not None:
                    old.close()
            except Exception as e:  # noqa: BLE001 - a broken file must never break a login
                log.warning("geo: can't open %s (%s)", path, type(e).__name__)
                return None
    return _reader


def available() -> bool:
    return _get_reader() is not None


def _name(part: dict | None) -> str:
    names = (part or {}).get("names") or {}
    return str(names.get("en") or "")[:80]


def lookup(ip: str) -> dict | None:
    """{"country": "IN", "region": "Maharashtra", "city": "Pune"} or None (unknown, local or private address)."""
    try:
        addr = ipaddress.ip_address((ip or "").strip())
    except ValueError:
        return None
    if not addr.is_global:
        return None
    reader = _get_reader()
    if reader is None:
        return None
    try:
        rec = reader.get(str(addr)) or {}
    except Exception:  # noqa: BLE001
        return None
    country = str(((rec.get("country") or {}).get("iso_code")) or "")[:2].upper()
    if not country:
        return None
    subs = rec.get("subdivisions") or []
    return {"country": country, "region": _name(subs[0] if subs else None), "city": _name(rec.get("city"))}


def remember(conn, user_id: int, ip: str, signup: bool = False) -> dict | None:
    """Save where this user is now (last_*), and at sign-up also signup_*. Never raises; never stores the IP."""
    try:
        loc = lookup(ip)
        if not loc:
            return None
        now = datetime.now().isoformat(timespec="seconds")
        conn.execute("UPDATE users SET last_country = ?, last_region = ?, last_city = ?, last_geo_at = ? WHERE id = ?",
                     (loc["country"], loc["region"] or None, loc["city"] or None, now, user_id))
        if signup:
            conn.execute("UPDATE users SET signup_country = ?, signup_region = ?, signup_city = ? "
                         "WHERE id = ? AND signup_country IS NULL",
                         (loc["country"], loc["region"] or None, loc["city"] or None, user_id))
        conn.commit()
        return loc
    except Exception as e:  # noqa: BLE001 - location is a nice-to-have
        log.warning("geo: couldn't save location for user %s (%s)", user_id, type(e).__name__)
        try:
            conn.rollback()
        except Exception:  # noqa: BLE001
            pass
        return None


def label(city: str | None, region: str | None, country: str | None) -> str:
    """'Pune, Maharashtra' (India) / 'Dubai, AE' / '' ."""
    parts = [p for p in (city, region) if p]
    if country and country != "IN":
        parts.append(country)
    return ", ".join(dict.fromkeys(parts))


# ------------------------------------------------------------------ keeping the file fresh
def _months_to_try(today: date) -> list[str]:
    prev = date(today.year - (today.month == 1), 12 if today.month == 1 else today.month - 1, 1)
    return [today.strftime("%Y-%m"), prev.strftime("%Y-%m")]  # this month's may not be out yet on the 1st


def needs_update() -> bool:
    try:
        return time.time() - db_path().stat().st_mtime > MAX_AGE_DAYS * 86400
    except OSError:
        return True


def download(today: date | None = None) -> bool:
    """Fetch the newest DB-IP city file (gzip), unpack it next to the old one, then swap. True when updated."""
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_gz, tmp = path.with_suffix(".mmdb.gz.part"), path.with_suffix(".mmdb.part")
    for month in _months_to_try(today or date.today()):
        try:
            with requests.get(URL.format(month=month), timeout=120, stream=True) as r:
                if r.status_code != 200:
                    continue
                with open(tmp_gz, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
            with gzip.open(tmp_gz, "rb") as src, open(tmp, "wb") as dst:
                shutil.copyfileobj(src, dst, 1 << 20)
            import maxminddb

            maxminddb.open_database(str(tmp)).close()  # a broken download never replaces a good file
            os.replace(tmp, path)
            log.info("geo: updated %s (DB-IP %s)", path, month)
            return True
        except Exception as e:  # noqa: BLE001
            log.warning("geo: download for %s failed (%s)", month, type(e).__name__)
        finally:
            for p in (tmp_gz, tmp):
                try:
                    p.unlink()
                except OSError:
                    pass
    return False


def auto_update_enabled() -> bool:
    return (os.getenv("GEOIP_AUTO_DOWNLOAD") or "on").strip().lower() not in ("0", "off", "false", "no") \
        and not os.getenv("GEOIP_DB")


def start_background_update() -> None:
    """At startup: download the file in the background when it is missing or over a month old (then daily checks)."""
    global _updating
    if not auto_update_enabled() or _updating:
        return
    _updating = True

    def loop():
        while True:
            if needs_update():
                download()
            time.sleep(86400)

    threading.Thread(target=loop, name="geo-update", daemon=True).start()
