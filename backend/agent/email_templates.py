"""The HTML look of every outgoing ApplyAlter email: the website's logo, brand colours and dark hero.

One shell (`_shell`) for all: logo row, a dark hero with the headline, a white body, a small footer. Most emails are a
list of blocks (`render_email_html`); the welcome email has its own hero and body. Everything is tables + inline
styles, so it holds up in Gmail, Apple Mail, Outlook and phone apps; the small <style> block only tightens it on
phones, so a mail app that drops it still shows a good email.
"""
from __future__ import annotations

import html
import re

_URL = re.compile(r"https?://[^\s<>\"']+")
_FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
_MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"

# The website's palettes (frontend/src/app/palettes.css, light): emails can't read CSS variables.
COLORS = {
    "slate": {"canvas": "#eef0f3", "surface": "#ffffff", "ink": "#151a23", "muted": "#5b6474", "border": "#e1e4ea",
              "deep": "#151a23", "on_deep": "#a7b0bf", "accent": "#4f46e5", "soft": "#e0e7ff", "mark": "#a5b4fc"},
    "forest": {"canvas": "#eaeee2", "surface": "#fbfcf7", "ink": "#1a2a20", "muted": "#5a6a5e", "border": "#d5ddc6",
               "deep": "#1c2b22", "on_deep": "#b4c2b0", "accent": "#1f7a4d", "soft": "#dcefd0", "mark": "#b9e58a"},
    "riso": {"canvas": "#e9dcc0", "surface": "#f7eedb", "ink": "#1f3a42", "muted": "#526569", "border": "#d8c8a6",
             "deep": "#24414a", "on_deep": "#c9bfa6", "accent": "#ae442c", "soft": "#f0d9c8", "mark": "#f2a88f"},
}
DANGER_ON_DEEP = "#fca5a5"

# The small line above the headline, where it tells the reader something the headline doesn't.
EYEBROWS = {
    "digest": "Your daily job search",
    "coin_reminder": "Reminder",
    "announcement": "From the ApplyAlter team",
    "alert": "Admin alert",
    "contact": "Contact form",
}

_TABLE = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
_FIT = '<table role="presentation" cellpadding="0" cellspacing="0" border="0"'


def colors(palette: str | None) -> dict:
    return COLORS.get(palette or "", COLORS["slate"])


def _e(value) -> str:
    return html.escape(str(value), quote=True)


def _lines(text: str, c: dict) -> str:
    """Escaped text with its line breaks kept and web addresses made clickable."""
    link = lambda m: (f'<a href="{m.group(0)}" style="color:{c["accent"]};text-decoration:underline;'  # noqa: E731
                      f'word-break:break-all;">{m.group(0)}</a>')
    return "<br>".join(_URL.sub(link, html.escape(line)) for line in str(text).splitlines())


# ------------------------------------------------------------------ parts
def _button(label: str, url: str, c: dict) -> str:
    return (f'{_FIT}><tr><td bgcolor="{c["accent"]}" style="border-radius:10px;background:{c["accent"]};">'
            f'<a href="{_e(url)}" style="display:inline-block;padding:15px 26px;font:700 16px/1.2 {_FONT};'
            f'color:#ffffff;text-decoration:none;">{_e(label)}</a></td></tr></table>')


def _panel(inner: str, c: dict, extra: str = "") -> str:
    return (f'{_TABLE} style="margin:0 0 20px;"><tr><td style="padding:18px 20px;background:{c["canvas"]};'
            f'border-radius:14px;{extra}">{inner}</td></tr></table>')


def _render_block(block: dict, c: dict, *, first: bool = True) -> str:
    """One block. `first`: no block of the same kind right before it (job cards draw a line between them)."""
    kind = block.get("type", "p")
    text = block.get("text", "")
    if kind == "p":
        return f'<p style="margin:0 0 18px;font:16px/1.6 {_FONT};color:{c["ink"]};">{_lines(text, c)}</p>'
    if kind == "muted":
        return f'<p style="margin:0 0 18px;font:14px/1.6 {_FONT};color:{c["muted"]};">{_lines(text, c)}</p>'
    if kind == "section_label":
        return f'<p style="margin:14px 0 0;font:700 18px/1.3 {_FONT};color:{c["ink"]};">{_e(text)}</p>'
    if kind == "bullets":
        rows = "".join(
            f'<tr><td width="18" valign="top" style="padding:4px 0;font:16px/1.55 {_FONT};color:{c["accent"]};">'
            f'&bull;</td><td style="padding:4px 0;font:16px/1.55 {_FONT};color:{c["ink"]};">{_lines(i, c)}</td></tr>'
            for i in block.get("items", []))
        return f'{_TABLE} style="margin:0 0 18px;">{rows}</table>'
    if kind == "button":
        out = f'<div style="padding:4px 0 22px;">{_button(block["label"], block["url"], c)}</div>'
        if block.get("fallback", True):
            out += (f'<p style="margin:0 0 18px;font:13px/1.6 {_FONT};color:{c["muted"]};">Button not working? Open '
                    f'this link:<br>{_lines(block["url"], c)}</p>')
        return out
    if kind == "choices":  # answers to click, each its own link: [(label, url)]
        rows = "".join(
            f'<tr><td style="padding:0 0 8px;"><a href="{_e(url)}" style="display:block;padding:13px 16px;border:1px solid '
            f'{c["border"]};border-radius:10px;font:600 15px/1.35 {_FONT};color:{c["ink"]};text-decoration:none;">'
            f'{_e(label)}</a></td></tr>' for label, url in block.get("items", []))
        return f'{_TABLE} style="margin:0 0 18px;">{rows}</table>'
    if kind == "secondary_link":
        return (f'<p style="margin:0 0 18px;font:600 15px/1.4 {_FONT};"><a href="{_e(block["url"])}" '
                f'style="color:{c["accent"]};text-decoration:none;">{_e(block["label"])} &rarr;</a></p>')
    if kind == "highlight":
        title = block.get("title")
        head = f'<p style="margin:0 0 4px;font:700 17px/1.35 {_FONT};color:{c["ink"]};">{_e(title)}</p>' if title else ""
        return _panel(f'{head}<p style="margin:0;font:15px/1.6 {_FONT};color:{c["muted"]};">{_lines(text, c)}</p>', c)
    if kind == "otp":  # a one-time code: big, spaced digits the reader types back in
        return (f'{_TABLE} style="margin:0 0 20px;"><tr><td align="center" style="padding:24px 12px 24px 22px;'
                f'background:{c["soft"]};border-radius:14px;font:700 34px/1 {_MONO};letter-spacing:10px;'
                f'color:{c["ink"]};">{_e(text)}</td></tr></table>')
    if kind == "code":  # a log or traceback
        return _panel(f'<pre style="margin:0;font:12px/1.55 {_MONO};color:{c["ink"]};white-space:pre-wrap;'
                      f'word-break:break-word;">{_e(text)}</pre>', c)
    if kind == "quote":  # someone else's words
        return _panel(f'<p style="margin:0;font:16px/1.65 {_FONT};color:{c["ink"]};">{_lines(text, c)}</p>', c)
    if kind == "kv":
        rows = "".join(
            f'<tr><td width="64" valign="top" style="padding:5px 14px 5px 0;font:14px/1.5 {_FONT};color:{c["muted"]};">'
            f'{_e(k)}</td><td style="padding:5px 0;font:600 14px/1.5 {_FONT};color:{c["ink"]};word-break:break-word;">'
            f'{_lines(v, c)}</td></tr>' for k, v in block.get("rows", []))
        return f'{_TABLE} style="margin:0 0 18px;">{rows}</table>'
    if kind == "job_card":
        url, label = block.get("link_url"), block.get("link_label")
        title = _e(block.get("title", ""))
        if url:
            title = f'<a href="{_e(url)}" style="color:{c["ink"]};text-decoration:none;">{title}</a>'
        # the pill sits on its own line: beside a long job title it would squeeze it on a phone
        pill = (f'<p style="margin:0 0 8px;"><span style="display:inline-block;padding:4px 10px;border-radius:999px;'
                f'background:{c["soft"]};font:600 12px/1.3 {_FONT};color:{c["accent"]};">{_e(block["pill"])}</span></p>'
                if block.get("pill") else "")
        summary = (f'<p style="margin:8px 0 0;font:14px/1.55 {_FONT};color:{c["muted"]};">{_e(block["summary"])}</p>'
                   if block.get("summary") else "")
        link = (f'<p style="margin:10px 0 0;font:600 14px/1.4 {_FONT};"><a href="{_e(url)}" style="color:{c["accent"]};'
                f'text-decoration:none;">{_e(label)} &rarr;</a></p>' if url and label else "")
        line = "" if first else f"border-top:1px solid {c['border']};"
        return (f'{_TABLE}><tr><td style="padding:20px 0;{line}">{pill}'
                f'<p style="margin:0;font:700 17px/1.35 {_FONT};color:{c["ink"]};">{title}</p>'
                f'<p style="margin:4px 0 0;font:14px/1.45 {_FONT};color:{c["muted"]};">{_e(block.get("meta", ""))}</p>'
                f"{summary}{link}</td></tr></table>")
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


# ------------------------------------------------------------------ the shell
def _shell(c: dict, app_url: str, subject: str, preview: str, hero: str, body_rows: str,
           footer: list[str] | None) -> str:
    app = _e(app_url)
    foot = "".join(f'<p style="margin:0 0 6px;">{line}</p>' for line in (footer or []))
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">'
        f"<title>{_e(subject)}</title><style>@media (max-width:520px){{.pad{{padding-left:24px!important;"
        "padding-right:24px!important}.big{font-size:32px!important}.head{font-size:25px!important}}</style></head>"
        f'<body style="margin:0;padding:0;background:{c["canvas"]};">'
        # The grey line an inbox shows after the subject
        f'<div style="display:none;max-height:0;overflow:hidden;">{_e(preview)}</div>'
        f'{_TABLE} style="background:{c["canvas"]};"><tr><td align="center" style="padding:28px 12px 36px;">'
        f'{_TABLE} style="max-width:580px;">'
        # Logo (the site's own icon) + wordmark; text, so the name shows with images off
        f'<tr><td style="padding:0 4px 18px;">{_FIT}><tr><td><a href="{app}"><img src="{app}/icon-192.png" width="34" '
        'height="34" alt="" style="display:block;border:0;"></a></td>'
        f'<td style="padding-left:8px;font:800 21px/1 {_FONT};letter-spacing:-0.03em;">'
        f'<a href="{app}" style="color:{c["ink"]};text-decoration:none;">applyalter</a></td></tr></table></td></tr>'
        f'<tr><td>{_TABLE} style="background:{c["surface"]};border-radius:18px;overflow:hidden;">'
        f"{hero}{body_rows}</table></td></tr>"
        f'<tr><td style="padding:20px 4px 0;font:12px/1.6 {_FONT};color:{c["muted"]};">{foot}</td></tr>'
        "</table></td></tr></table></body></html>"
    )


def _hero(c: dict, inner: str, padding: str) -> str:
    return (f'<tr><td class="pad" bgcolor="{c["deep"]}" style="padding:{padding};background:{c["deep"]};'
            f'border-radius:18px 18px 0 0;">{inner}</td></tr>')


def render_email_html(
    subject: str,
    text: str,
    *,
    button: tuple[str, str] | None = None,
    footer: list[str] | None = None,
    kind: str = "",
    template: dict | None = None,
    app_url: str = "https://applyalter.in",
    palette: str | None = None,
) -> str:
    """An email's HTML. `template`: headline, subtitle, eyebrow, preview, blocks; without one, the plain text becomes
    the blocks and the subject the headline. {"layout": "welcome"} picks the welcome email."""
    spec, c = template or {}, colors(palette)
    if spec.get("layout") == "welcome":
        return _welcome(subject, spec, footer, app_url, c)
    subtitle = spec.get("subtitle")
    eyebrow = spec.get("eyebrow", EYEBROWS.get(kind))  # "" = none
    blocks = spec["blocks"] if spec.get("blocks") is not None else blocks_from_text(text, button)

    hero = ""
    if eyebrow:
        color = DANGER_ON_DEEP if kind == "alert" else c["mark"]
        hero += f'<p style="margin:0 0 10px;font:600 14px/1.4 {_FONT};color:{color};">{_e(eyebrow)}</p>'
    hero += (f'<h1 class="head" style="margin:0;font:800 29px/1.22 {_FONT};letter-spacing:-0.025em;color:#ffffff;">'
             f'{_e(spec.get("headline") or subject)}</h1>')
    if subtitle:
        hero += f'<p style="margin:10px 0 0;font:16px/1.55 {_FONT};color:{c["on_deep"]};">{_e(subtitle)}</p>'

    body = "".join(_render_block(b, c, first=i == 0 or blocks[i - 1].get("type") != b.get("type"))
                   for i, b in enumerate(blocks))
    preview = spec.get("preview") or subtitle or next(
        (b["text"] for b in blocks if b.get("type") in ("p", "highlight") and len(b.get("text", "")) > 20), "")
    # a job list brings its own space above the first job
    top = 12 if blocks and blocks[0].get("type") == "job_card" else 30
    return _shell(c, app_url, subject, preview, _hero(c, hero, "34px 40px 32px"),
                  f'<tr><td class="pad" style="padding:{top}px 40px 14px;">{body}</td></tr>', footer)


def _welcome(subject: str, spec: dict, footer: list[str] | None, app_url: str, c: dict) -> str:
    """spec: name, intro, preview, cta (label, url), steps [(title, text, link label or "", url or "")],
    sparks None or {"count", "text", "costs": [(what, sparks)]}."""
    steps = ""
    for n, (title, text, label, url) in enumerate(spec["steps"], 1):
        line = f"border-top:1px solid {c['border']};" if n > 1 else ""
        link = (f'<br><a href="{_e(url)}" style="display:inline-block;padding-top:6px;font-weight:600;'
                f'color:{c["accent"]};text-decoration:none;">{_e(label)} &rarr;</a>' if label else "")
        steps += (
            f'<tr><td width="36" valign="top" style="padding:18px 14px 18px 0;{line}">'
            f'{_FIT}><tr><td width="32" height="32" align="center" style="width:32px;height:32px;border-radius:16px;'
            f'background:{c["soft"]};font:700 14px/32px {_FONT};color:{c["accent"]};">{n}</td></tr></table></td>'
            f'<td valign="top" style="padding:18px 0;{line}font:15px/1.55 {_FONT};color:{c["muted"]};">'
            f'<b style="font-size:16px;color:{c["ink"]};">{_e(title)}</b><br>{_e(text)}{link}</td></tr>'
        )
    sparks = ""
    if gift := spec.get("sparks"):
        costs = "".join(
            f'<tr><td style="padding:5px 0;font:14px/1.4 {_FONT};color:{c["ink"]};">{_e(what)}</td>'
            f'<td align="right" style="padding:5px 0;font:600 14px/1.4 {_FONT};color:{c["ink"]};white-space:nowrap;">'
            f'{n} spark{"" if n == 1 else "s"}</td></tr>' for what, n in gift["costs"])
        sparks = f'<tr><td class="pad" style="padding:0 40px 12px;">' + _panel(
            f'<p style="margin:0;font:800 24px/1.2 {_FONT};letter-spacing:-0.02em;color:{c["ink"]};">'
            f'{gift["count"]} free spark{"" if gift["count"] == 1 else "s"}</p>'
            f'<p style="margin:4px 0 12px;font:14px/1.55 {_FONT};color:{c["muted"]};">{_e(gift["text"])}</p>'
            f"{_TABLE}>{costs}</table>", c) + "</td></tr>"
    # The slogan with "applied" struck through, as on the site
    hero = (
        f'<p style="margin:0 0 16px;font:600 15px/1.4 {_FONT};color:{c["mark"]};">Welcome, {_e(spec["name"])}</p>'
        f'<h1 class="big" style="margin:0 0 18px;font:800 42px/1.12 {_FONT};letter-spacing:-0.035em;color:#ffffff;">'
        f'Don&rsquo;t get <span style="color:{c["on_deep"]};text-decoration:line-through;">applied</span>,<br>'
        f'get <span style="border-bottom:4px solid {c["accent"]};">shortlisted.</span></h1>'
        f'<p style="margin:0 0 26px;font:16px/1.6 {_FONT};color:{c["on_deep"]};">{_e(spec["intro"])}</p>'
        + _button(*spec["cta"], c)
    )
    return _shell(c, app_url, subject, spec["preview"], _hero(c, hero, "44px 40px 42px"),
                  f'<tr><td class="pad" style="padding:20px 40px 18px;">{_TABLE}>{steps}</table></td></tr>{sparks}',
                  footer)
