"""Monochrome HTML email layout & component builders for all outgoing ApplyAlter emails.

All styles are inline and table-based so every email renders reliably across Gmail, Apple Mail, Outlook,
and mobile mail apps, matching ApplyAlter's black-and-white editorial UI.
"""
from __future__ import annotations

import html
import re

_URL = re.compile(r"https?://[^\s<>\"']+")
_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
_MONO = "ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,'Liberation Mono',monospace"

# Monochrome palette matching the ApplyAlter web app
CANVAS = "#f4f4f5"
SURFACE = "#ffffff"
SUB = "#fafafa"
INK = "#0a0a0a"
TEXT = "#27272a"
MUTED = "#71717a"
BORDER = "#e4e4e7"

PILL_TONES = {
    "neutral": ("#f4f4f5", "#e4e4e7", "#52525b"),
    "dark": (INK, INK, "#ffffff"),
    "danger": ("#fef2f2", "#fecaca", "#b91c1c"),
    "success": ("#f0fdf4", "#bbf7d0", "#15803d"),
}

DEFAULT_BADGES: dict[str, tuple[str, str]] = {
    "digest": ("Daily Shortlist", "neutral"),
    "verify": ("Verification", "neutral"),
    "reset": ("Security", "neutral"),
    "coin_reminder": ("Reminder", "neutral"),
    "alert": ("Admin Alert", "danger"),
    "announcement": ("Product Update", "neutral"),
    "contact": ("Support Inbox", "neutral"),
    "test": ("Diagnostics", "neutral"),
}


def linkify(escaped: str) -> str:
    return _URL.sub(
        lambda m: f'<a href="{m.group(0)}" style="color:{INK};text-decoration:underline;word-break:break-all;">'
                  f"{m.group(0)}</a>",
        escaped,
    )


def _esc_lines(text: str) -> str:
    return "<br>".join(linkify(html.escape(line)) for line in text.splitlines())


def _pill(label: str, tone: str = "neutral") -> str:
    bg, bdr, fg = PILL_TONES.get(tone, PILL_TONES["neutral"])
    return (
        f'<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:{bg};'
        f'border:1px solid {bdr};font:600 11px/1.2 {_FONT};color:{fg};white-space:nowrap;">'
        f"{html.escape(label)}</span>"
    )


def _render_button(label: str, url: str, *, fallback: bool = True) -> str:
    safe_url = html.escape(url, quote=True)
    btn = (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 12px;">'
        "<tr><td>"
        f'<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;"><tr>'
        f'<td align="center" style="border-radius:10px;background:{INK};">'
        f'<a href="{safe_url}" style="display:block;padding:13px 22px;font:600 14px/1.2 {_FONT};'
        f'color:#ffffff;text-decoration:none;border-radius:10px;text-align:center;">'
        f"{html.escape(label)}</a></td></tr></table>"
        "</td></tr></table>"
    )
    if not fallback:
        return btn
    return btn + (
        f'<p style="margin:0 0 14px;font:12px/1.5 {_FONT};color:{MUTED};word-break:break-all;">'
        f"Or open this link: {linkify(html.escape(url))}</p>"
    )


def _render_block(block: dict) -> str:
    kind = block.get("type", "p")
    if kind == "p":
        return f'<p style="margin:0 0 14px;font:15px/1.6 {_FONT};color:{TEXT};">{_esc_lines(block.get("text", ""))}</p>'
    if kind == "muted":
        return f'<p style="margin:0 0 14px;font:13px/1.55 {_FONT};color:{MUTED};">{_esc_lines(block.get("text", ""))}</p>'
    if kind == "section_label":
        return (
            f'<p style="margin:18px 0 8px;font:700 12px/1.3 {_FONT};letter-spacing:0.04em;'
            f'text-transform:uppercase;color:{MUTED};">{html.escape(block.get("text", ""))}</p>'
        )
    if kind == "bullets":
        rows = "".join(
            f'<tr><td valign="top" style="padding:3px 8px 3px 0;font:14px/1.5 {_FONT};color:{INK};">&ndash;</td>'
            f'<td style="padding:3px 0;font:14px/1.55 {_FONT};color:{TEXT};">{_esc_lines(item)}</td></tr>'
            for item in block.get("items", [])
        )
        return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">{rows}</table>'
    if kind == "button":
        return _render_button(block["label"], block["url"], fallback=bool(block.get("fallback", True)))
    if kind == "secondary_link":
        safe_url = html.escape(block["url"], quote=True)
        return (
            f'<p style="margin:4px 0 14px;text-align:center;font:13px/1.4 {_FONT};">'
            f'<a href="{safe_url}" style="color:{MUTED};text-decoration:underline;">'
            f'{html.escape(block["label"])}</a></p>'
        )
    if kind == "highlight":
        tone = block.get("tone", "neutral")
        if tone == "success":
            bg, bdr, fg = "#f0fdf4", "#bbf7d0", "#166534"
        elif tone == "danger":
            bg, bdr, fg = "#fef2f2", "#fecaca", "#991b1b"
        else:
            bg, bdr, fg = SUB, BORDER, TEXT
        title = block.get("title")
        head = (
            f'<p style="margin:0 0 4px;font:600 13px/1.4 {_FONT};color:{fg if tone != "neutral" else INK};">'
            f"{html.escape(title)}</p>"
            if title else ""
        )
        body = f'<p style="margin:0;font:14px/1.55 {_FONT};color:{fg};">{_esc_lines(block.get("text", ""))}</p>'
        return (
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px;">'
            f'<tr><td style="padding:14px 16px;background:{bg};border:1px solid {bdr};border-radius:12px;">'
            f"{head}{body}</td></tr></table>"
        )
    if kind == "code":
        # a one-time code: big, spaced digits the reader types back in
        return (
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;">'
            f'<tr><td align="center" style="padding:18px 16px;background:{SUB};border:1px solid {BORDER};border-radius:12px;'
            f'font:700 32px/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:10px;color:{INK};">'
            f'{html.escape(str(block.get("text", "")))}</td></tr></table>'
        )
    if kind == "quote":
        return (
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px;">'
            f'<tr><td style="padding:14px 16px;background:{SURFACE};border:1px solid {BORDER};'
            f'border-left:3px solid {INK};border-radius:10px;font:14px/1.6 {_FONT};color:{TEXT};">'
            f'{_esc_lines(block.get("text", ""))}</td></tr></table>'
        )
    if kind == "kv":
        rows = "".join(
            f'<tr><td valign="top" style="padding:3px 10px 3px 0;font:600 12px/1.5 {_FONT};color:{MUTED};'
            f'white-space:nowrap;">{html.escape(k)}</td>'
            f'<td style="padding:3px 0;font:13px/1.5 {_FONT};color:{INK};word-break:break-word;">'
            f"{_esc_lines(v)}</td></tr>"
            for k, v in block.get("rows", [])
        )
        return (
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 14px;">'
            f'<tr><td style="padding:12px 16px;background:{SUB};border:1px solid {BORDER};border-radius:12px;">'
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows}</table>'
            f"</td></tr></table>"
        )
    if kind == "code":
        return (
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px;">'
            f'<tr><td style="padding:12px 14px;background:{SUB};border:1px solid {BORDER};border-radius:12px;">'
            f'<pre style="margin:0;font:12px/1.5 {_MONO};color:{TEXT};white-space:pre-wrap;word-break:break-word;">'
            f'{html.escape(block.get("text", ""))}</pre></td></tr></table>'
        )
    if kind == "job_card":
        title = html.escape(block.get("title", ""))
        meta = html.escape(block.get("meta", ""))
        pill = block.get("pill")
        summary = block.get("summary")
        link_label = block.get("link_label")
        link_url = block.get("link_url")
        pill_html = _pill(pill, "dark") if pill else ""
        summary_html = (
            f'<p style="margin:6px 0 0;font:13px/1.5 {_FONT};color:{TEXT};">{html.escape(summary)}</p>'
            if summary else ""
        )
        link_html = (
            f'<p style="margin:8px 0 0;font:600 12px/1.3 {_FONT};">'
            f'<a href="{html.escape(link_url, quote=True)}" style="color:{INK};text-decoration:underline;">'
            f"{html.escape(link_label)}</a></p>"
            if link_label and link_url else ""
        )
        return (
            '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px;">'
            f'<tr><td style="padding:14px 16px;background:{SURFACE};border:1px solid {BORDER};border-radius:12px;">'
            '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
            f'<td valign="top" style="font:700 15px/1.35 {_FONT};color:{INK};">{title}</td>'
            f'<td valign="top" align="right" style="padding-left:10px;">{pill_html}</td>'
            "</tr></table>"
            f'<p style="margin:3px 0 0;font:13px/1.4 {_FONT};color:{MUTED};">{meta}</p>'
            f"{summary_html}{link_html}"
            "</td></tr></table>"
        )
    return ""


def blocks_from_text(text: str, button: tuple[str, str] | None = None) -> list[dict]:
    blocks: list[dict] = []
    for para in re.split(r"\n\s*\n", text.strip()):
        stripped = para.strip()
        if not stripped:
            continue
        if button and stripped == button[1]:
            blocks.append({"type": "button", "label": button[0], "url": button[1], "fallback": True})
            continue
        lines = stripped.splitlines()
        if len(lines) > 1 and all(line.lstrip().startswith("- ") for line in lines):
            blocks.append({"type": "bullets", "items": [line.lstrip()[2:].strip() for line in lines]})
            continue
        blocks.append({"type": "p", "text": stripped})
    return blocks


def render_email_html(
    subject: str,
    text: str,
    *,
    button: tuple[str, str] | None = None,
    footer: list[str] | None = None,
    kind: str = "",
    template: dict | None = None,
) -> str:
    """Render an ApplyAlter email inside the unified monochrome card shell."""
    spec = template or {}
    badge = spec.get("badge") or DEFAULT_BADGES.get(kind)
    badge_html = _pill(badge[0], badge[1]) if badge else ""
    headline = spec.get("headline")
    subtitle = spec.get("subtitle")
    blocks = spec.get("blocks") if spec.get("blocks") is not None else blocks_from_text(text, button)

    head_html = ""
    if headline:
        head_html += (
            f'<h1 style="margin:0 0 {"6px" if subtitle else "14px"};'
            f'font:700 22px/1.25 {_FONT};letter-spacing:-0.02em;color:{INK};">{html.escape(headline)}</h1>'
        )
    if subtitle:
        head_html += (
            f'<p style="margin:0 0 16px;font:14px/1.5 {_FONT};color:{MUTED};">{html.escape(subtitle)}</p>'
        )

    body_html = head_html + "".join(_render_block(b) for b in blocks)
    foot = "".join(f'<p style="margin:0 0 6px;">{line}</p>' for line in (footer or []))

    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">'
        f"<title>{html.escape(subject)}</title></head>"
        f'<body style="margin:0;padding:0;background:{CANVAS};">'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{CANVAS};">'
        '<tr><td align="center" style="padding:28px 12px;">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        f'style="max-width:560px;background:{SURFACE};border:1px solid {BORDER};border-radius:16px;">'
        # Brand header with monochrome sparkle badge + optional template pill
        f'<tr><td style="padding:22px 26px 16px;border-bottom:1px solid {BORDER};">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>'
        '<td valign="middle">'
        '<table role="presentation" cellpadding="0" cellspacing="0"><tr>'
        f'<td align="center" valign="middle" width="28" height="28" '
        f'style="width:28px;height:28px;background:{INK};border-radius:7px;color:#ffffff;'
        f'font:700 14px/28px {_FONT};text-align:center;">&#10022;</td>'
        f'<td valign="middle" style="padding-left:10px;font:700 17px/1.2 {_FONT};'
        f'letter-spacing:-0.01em;color:{INK};">ApplyAlter</td>'
        "</tr></table>"
        "</td>"
        f'<td valign="middle" align="right">{badge_html}</td>'
        "</tr></table>"
        "</td></tr>"
        # Main content
        f'<tr><td style="padding:24px 26px 10px;">{body_html}</td></tr>'
        # Footer
        f'<tr><td style="padding:16px 26px 22px;border-top:1px solid {BORDER};'
        f'font:12px/1.55 {_FONT};color:{MUTED};">{foot}</td></tr>'
        "</table></td></tr></table></body></html>"
    )
