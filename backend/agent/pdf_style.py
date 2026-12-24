"""The look of an uploaded PDF resume, read from the file, so a tailored resume can be drawn in "their design"
(decided 2026-12-20, "Mera design"). A PDF can't be edited in place (text sits at fixed spots and only the letters
it used are embedded), so we measure it instead and pdf.py draws the tailored resume with these numbers:

  fonts      body / heading family, matched to a bundled open font (agent/fonts/match, all OFL): Calibri -> Carlito,
             Cambria -> Caladea, Arial/Helvetica -> Arimo, Times -> Tinos, Georgia -> Gelasio, Garamond -> EB
             Garamond, and Lato, Roboto, Open Sans, Montserrat, Poppins, Inter, Source Sans, Merriweather, Raleway
             as themselves; anything else -> the closest serif or sans
  sizes      name, headline, contact, heading, title, body (pt)
  lead       body line height (from the gap between body lines)
  align      header centred or left; headings in capitals or not; a rule under headings or not
  colours    name, headings, rule
  margins    left/right and top

read() never raises for a readable PDF: what it can't measure stays at the Classic value.
"""
from __future__ import annotations

import io
import re
import statistics
from collections import Counter
from pathlib import Path

from .docx_fill import section_of

FONT_DIR = Path(__file__).resolve().parent / "fonts"
MATCH_DIR = FONT_DIR / "match"

# name fragment (lower case, no spaces/dashes) -> bundled family
_FAMILIES = [
    ("calibri", "Carlito"), ("carlito", "Carlito"), ("cambria", "Caladea"), ("caladea", "Caladea"),
    ("arial", "Arimo"), ("helvetica", "Arimo"), ("arimo", "Arimo"), ("liberationsans", "Arimo"),
    ("timesnewroman", "Tinos"), ("times", "Tinos"), ("tinos", "Tinos"), ("liberationserif", "Tinos"),
    ("georgia", "Gelasio"), ("gelasio", "Gelasio"), ("garamond", "EBGaramond"),
    ("lato", "Lato"), ("roboto", "Roboto"), ("opensans", "OpenSans"), ("segoe", "OpenSans"), ("verdana", "OpenSans"),
    ("tahoma", "OpenSans"), ("montserrat", "Montserrat"), ("poppins", "Poppins"), ("inter", "Inter"),
    ("aptos", "Inter"), ("sourcesans", "SourceSans3"), ("merriweather", "Merriweather"), ("raleway", "Raleway"),
    ("dmsans", "DMSans"), ("plusjakarta", "PlusJakartaSans"), ("geist", "Geist"), ("newsreader", "Newsreader"),
]
_SERIF_HINT = re.compile(r"serif(?!.*sans)|times|roman|georgia|garamond|cambria|book|palatino|minion|baskerville|"
                         r"caslon|bodoni|didot|playfair|lora|crimson|spectral|charter|libre", re.I)
_BOLD_HINT = re.compile(r"bold|black|heavy|semi|demi|medium|-sb|-b$|,b", re.I)

# the main resume fonts (agent/fonts) can be matched too; Newsreader is only cut in SemiBold, so its body is DM Sans
_MAIN = {"DMSans": ("DMSans-Regular", "DMSans-SemiBold"), "PlusJakartaSans": ("PlusJakartaSans-Regular", "PlusJakartaSans-SemiBold"),
         "Geist": ("Geist-Regular", "Geist-SemiBold"), "Newsreader": ("DMSans-Regular", "Newsreader-SemiBold")}

DEFAULT = {
    "body_family": "Arimo", "head_family": "Arimo",
    "sizes": {"name": 22.0, "headline": 11.5, "contact": 9.0, "heading": 11.0, "title": 10.5, "meta": 9.5, "body": 10.0},
    "lead": 1.35, "align": "C", "upper": True, "rule": True,
    "name_color": (24, 24, 27), "heading_color": (24, 24, 27), "rule_color": (200, 200, 200),
    "margin_x": 48.0, "margin_y": 44.0, "read": False,
}


def family_for(base_font: str) -> str:
    """A bundled family for a PDF font name like "ABCDEF+Calibri-Bold" or "TimesNewRomanPS-BoldMT"."""
    name = re.sub(r"^[A-Z]{6}\+", "", base_font or "").lstrip("/")
    key = re.sub(r"[\s_\-,]", "", name).lower()
    for frag, fam in _FAMILIES:
        if frag in key:
            return fam
    return "Tinos" if _SERIF_HINT.search(name) else "Arimo"


def font_files(family: str) -> tuple[Path, Path]:
    """(regular, bold) TTF paths of a bundled family."""
    if family in _MAIN:
        reg, bold = _MAIN[family]
        return FONT_DIR / f"{reg}.ttf", FONT_DIR / f"{bold}.ttf"
    reg, bold = MATCH_DIR / f"{family}-Regular.ttf", MATCH_DIR / f"{family}-Bold.ttf"
    if not reg.exists():
        reg, bold = MATCH_DIR / "Arimo-Regular.ttf", MATCH_DIR / "Arimo-Bold.ttf"
    return reg, bold


def _mul(m, n):
    """3x2 affine matrices as PDF lists [a b c d e f]: m then n."""
    a, b, c, d, e, f = m
    A, B, C, D, E, F = n
    return [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F]


def _pt(cm, x, y):
    return cm[0] * x + cm[2] * y + cm[4], cm[1] * x + cm[3] * y + cm[5]


def _rgb(vals) -> tuple[int, int, int]:
    return tuple(max(0, min(255, round(float(v) * 255))) for v in vals)  # type: ignore[return-value]


def _spans(page) -> tuple[list[dict], list[float], float, float]:
    W, H = float(page.mediabox.width), float(page.mediabox.height)
    spans: list[dict] = []
    rules: list[float] = []
    st = {"fill": (0, 0, 0), "m": None}

    def before(op, args, cm, tm):
        o = op.decode("latin-1") if isinstance(op, bytes) else str(op)
        try:
            if o in ("rg", "sc", "scn") and len(args) == 3:
                st["fill"] = _rgb(args)
            elif o == "g" and len(args) == 1:
                st["fill"] = _rgb([args[0]] * 3)
            elif o == "k" and len(args) == 4:
                c, m, y, k = (float(a) for a in args)
                st["fill"] = _rgb([(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)])
            elif o == "re" and len(args) == 4:
                x, y, w, h = (float(a) for a in args)
                x0, y0 = _pt(cm, x, y)
                x1, y1 = _pt(cm, x + w, y + h)
                if abs(y1 - y0) <= 2.5 and abs(x1 - x0) > W * 0.35:
                    rules.append(min(y0, y1))
            elif o == "m" and len(args) == 2:
                st["m"] = _pt(cm, float(args[0]), float(args[1]))
            elif o == "l" and len(args) == 2 and st["m"]:
                x2, y2 = _pt(cm, float(args[0]), float(args[1]))
                x1, y1 = st["m"]
                if abs(y2 - y1) < 1.0 and abs(x2 - x1) > W * 0.35:
                    rules.append(y1)
        except (TypeError, ValueError):
            pass

    def text(t, cm, tm, font_dict, font_size):
        if not t or not t.strip():
            return
        m = _mul(tm, cm)
        size = float(font_size or 0) * (m[0] ** 2 + m[1] ** 2) ** 0.5
        if size <= 2:
            return
        base = str(font_dict.get("/BaseFont", "")) if font_dict else ""
        spans.append({"t": t, "x": m[4], "y": m[5], "size": round(size, 2), "font": base, "color": st["fill"]})

    page.extract_text(visitor_operand_before=before, visitor_text=text)
    return spans, rules, W, H


def _lines(spans: list[dict]) -> list[dict]:
    """Spans on the same baseline joined into lines, top of the page first."""
    out: list[dict] = []
    for s in sorted(spans, key=lambda s: (-round(s["y"], 0), s["x"])):
        cur = out[-1] if out else None
        if cur and abs(cur["y"] - s["y"]) <= max(1.5, 0.3 * s["size"]):
            cur["parts"].append(s)
        else:
            out.append({"y": s["y"], "parts": [s]})
    for ln in out:
        parts = sorted(ln["parts"], key=lambda s: s["x"])
        ln["text"] = re.sub(r"\s+", " ", " ".join(p["t"].strip() for p in parts)).strip()
        big = max(parts, key=lambda p: (p["size"], len(p["t"])))
        weight = Counter()
        for p in parts:
            weight[p["size"]] += len(p["t"])
        ln["size"] = weight.most_common(1)[0][0]
        ln["max_size"] = big["size"]
        ln["font"] = big["font"]
        ln["color"] = big["color"]
        ln["x0"] = parts[0]["x"]
        ln["bold"] = bool(_BOLD_HINT.search(re.sub(r"^[A-Z]{6}\+", "", parts[0]["font"])))
    return out


_READ_CACHE: dict[str, dict] = {}  # sha256 of the upload -> its design (pypdf is slow; every "My design" draw reads it)


def read(data: bytes) -> dict:
    """The design of a PDF resume (see the module docstring), remembered per file. "read": False = nothing measured."""
    import copy
    import hashlib

    key = hashlib.sha256(data).hexdigest()
    hit = _READ_CACHE.get(key)
    if hit is None:
        hit = _read(data)
        if len(_READ_CACHE) >= 64:
            _READ_CACHE.pop(next(iter(_READ_CACHE)))  # oldest first (dicts keep insertion order)
        _READ_CACHE[key] = hit
    return copy.deepcopy(hit)  # callers may change it


def _read(data: bytes) -> dict:
    from pypdf import PdfReader

    style = {**DEFAULT, "sizes": dict(DEFAULT["sizes"])}
    try:
        reader = PdfReader(io.BytesIO(data))
        spans, rules, W, H = _spans(reader.pages[0])
    except Exception:  # noqa: BLE001 - a PDF pypdf can't walk: keep the defaults
        spans, rules, W, H = [], [], 595.0, 842.0
    lines = [ln for ln in _lines(spans) if ln["text"]]
    if len(lines) < 5:
        style["summary"] = "Couldn't read the design of this PDF; used a clean standard look."
        return style

    # name: the biggest text in the top third
    top = [ln for ln in lines if ln["y"] > H * 0.62] or lines[:5]
    name = max(top, key=lambda ln: ln["max_size"])
    sz = style["sizes"]
    sz["name"] = _clamp(name["max_size"], 14, 34)
    style["name_color"] = name["color"]
    est_w = len(name["text"]) * name["max_size"] * 0.52
    style["align"] = "C" if abs(name["x0"] + est_w / 2 - W / 2) < W * 0.09 and name["x0"] > W * 0.18 else "L"

    heads = [ln for ln in lines if ln is not name and section_of(ln["text"])]
    body_lines = [ln for ln in lines if ln is not name and ln not in heads]
    # body: the size most characters are set in
    weight = Counter()
    for ln in body_lines:
        weight[round(ln["size"] * 2) / 2] += len(ln["text"])
    if weight:
        sz["body"] = _clamp(weight.most_common(1)[0][0], 8.5, 12.5)
    body_font = Counter(ln["font"] for ln in body_lines if abs(ln["size"] - sz["body"]) < 0.6).most_common(1)
    style["body_family"] = family_for(body_font[0][0]) if body_font else style["body_family"]

    if heads:
        sz["heading"] = _clamp(statistics.median(h["max_size"] for h in heads), sz["body"], sz["body"] + 6)
        style["head_family"] = family_for(Counter(h["font"] for h in heads).most_common(1)[0][0])
        style["heading_color"] = Counter(h["color"] for h in heads).most_common(1)[0][0]
        style["upper"] = sum(h["text"].isupper() for h in heads) * 2 >= len(heads)
        near = 0
        for h in heads:
            if any(0 < h["y"] - r < h["max_size"] * 2.4 or 0 < r - h["y"] < h["max_size"] * 1.6 for r in rules):
                near += 1
        style["rule"] = near * 2 >= len(heads)
    else:
        style["head_family"] = family_for(name["font"])
    name_family = family_for(name["font"])
    if name_family != style["body_family"]:
        style["head_family"] = name_family if not heads else style["head_family"]

    # header: the lines between the name and the first heading
    first_head_y = max((h["y"] for h in heads), default=name["y"] - 80)
    header = [ln for ln in lines if first_head_y < ln["y"] < name["y"]]
    if header:
        hl = header[0]
        if not re.search(r"@|\d{5,}|https?://|linkedin|github|\|", hl["text"], re.I):
            sz["headline"] = _clamp(hl["size"], sz["body"] - 1, sz["body"] + 4)
            header = header[1:]
        if header:
            sz["contact"] = _clamp(statistics.median(ln["size"] for ln in header), 7.5, sz["body"] + 0.5)
    titles = [ln["size"] for ln in body_lines if ln["bold"] and len(ln["text"]) < 110]
    sz["title"] = _clamp(statistics.median(titles), sz["body"], sz["body"] + 3) if titles else sz["body"] + 0.5
    sz["meta"] = _clamp(sz["body"] - 0.5, 8.0, sz["body"])

    # line height: the usual gap between two body lines that follow each other
    gaps = []
    for a, b in zip(body_lines, body_lines[1:]):
        if abs(a["size"] - sz["body"]) < 0.6 and abs(b["size"] - sz["body"]) < 0.6:
            g = a["y"] - b["y"]
            if sz["body"] * 1.0 <= g <= sz["body"] * 1.9:
                gaps.append(g)
    if len(gaps) >= 3:
        style["lead"] = _clamp(statistics.median(gaps) / sz["body"], 1.1, 1.6)

    xs = sorted(ln["x0"] for ln in lines if ln["x0"] > 8)
    if xs:
        style["margin_x"] = _clamp(xs[max(0, len(xs) // 20)], 24.0, 90.0)
    style["margin_y"] = _clamp(H - name["y"] - name["max_size"] * 0.9, 20.0, 90.0)
    rc = [h["color"] for h in heads if h["color"] != (0, 0, 0)]
    style["rule_color"] = rc[0] if rc and style["heading_color"] != (0, 0, 0) else (200, 200, 200)
    style["read"] = True
    style["summary"] = (f"{_label(style['head_family'])} headings, {_label(style['body_family'])} {sz['body']:g} pt text, "
                        f"{'centred' if style['align'] == 'C' else 'left'} header")
    return style


_LABEL = {"Carlito": "Calibri-style", "Caladea": "Cambria-style", "Arimo": "Arial-style", "Tinos": "Times-style",
          "Gelasio": "Georgia-style", "EBGaramond": "Garamond", "OpenSans": "Open Sans", "SourceSans3": "Source Sans",
          "DMSans": "DM Sans", "PlusJakartaSans": "Plus Jakarta Sans"}


def _label(fam: str) -> str:
    return _LABEL.get(fam, fam)


def _clamp(v, lo, hi) -> float:
    return round(max(lo, min(hi, float(v))), 2)
