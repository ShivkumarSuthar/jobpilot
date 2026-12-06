"""Server-side third-party SEO & Analytics integrations (PageSpeed Insights, GA4 Data API, Search Console)."""
from __future__ import annotations

import json
import os
import time
from typing import Any
from urllib.parse import quote, urlparse

import jwt
import requests

from . import cms_seo, db, platform_settings

GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
PAGESPEED_URL = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed"
TIMEOUT = 30


class IntegrationError(ValueError):
    pass


def _service_account(conn) -> dict[str, Any] | None:
    raw = (platform_settings.keys(conn).get("google_service_account_json") or "").strip()
    if not raw:
        return None
    try:
        data = json.loads(raw)
        if not isinstance(data, dict) or not data.get("client_email") or not data.get("private_key"):
            raise IntegrationError("Google Service Account JSON must include client_email and private_key.")
        return data
    except json.JSONDecodeError as e:
        raise IntegrationError(f"Invalid Google Service Account JSON: {e.msg}") from e


def _google_access_token(sa: dict[str, Any], scope: str) -> str:
    now = int(time.time())
    assertion = jwt.encode(
        {
            "iss": sa["client_email"],
            "scope": scope,
            "aud": GOOGLE_TOKEN_URL,
            "iat": now,
            "exp": now + 3600,
        },
        sa["private_key"],
        algorithm="RS256",
    )
    resp = requests.post(
        GOOGLE_TOKEN_URL,
        data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": assertion},
        timeout=15,
    )
    if not resp.ok:
        raise IntegrationError(f"Google OAuth token exchange failed ({resp.status_code}).")
    tok = (resp.json() or {}).get("access_token")
    if not tok:
        raise IntegrationError("Google OAuth token exchange returned no access_token.")
    return tok


# ------------------------------------------------------------------ PageSpeed Insights
def _extract_pagespeed(data: dict[str, Any], strategy: str) -> dict[str, Any]:
    lh = data.get("lighthouseResult") or {}
    cats = lh.get("categories") or {}
    audits = lh.get("audits") or {}

    def score_of(key: str) -> int | None:
        raw = (cats.get(key) or {}).get("score")
        return round(float(raw) * 100) if isinstance(raw, (int, float)) else None

    def metric(audit_id: str) -> dict[str, Any] | None:
        a = audits.get(audit_id)
        if not a:
            return None
        return {
            "label": a.get("title") or audit_id,
            "display": a.get("displayValue") or "",
            "score": round(float(a["score"]) * 100) if isinstance(a.get("score"), (int, float)) else None,
        }

    opportunities: list[dict[str, Any]] = []
    for key, a in audits.items():
        details = a.get("details") or {}
        if details.get("type") == "opportunity" and (a.get("score") is None or a.get("score", 1) < 0.9):
            opportunities.append({
                "id": key,
                "title": a.get("title") or key,
                "display": a.get("displayValue") or "",
                "savings_ms": round(float(details.get("overallSavingsMs") or 0)),
            })
    opportunities.sort(key=lambda x: x["savings_ms"], reverse=True)

    return {
        "strategy": strategy,
        "final_url": lh.get("finalDisplayedUrl") or lh.get("finalUrl") or "",
        "scores": {
            "performance": score_of("performance"),
            "accessibility": score_of("accessibility"),
            "best_practices": score_of("best-practices"),
            "seo": score_of("seo"),
        },
        "vitals": {
            "lcp": metric("largest-contentful-paint"),
            "cls": metric("cumulative-layout-shift"),
            "inp": metric("interaction-to-next-paint") or metric("max-potential-fid"),
            "fcp": metric("first-contentful-paint"),
            "ttfb": metric("server-response-time"),
        },
        "opportunities": opportunities[:6],
    }


def analyze_pagespeed(conn, url: str) -> dict[str, Any]:
    target = (url or "").strip()
    if target.startswith("/"):
        base = cms_seo.get_global_seo(conn)["resolved_base_url"]
        target = f"{base}{target}"
    parsed = urlparse(target)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise IntegrationError("Enter a valid public http(s) URL or relative path.")
    if parsed.hostname in ("localhost", "127.0.0.1", "0.0.0.0"):
        raise IntegrationError(
            "Google PageSpeed Insights analyzes publicly reachable URLs; deploy or enter your public https:// domain."
        )

    api_key = (platform_settings.keys(conn).get("pagespeed_api_key") or os.getenv("PAGESPEED_API_KEY") or "").strip()
    reports: dict[str, Any] = {}
    for strategy in ("mobile", "desktop"):
        params: list[tuple[str, str]] = [
            ("url", target),
            ("strategy", strategy),
            ("category", "performance"),
            ("category", "accessibility"),
            ("category", "best-practices"),
            ("category", "seo"),
        ]
        if api_key:
            params.append(("key", api_key))
        try:
            res = requests.get(PAGESPEED_URL, params=params, timeout=TIMEOUT)
        except requests.RequestException as e:
            raise IntegrationError(f"Could not reach Google PageSpeed Insights: {e}") from e
        if not res.ok:
            detail = ""
            try:
                detail = ((res.json() or {}).get("error") or {}).get("message") or ""
            except Exception:  # noqa: BLE001
                pass
            raise IntegrationError(detail or f"PageSpeed Insights returned HTTP {res.status_code}.")
        reports[strategy] = _extract_pagespeed(res.json(), strategy)

    return {"url": target, "api_key_used": bool(api_key), "reports": reports}


# ------------------------------------------------------------------ GA4 Data API (Real Connected Data Only)
def fetch_ga4_report(conn, days: int = 30) -> dict[str, Any]:
    days = max(1, min(90, int(days)))
    g = cms_seo.get_global_seo(conn)
    prop_id = (g.get("ga4_property_id") or "").strip()
    sa = _service_account(conn)
    if not prop_id or not sa:
        return {
            "connected": False,
            "measurement_id_configured": bool(g.get("ga4_measurement_id")),
            "property_id_configured": bool(prop_id),
            "service_account_configured": bool(sa),
            "reason": (
                "Connect both a numeric GA4 Property ID and a Google Service Account JSON (with Viewer access on the "
                "GA4 property) to display live GA4 reports."
            ),
        }

    token = _google_access_token(sa, "https://www.googleapis.com/auth/analytics.readonly")
    endpoint = f"https://analyticsdata.googleapis.com/v1beta/properties/{prop_id}:runReport"
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    date_ranges = [{"startDate": f"{days}daysAgo", "endDate": "today"}]

    def run_report(payload: dict[str, Any]) -> list[dict[str, Any]]:
        r = requests.post(endpoint, headers=headers, json={"dateRanges": date_ranges, **payload}, timeout=20)
        if not r.ok:
            msg = ""
            try:
                msg = ((r.json() or {}).get("error") or {}).get("message") or ""
            except Exception:  # noqa: BLE001
                pass
            raise IntegrationError(msg or f"GA4 Data API error ({r.status_code}).")
        body = r.json() or {}
        dim_names = [d["name"] for d in (body.get("dimensionHeaders") or [])]
        met_names = [m["name"] for m in (body.get("metricHeaders") or [])]
        out = []
        for row in body.get("rows") or []:
            item: dict[str, Any] = {}
            for name, v in zip(dim_names, row.get("dimensionValues") or []):
                item[name] = v.get("value", "")
            for name, v in zip(met_names, row.get("metricValues") or []):
                raw_v = v.get("value", "0")
                item[name] = int(raw_v) if raw_v.isdigit() else float(raw_v)
            out.append(item)
        return out

    summary_rows = run_report({"metrics": [{"name": "totalUsers"}, {"name": "sessions"}, {"name": "screenPageViews"}, {"name": "conversions"}]})
    summary = summary_rows[0] if summary_rows else {"totalUsers": 0, "sessions": 0, "screenPageViews": 0, "conversions": 0}
    sources = run_report({"dimensions": [{"name": "sessionDefaultChannelGroup"}], "metrics": [{"name": "sessions"}, {"name": "totalUsers"}], "limit": 8})
    landing = run_report({"dimensions": [{"name": "landingPagePlusQueryString"}], "metrics": [{"name": "sessions"}, {"name": "screenPageViews"}], "limit": 10})
    devices = run_report({"dimensions": [{"name": "deviceCategory"}], "metrics": [{"name": "sessions"}], "limit": 5})
    geo = run_report({"dimensions": [{"name": "country"}], "metrics": [{"name": "totalUsers"}, {"name": "sessions"}], "limit": 10})
    events = run_report({
        "dimensions": [{"name": "eventName"}],
        "metrics": [{"name": "eventCount"}],
        "dimensionFilter": {
            "filter": {
                "fieldName": "eventName",
                "inListFilter": {
                    "values": ["sign_up", "login", "enquiry_submit", "contact_click", "whatsapp_click", "booking_action"]
                },
            }
        },
        "limit": 10,
    })

    return {
        "connected": True,
        "days": days,
        "property_id": prop_id,
        "summary": {
            "visitors": summary.get("totalUsers", 0),
            "sessions": summary.get("sessions", 0),
            "page_views": summary.get("screenPageViews", 0),
            "conversions": summary.get("conversions", 0),
        },
        "traffic_sources": sources,
        "top_landing_pages": landing,
        "devices": devices,
        "geography": geo,
        "conversion_events": events,
    }


# ------------------------------------------------------------------ Google Search Console
def fetch_search_console_status(conn) -> dict[str, Any]:
    g = cms_seo.get_global_seo(conn)
    base = g["resolved_base_url"]
    sitemap_url = f"{base}/sitemap.xml" if g.get("sitemap_enabled", True) else None
    sa = _service_account(conn)
    if not sa:
        return {
            "connected": False,
            "verification_meta_set": bool(g.get("google_verification")),
            "sitemap_url": sitemap_url,
            "sitemaps": [],
            "reason": "Search Console API is not connected. Add a Google Service Account JSON (with Search Console Full/Restricted user permission on the property) to inspect sitemaps and submit URLs.",
        }

    token = _google_access_token(sa, "https://www.googleapis.com/auth/webmasters")
    site_enc = quote(f"{base}/", safe="")
    res = requests.get(
        f"https://www.googleapis.com/webmasters/v3/sites/{site_enc}/sitemaps",
        headers={"Authorization": f"Bearer {token}"},
        timeout=15,
    )
    if not res.ok:
        raise IntegrationError(f"Search Console API returned HTTP {res.status_code} for {base}/.")
    sitemaps = (res.json() or {}).get("sitemap") or []
    return {
        "connected": True,
        "verification_meta_set": bool(g.get("google_verification")),
        "sitemap_url": sitemap_url,
        "sitemaps": sitemaps,
    }


def submit_search_console_sitemap(conn) -> dict[str, Any]:
    g = cms_seo.get_global_seo(conn)
    if not g.get("sitemap_enabled", True):
        raise IntegrationError("Sitemap is disabled in Sitemap Management.")
    sa = _service_account(conn)
    if not sa:
        raise IntegrationError("Google Service Account JSON is required to submit sitemaps to Search Console.")
    base = g["resolved_base_url"]
    sitemap_url = f"{base}/sitemap.xml"
    token = _google_access_token(sa, "https://www.googleapis.com/auth/webmasters")
    site_enc = quote(f"{base}/", safe="")
    sm_enc = quote(sitemap_url, safe="")
    res = requests.put(
        f"https://www.googleapis.com/webmasters/v3/sites/{site_enc}/sitemaps/{sm_enc}",
        headers={"Authorization": f"Bearer {token}"},
        timeout=15,
    )
    if not res.ok:
        raise IntegrationError(f"Search Console sitemap submission failed (HTTP {res.status_code}).")
    return {"ok": True, "submitted": sitemap_url}


# ------------------------------------------------------------------ IndexNow (Bing, Yandex, Naver, Seznam)
INDEXNOW_SENT_KEY = "indexnow_sent"  # {url: lastModified} last told to IndexNow


def indexnow_changed(conn, submit=None) -> int:
    """Tell IndexNow about public pages that are new or changed since the last ping (Bing feeds ChatGPT search,
    Copilot and DuckDuckGo). Nothing happens without a key or a public domain. Returns how many URLs were sent."""
    g = cms_seo.get_global_seo(conn)
    if not (g.get("indexnow_key") or "").strip():
        return 0
    entries = {e["url"]: str(e.get("lastModified") or "") for e in cms_seo.get_sitemap_entries(conn) if e.get("url")}
    sent = db.get_setting(conn, INDEXNOW_SENT_KEY) or {}
    fresh = [u for u, mod in entries.items() if sent.get(u) != mod]
    if not fresh:
        return 0
    try:
        (submit or submit_indexnow)(conn, fresh)
    except IntegrationError:
        return 0  # no public domain yet, or IndexNow refused: try again on a later pass
    db.set_setting(conn, INDEXNOW_SENT_KEY, {**sent, **{u: entries[u] for u in fresh}})
    return len(fresh)

def submit_indexnow(conn, urls: list[str] | None = None) -> dict[str, Any]:
    g = cms_seo.get_global_seo(conn)
    key = (g.get("indexnow_key") or "").strip()
    if not key:
        raise IntegrationError("Save an IndexNow key first under Analytics & Integrations.")
    base = g["resolved_base_url"].rstrip("/")
    parsed = urlparse(base)
    host = parsed.netloc
    if not host or "localhost" in host or "127.0.0.1" in host:
        raise IntegrationError("Set a public production canonical domain before submitting to IndexNow.")

    url_list = [u.strip() for u in (urls or []) if u and u.strip()]
    if not url_list:
        url_list = [e["url"] for e in cms_seo.get_sitemap_entries(conn) if e.get("url")]
    if not url_list:
        raise IntegrationError("No public URLs available to submit.")

    payload = {
        "host": host,
        "key": key,
        "keyLocation": f"{base}/indexnow-key.txt",
        "urlList": url_list[:10000],
    }
    try:
        res = requests.post(
            "https://api.indexnow.org/indexnow",
            json=payload,
            headers={"Content-Type": "application/json; charset=utf-8"},
            timeout=15,
        )
    except requests.RequestException as e:
        raise IntegrationError(f"IndexNow request failed: {e}") from e

    if res.status_code not in (200, 202):
        raise IntegrationError(f"IndexNow returned HTTP {res.status_code}: {(res.text or '')[:180]}")
    return {"ok": True, "status_code": res.status_code, "submitted_count": len(payload["urlList"]), "key_location": payload["keyLocation"]}
