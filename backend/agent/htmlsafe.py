"""Make admin-written HTML (blog posts, CMS pages) safe to show to every visitor.

The public site renders this HTML as-is, so a script in it would run for every reader (and an admin account
taken over would become a way to attack all users). Kept: normal article formatting, images, tables, links and
YouTube embeds. Removed: scripts, event handlers (onclick=...), javascript: links, forms, frames other than
YouTube, SVG/MathML, <style> blocks and anything else not on the lists below.
"""
from __future__ import annotations

import html
import re
from html.parser import HTMLParser
from urllib.parse import urlparse

TAGS = {
    "a", "abbr", "b", "blockquote", "br", "caption", "cite", "code", "col", "colgroup", "dd", "del", "details",
    "div", "dl", "dt", "em", "figcaption", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "iframe",
    "img", "ins", "kbd", "li", "mark", "ol", "p", "pre", "q", "s", "small", "span", "strong", "sub", "summary",
    "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
}
VOID = {"br", "col", "hr", "img"}
# Dropped together with everything inside them.
DROP_WITH_CONTENT = {"script", "style", "template", "noscript", "object", "embed", "form", "textarea", "select",
                     "button", "svg", "math", "head", "title", "frameset", "frame", "applet"}

GLOBAL_ATTRS = {"class", "id", "title", "style", "dir", "lang"}
TAG_ATTRS = {
    "a": {"href", "target", "rel", "name"},
    "img": {"src", "alt", "width", "height", "loading"},
    "td": {"colspan", "rowspan", "align"},
    "th": {"colspan", "rowspan", "scope", "align"},
    "col": {"span"},
    "colgroup": {"span"},
    "ol": {"start", "type", "reversed"},
    "iframe": {"src", "width", "height", "title", "allow", "allowfullscreen", "loading", "frameborder"},
    "details": {"open"},
}
URL_ATTRS = {"href", "src"}
YOUTUBE_EMBED = re.compile(r"^https://(www\.)?(youtube\.com|youtube-nocookie\.com)/embed/[\w-]+", re.I)
DATA_IMAGE = re.compile(r"^data:image/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$", re.I)
# CSS that can load or run things (old IE expression(), url(javascript:...), behaviors).
BAD_STYLE = re.compile(r"expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|@import", re.I)


def _safe_url(tag: str, attr: str, value: str) -> bool:
    v = value.strip()
    # Browsers ignore control characters and whitespace inside a scheme ("java\tscript:"), so compare without them.
    squashed = re.sub(r"[\x00-\x20]+", "", v).lower()
    if tag == "iframe":
        return bool(YOUTUBE_EMBED.match(v))
    if tag == "img" and attr == "src" and squashed.startswith("data:"):
        return bool(DATA_IMAGE.match(v))
    if v.startswith(("#", "?")) or (v.startswith("/") and not v.startswith("//")):
        return True
    if v.startswith("//"):
        return False
    scheme = urlparse(squashed).scheme
    if not scheme:
        return ":" not in squashed.split("/", 1)[0]  # plain relative path like "guide.html"
    return scheme in ("http", "https", "mailto", "tel")


class _Sanitizer(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.drop_depth = 0
        self.drop_tag: str | None = None

    def _attrs(self, tag: str, attrs) -> str:
        allowed = GLOBAL_ATTRS | TAG_ATTRS.get(tag, set())
        parts = []
        has_blank = False
        for name, value in attrs:
            name = (name or "").lower()
            if name not in allowed or name.startswith("on"):
                continue
            value = value or ""
            if name in URL_ATTRS and not _safe_url(tag, name, value):
                continue
            if name == "style" and BAD_STYLE.search(value):
                continue
            if name == "target":
                has_blank = value == "_blank"
            parts.append(f' {name}="{html.escape(value, quote=True)}"' if value or name not in ("allowfullscreen", "reversed", "open") else f" {name}")
        if tag == "a" and has_blank and not any(p.startswith(" rel=") for p in parts):
            parts.append(' rel="noopener noreferrer"')
        return "".join(parts)

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if self.drop_depth:
            if tag == self.drop_tag:
                self.drop_depth += 1
            return
        if tag in DROP_WITH_CONTENT:
            self.drop_tag, self.drop_depth = tag, 1
            return
        if tag not in TAGS:
            return
        if tag == "iframe" and not any(n == "src" and _safe_url("iframe", "src", v or "") for n, v in attrs):
            self.drop_tag, self.drop_depth = tag, 1  # a non-YouTube frame: drop it and its fallback text
            return
        self.out.append(f"<{tag}{self._attrs(tag, attrs)}>")

    def handle_startendtag(self, tag, attrs):
        tag = tag.lower()
        if self.drop_depth or tag in DROP_WITH_CONTENT or tag not in TAGS:
            return
        if tag in VOID:
            self.out.append(f"<{tag}{self._attrs(tag, attrs)}>")
        else:
            self.handle_starttag(tag, attrs)
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        tag = tag.lower()
        if self.drop_depth:
            if tag == self.drop_tag:
                self.drop_depth -= 1
                if not self.drop_depth:
                    self.drop_tag = None
            return
        if tag in TAGS and tag not in VOID:
            self.out.append(f"</{tag}>")

    def handle_data(self, data):
        if not self.drop_depth:
            self.out.append(html.escape(data, quote=False))

    # Comments, <!DOCTYPE>, processing instructions and CDATA are dropped (IE conditional comments ran code).
    def handle_comment(self, data):
        pass

    def handle_decl(self, decl):
        pass

    def handle_pi(self, data):
        pass

    def unknown_decl(self, data):
        pass


def sanitize(raw: str) -> str:
    """Admin-written HTML with everything that could run code removed. Plain formatting is kept as written."""
    p = _Sanitizer()
    p.feed(raw or "")
    p.close()
    return "".join(p.out)
