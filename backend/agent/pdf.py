"""Resume PDFs made on the server, so the extension can attach a real file to a job application form.

Built with fpdf2 and embedded Noto fonts (agent/fonts, SIL Open Font License): any text a resume holds prints
as written (₹, accents, Devanagari names and words, with proper conjuncts via HarfBuzz text shaping). The text is
real, selectable text with a Unicode map, so applicant tracking systems (ATS) read it. Email addresses and links
are clickable.

  resume_pdf(tailored_resume_dict) -> bytes   a tailored resume (the JSON the AI writes, agent/writer.py)
  text_pdf(name, resume_text) -> bytes        the master resume, which is stored as plain text
"""
from __future__ import annotations

import re
from pathlib import Path

from fpdf import FPDF
from fpdf.enums import XPos, YPos

FONT_DIR = Path(__file__).resolve().parent / "fonts"
INK = (24, 24, 27)
MUTED = (100, 100, 105)
RULE = (224, 224, 224)
MODERN_ACCENT = (30, 64, 175)
MODERN_RULE = (191, 219, 254)

# Fonts a resume can use (agent/fonts, all SIL Open Font License; static Regular + SemiBold cut from the Google
# Fonts variable files). Each set: (label, body regular, body bold, heading font, size factor). The size factor
# makes every set look the same size: fonts with tall small letters are set a touch smaller. The extension shows
# the same sets in its preview (frontend/extension/fonts, ui.css .pp-f-*).
FONT_SETS = {
    "newsreader": ("Newsreader + DM Sans", "DMSans-Regular", "DMSans-SemiBold", "Newsreader-SemiBold", 1.0),
    "jakarta": ("Plus Jakarta Sans", "PlusJakartaSans-Regular", "PlusJakartaSans-SemiBold", "PlusJakartaSans-SemiBold", 0.96),
    "geist": ("Geist", "Geist-Regular", "Geist-SemiBold", "Geist-SemiBold", 1.0),
    "noto": ("Noto Sans", "NotoSans-Regular", "NotoSans-Bold", "NotoSans-Bold", 1.0),
}
TEMPLATE_FONT = {"classic": "newsreader", "modern": "jakarta", "compact": "geist"}

# ---- The type system (user, 2026-12-20): every part of a resume has one size, one line height and fixed space
# around it, so the page reads Name > Section > Role > text with an even rhythm. Points on A4. The extension
# preview (ui.css .pp) uses the same numbers: change both together (tests/test_apply.py checks they match).
TYPE = {             # (size pt, line height as a multiple of the size)
    "name": (22.0, 1.15),
    "headline": (11.5, 1.3),
    "contact": (9.0, 1.4),
    "heading": (11.0, 1.2),   # section heading: capitals, letter-spaced, SemiBold, a thin rule under it
    "title": (10.5, 1.3),     # "Role · Company", project name, degree: SemiBold
    "meta": (9.5, 1.3),       # dates, location, school, tech list: grey
    "body": (10.0, 1.4),      # summary, bullets, skills
}
SPACE = {            # points
    "after_name": 4.0, "after_headline": 6.0,
    "before_heading": 14.0, "under_heading": 3.0, "after_heading": 6.0,
    "between_items": 10.0, "after_title": 2.0, "after_meta": 4.0, "between_bullets": 2.0,
}
HEADING_TRACK = 0.08  # letter spacing of section headings, in em
BULLET_INDENT = 14.0
MARGIN = {"x": 48.0, "y": 44.0}
# Compact fits more: text 0.5 pt smaller, lines 0.1 tighter (name and headings keep theirs), space at 75%.
COMPACT = {"size": -0.5, "lead": -0.1, "space": 0.75, "x": 40.0, "y": 36.0}
MIN_BODY = 9.0  # "fit on one page" never makes body text smaller than this: below it a resume is hard to read

# "Fit on 1 page": space shrinks first, then line height, text last. Each step is (space, line height, text size).
FIT_STEPS = ((0.8, 1.0, 1.0), (0.65, 0.95, 1.0), (0.55, 0.92, 0.97), (0.5, 0.9, 0.94), (0.45, 0.88, 0.9))


def type_for(template: str = "classic", font_set: str = "newsreader", step=(1.0, 1.0, 1.0), style: dict | None = None) -> dict:
    """Sizes, line heights and space for one template, font and fit step. style (pdf_style.read): the sizes,
    line height and margins measured from the user's own PDF, for the "original" template."""
    space_k, lead_k, size_k = step
    if style:
        sz = style["sizes"]
        lead = style.get("lead", 1.35)
        t = {"track": HEADING_TRACK if style.get("upper", True) else 0.0, "upper": style.get("upper", True),
             "rule": style.get("rule", True)}
        for role, (_size, lead0) in TYPE.items():
            ln = lead if role in ("body", "contact") else lead0
            t[role] = (float(sz.get(role, _size)) * size_k, max(1.1, ln * lead_k))
        k = (lead / 1.4) * space_k  # tighter text, tighter space: keep their rhythm
        t["space"] = {key: v * k for key, v in SPACE.items()}
        t["indent"] = BULLET_INDENT
        t["mx"] = float(style.get("margin_x", MARGIN["x"]))
        t["my"] = float(style.get("margin_y", MARGIN["y"])) * max(0.8, space_k)
        return t
    compact = template == "compact"
    factor = FONT_SETS.get(font_set, FONT_SETS["noto"])[4]
    t: dict = {"track": HEADING_TRACK}
    for role, (size, lead) in TYPE.items():
        if compact:
            size += COMPACT["size"]
            if role not in ("name", "heading"):
                lead += COMPACT["lead"]
        t[role] = (size * size_k * factor, max(1.1, lead * lead_k))
    sp = (COMPACT["space"] if compact else 1.0) * space_k
    t["space"] = {k: v * sp for k, v in SPACE.items()}
    t["indent"] = BULLET_INDENT * (0.85 if compact else 1.0)
    t["mx"] = COMPACT["x"] if compact else MARGIN["x"]
    t["my"] = (COMPACT["y"] if compact else MARGIN["y"]) * max(0.8, space_k)
    return t


def normalize_font(font: str | None, template: str = "classic") -> str:
    """A font set key; an old or unknown one (poppins, inter, lato, serif) becomes the template's own."""
    f = str(font or "").strip().lower()
    return f if f in FONT_SETS and f != "noto" else TEMPLATE_FONT.get(template, "newsreader")


def short_link(text: str) -> str:
    """https://www.github.com/me/ -> github.com/me: what a reader needs, and it never splits mid-word."""
    t = re.sub(r"^https?://", "", text.strip(), flags=re.I)
    t = re.sub(r"^www\.", "", t, flags=re.I)
    return t.rstrip("/")


_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_URLISH = re.compile(r"^(https?://)?([\w-]+\.)+[a-z]{2,}(/\S*)?$", re.I)


def _s(v) -> str:
    return re.sub(r"[ \t]+", " ", str(v or "")).strip()


def _items(v) -> list:
    return [x for x in (v or []) if x] if isinstance(v, list) else []


def _link_for(text: str) -> str | None:
    t = text.strip()
    if _EMAIL.match(t):
        return f"mailto:{t}"
    if _URLISH.match(t):
        return t if t.lower().startswith(("http://", "https://")) else f"https://{t}"
    return None


class Doc(FPDF):
    """An A4 page flow in one type system (type_for): wrapped paragraphs, section headings with a rule, bullets,
    a line with right-aligned dates. Text roles: name, headline, contact, heading, title, meta, body."""

    def __init__(self, title: str, author: str, *, t: dict | None = None, heading_color=INK, rule_color=RULE,
                 font_set: str = "newsreader", font_files: tuple | None = None):
        super().__init__(orientation="portrait", unit="pt", format="A4")
        self.t = t or type_for("classic", font_set)
        self._heading_color = heading_color
        self._rule_color = rule_color
        self.set_margins(self.t["mx"], self.t["my"], self.t["mx"])
        self.set_auto_page_break(True, margin=self.t["my"])
        self.add_font("Noto", "", FONT_DIR / "NotoSans-Regular.ttf")
        self.add_font("Noto", "B", FONT_DIR / "NotoSans-Bold.ttf")
        self.add_font("NotoDeva", "", FONT_DIR / "NotoSansDevanagari-Regular.ttf")
        self.add_font("NotoDeva", "B", FONT_DIR / "NotoSansDevanagari-Bold.ttf")
        _, reg, bold, head, _f = FONT_SETS.get(font_set, FONT_SETS["noto"])
        if font_files:  # (body regular, body bold, heading regular, heading bold) paths: the user's own design
            breg, bbold, hreg, hbold = font_files
            self.add_font("Body", "", breg)
            self.add_font("Body", "B", bbold)
            self.add_font("Head", "", hreg)
            self.add_font("Head", "B", hbold)
            self._body, self._head = "Body", "Head"
        elif font_set == "noto":
            self._body, self._head = "Noto", "Noto"
        else:
            self.add_font("Body", "", FONT_DIR / f"{reg}.ttf")
            self.add_font("Body", "B", FONT_DIR / f"{bold}.ttf")  # "bold" is the SemiBold cut
            self.add_font("Head", "", FONT_DIR / f"{head}.ttf")
            self.add_font("Head", "B", FONT_DIR / f"{head}.ttf")
            self._body, self._head = "Body", "Head"
        # Hindi / Marathi text, and any sign a Latin-only font lacks, print in Noto
        self.set_fallback_fonts(["Noto", "NotoDeva"] if (font_set != "noto" or font_files) else ["NotoDeva"])
        self.set_text_shaping(True)            # correct Devanagari conjuncts and matras
        self.set_title(title)
        self.set_author(author)
        self.set_creator("ApplyAlter")
        self.set_producer("ApplyAlter")
        self.set_lang("en")
        self.add_page()

    @property
    def width(self) -> float:
        return self.w - self.l_margin - self.r_margin

    def size(self, role: str) -> float:
        return self.t[role][0]

    def lh(self, role: str) -> float:
        """Line height of a role, in points."""
        return self.t[role][0] * self.t[role][1]

    def sp(self, name: str) -> float:
        return self.t["space"][name]

    def font(self, role: str, bold: bool = False, color=INK, head: bool = False) -> None:
        self.set_font(self._head if head else self._body, "B" if bold else "", self.size(role))
        self.set_text_color(*color)

    def need(self, height: float) -> None:
        if self.get_y() + height > self.h - self.b_margin:
            self.add_page()

    def gap(self, pts: float) -> None:
        self.set_y(self.get_y() + pts)

    def paragraph(self, text: str, role: str = "body", bold: bool = False, color=INK, indent: float = 0,
                  bullet: bool = False, align: str = "L", head: bool = False) -> None:
        self.font(role, bold, color, head)
        h = self.lh(role)
        self.need(h)
        x = self.l_margin + indent
        if bullet:
            self.set_x(x - 10)
            self.cell(10, h, "•")
        self.set_x(x)
        self.multi_cell(self.width - indent, h, text, align=align, new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def labeled_bullet(self, label: str, text: str, indent: float) -> None:
        """"Group: item, item" with the label in SemiBold (skills)."""
        h = self.lh("body")
        self.font("body")
        self.need(h)
        x = self.l_margin + indent
        self.set_x(x - 10)
        self.cell(10, h, "•")
        if label:
            old_l = self.l_margin
            self.set_left_margin(x)
            self.set_x(x)
            self.font("body", True)
            self.write(h, f"{label}: ")
            self.font("body")
            self.write(h, text)
            self.ln(h)
            self.set_left_margin(old_l)
            self.set_x(old_l)
        else:
            self.set_x(x)
            self.multi_cell(self.width - indent, h, text, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def heading(self, text: str) -> None:
        # a heading never sits alone at the bottom of a page: keep room for it and its first two lines
        self.need(self.sp("before_heading") + self.lh("heading") + self.sp("under_heading") + self.sp("after_heading")
                  + 2 * self.lh("body"))
        self.gap(self.sp("before_heading"))
        self.font("heading", True, self._heading_color, head=True)
        self.set_char_spacing(self.t["track"] * self.size("heading"))
        self.cell(0, self.lh("heading"), text.upper() if self.t.get("upper", True) else text,
                  new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_char_spacing(0)
        self.gap(self.sp("under_heading"))
        if self.t.get("rule", True):
            self.set_draw_color(*self._rule_color)
            self.set_line_width(0.75 if self._rule_color != RULE else 0.5)
            y = self.get_y()
            self.line(self.l_margin, y, self.w - self.r_margin, y)
        self.gap(self.sp("after_heading"))

    def line_with_right(self, left: str, right: str, right_link: str | None = None) -> None:
        """A SemiBold left text (a job title) and a grey right-aligned text (its dates) on the same first line.
        The title is written first, so text readers (ATS) read "SDE 2, Acme" before "Jan 2022 – Present"."""
        h = self.lh("title")
        self.need(h + 2 * self.lh("body"))  # never leave a title alone at the bottom of a page
        y = self.get_y()
        rw = 0.0
        if right:
            self.font("meta", False, MUTED)
            rw = self.get_string_width(right) + 2
        self.font("title", True)
        self.set_xy(self.l_margin, y)
        self.multi_cell(self.width - rw - (12 if rw else 0), h, left or " ", align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        if right:
            below = self.get_y()
            self.font("meta", False, MUTED)
            self.set_xy(self.w - self.r_margin - rw, y)
            self.cell(rw, h, right, align="R", link=right_link or "")
            self.set_xy(self.l_margin, below)

    def contact_line(self, parts: list[str], align: str = "L") -> None:
        """Email | phone | city | links. A line breaks only between parts (never inside a link), and a centred
        header centres every line. Emails and links are clickable."""
        h = self.lh("contact")
        self.font("contact", False, MUTED)
        sep = "  |  "
        sep_w = self.get_string_width(sep)
        lines: list[list[str]] = [[]]
        used = 0.0
        for part in parts:
            w = self.get_string_width(part)
            add = w + (sep_w if lines[-1] else 0)
            if lines[-1] and used + add > self.width:
                lines.append([])
                used, add = 0.0, w
            lines[-1].append(part)
            used += add
        for line in lines:
            self.need(h)
            line_w = sum(self.get_string_width(p) for p in line) + sep_w * (len(line) - 1)
            self.set_x(self.l_margin + max(0.0, (self.width - line_w) / 2) if align == "C" else self.l_margin)
            for i, part in enumerate(line):
                if i:
                    self.font("contact", False, MUTED)
                    self.write(h, sep)
                link = _link_for(part)
                self.font("contact", False, INK if link else MUTED)
                self.write(h, part, link=link or "")
            self.ln(h)


def resume_pdf(r: dict, template: str = "classic", font: str | None = None, one_page: bool = True) -> bytes:
    """A structured resume as a one-column, ATS-friendly PDF in one of 3 templates (classic, modern, compact)
    and one of the FONT_SETS (default: the template's own). See resume_pdf_info for one_page."""
    return resume_pdf_info(r, template, font, one_page)[0]


def resume_pdf_info(r: dict, template: str = "classic", font: str | None = None,
                    one_page: bool = True, style: dict | None = None) -> tuple[bytes, int, bool]:
    """(PDF, pages, fitted). one_page: a resume longer than a page is tightened step by step (FIT_STEPS: space,
    then line height, then text, never body text under MIN_BODY) until it fits; if even the last allowed step
    doesn't fit, it keeps its normal size and fitted is False (the user is told to cut a few lines).
    one_page=False keeps every page at normal size."""
    from .resume_builder import normalize_template

    if template == "original" and style:  # "Mera design": the look measured from the user's own PDF
        tpl, fset = "original", "noto"
    else:
        tpl, style = normalize_template(template), None
        fset = normalize_font(font, tpl)
    doc = _resume_doc(r, tpl, fset, (1.0, 1.0, 1.0), style)
    pages = doc.page_no()
    if pages == 1 or not one_page:
        return bytes(doc.output()), pages, pages == 1
    if pages == 2:  # 3+ pages never fit one page at a readable size: don't try
        body = style["sizes"]["body"] if style else TYPE["body"][0] + (COMPACT["size"] if tpl == "compact" else 0.0)
        for step in FIT_STEPS:
            if body * step[2] < MIN_BODY - 1e-6:
                break
            tight = _resume_doc(r, tpl, fset, step, style)
            if tight.page_no() == 1:
                return bytes(tight.output()), 1, True
    return bytes(doc.output()), pages, False


def _resume_doc(r: dict, tpl: str, fset: str, step, style: dict | None = None) -> "Doc":
    name = _s(r.get("name")) or "Resume"
    compact = tpl == "compact"
    modern = tpl == "modern"
    t = type_for(tpl, fset, step, style)
    if style:
        from .pdf_style import font_files

        breg, bbold = font_files(style["body_family"])
        hreg, hbold = font_files(style["head_family"])
        doc = Doc(title=f"{name} - Resume", author=name, t=t, font_files=(breg, bbold, hreg, hbold),
                  heading_color=tuple(style["heading_color"]), rule_color=tuple(style["rule_color"]))
    else:
        doc = Doc(title=f"{name} - Resume", author=name, t=t, font_set=fset,
                  heading_color=MODERN_ACCENT if modern else INK, rule_color=MODERN_RULE if modern else RULE)
    ind = t["indent"]

    c = r.get("contact") or {}
    contact = [x for x in (_s(c.get("email")), _s(c.get("phone")), _s(c.get("location")),
                           *[short_link(_s(x)) for x in _items(c.get("links"))]) if x]
    headline = _s(r.get("headline"))

    # ---- header: name, headline, contact (the first section heading brings its own space above it)
    if modern:  # left aligned, an accent bar down the left of the header
        header_top = doc.get_y()
        doc.l_margin += 10
        doc.set_x(doc.l_margin)
        doc.paragraph(name, role="name", bold=True, head=True)
        if headline:
            doc.gap(doc.sp("after_name"))
            doc.paragraph(headline, role="headline", color=MODERN_ACCENT)
        if contact:
            doc.gap(doc.sp("after_headline") if headline else doc.sp("after_name"))
            doc.contact_line(contact, align="L")
        doc.l_margin -= 10
        header_bottom = doc.get_y()
        doc.set_draw_color(*MODERN_ACCENT)
        doc.set_line_width(2.5)
        doc.line(doc.l_margin + 1.5, header_top + 2, doc.l_margin + 1.5, max(header_top + 18, header_bottom - 2))
    else:
        align = style.get("align", "C") if style else "L" if compact else "C"
        doc.paragraph(name, role="name", bold=True, head=True, align=align,
                      color=tuple(style["name_color"]) if style else INK)
        if headline:
            doc.gap(doc.sp("after_name"))
            doc.paragraph(headline, role="headline", color=MUTED, align=align)
        if contact:
            doc.gap(doc.sp("after_headline") if headline else doc.sp("after_name"))
            doc.contact_line(contact, align=align)

    def bullets(items) -> None:
        first = True
        for b in items:
            if _s(b):
                if not first:
                    doc.gap(doc.sp("between_bullets"))
                doc.paragraph(_s(b), indent=ind, bullet=True)
                first = False

    def item_head(title: str, right: str, sub: str = "", right_link: str | None = None) -> None:
        """Title (SemiBold) with its dates on the right, then a grey line under it (location, school, tech)."""
        doc.line_with_right(title, right, right_link=right_link)
        if sub:
            doc.gap(doc.sp("after_title"))
            doc.paragraph(sub, role="meta", color=MUTED)
        doc.gap(doc.sp("after_meta") if sub else doc.sp("after_title"))

    def render_summary() -> None:
        if _s(r.get("summary")):
            doc.heading("Summary" if compact else "Professional Summary")
            doc.paragraph(_s(r["summary"]))

    def render_skills() -> None:
        skills = [g for g in _items(r.get("skills")) if isinstance(g, dict) and _items(g.get("items"))]
        if skills:
            doc.heading("Skills" if compact else "Technical Skills")
            for i, g in enumerate(skills):
                if i:
                    doc.gap(doc.sp("between_bullets"))
                doc.labeled_bullet(_s(g.get("group")), ", ".join(_s(x) for x in g["items"] if _s(x)), indent=ind)

    def render_experience() -> None:
        jobs = [e for e in _items(r.get("experience")) if isinstance(e, dict)
                and (_s(e.get("title")) or _s(e.get("company")) or _s(e.get("location"))
                     or _s(e.get("start")) or any(_s(b) for b in _items(e.get("bullets"))))]
        if not jobs:
            return
        doc.heading("Experience" if compact else "Work Experience")
        for i, e in enumerate(jobs):
            if i:
                doc.gap(doc.sp("between_items"))
            # "Role · Company" left, dates right on the same line, location under it: the usual resume layout
            title = " · ".join(x for x in (_s(e.get("title")), _s(e.get("company"))) if x)
            dates = " – ".join(x for x in (_s(e.get("start")), _s(e.get("end"))) if x)
            item_head(title, dates, _s(e.get("location")))
            bullets(_items(e.get("bullets")))

    def render_projects() -> None:
        projects = [p for p in _items(r.get("projects")) if isinstance(p, dict)
                    and (_s(p.get("name")) or _s(p.get("link")) or _items(p.get("tech"))
                         or any(_s(b) for b in _items(p.get("bullets"))))]
        if not projects:
            return
        doc.heading("Projects")
        for i, p in enumerate(projects):
            if i:
                doc.gap(doc.sp("between_items"))
            link = short_link(_s(p.get("link")))
            tech = ", ".join(_s(x) for x in _items(p.get("tech")) if _s(x))
            item_head(_s(p.get("name")), link, tech, right_link=_link_for(link) if link else None)
            bullets(_items(p.get("bullets")))

    if compact:
        render_skills()
        render_summary()
    else:
        render_summary()
        render_skills()
    if r.get("layout") == "projects_first":
        render_projects()
        render_experience()
    else:
        render_experience()
        render_projects()

    edu = [e for e in _items(r.get("education")) if isinstance(e, dict)
           and (_s(e.get("degree")) or _s(e.get("school")) or _s(e.get("year")) or _s(e.get("details")))]
    if edu:
        doc.heading("Education")
        for i, e in enumerate(edu):
            if i:
                doc.gap(doc.sp("between_items") * 0.6)
            deg, sch, yr = _s(e.get("degree")), _s(e.get("school")), _s(e.get("year"))
            item_head(deg or sch, yr, sch if deg and sch else "")
            if _s(e.get("details")):
                doc.paragraph(_s(e["details"]), role="meta", color=MUTED)

    certs = _items(r.get("certifications"))
    if certs:
        doc.heading("Certifications")
        bullets(certs)

    for sec in _items(r.get("other_sections")):
        if isinstance(sec, dict) and _s(sec.get("title")) and _items(sec.get("items")):
            doc.heading(_s(sec["title"]))
            bullets(sec["items"])
    return doc


_HEADING = re.compile(r"^(summary|profile|objective|about me|skills|technical skills|key skills|experience|work experience|"
                      r"professional experience|employment|projects|education|certifications?|achievements|awards|"
                      r"languages|interests|publications|internships?|courses|training|contact)\b[:\s]*$", re.I)
_BULLET = re.compile(r"^\s*[-*•●▪‣⁃◦]\s+")


def text_pdf(name: str, text: str) -> bytes:
    """The master resume (stored as plain text) as a clean PDF: headings in bold, bullets indented."""
    name = _s(name)
    doc = Doc(title=f"{name or 'Resume'} - Resume", author=name, font_set="newsreader")
    lines = [ln.rstrip() for ln in (text or "").replace("\r", "").split("\n")]
    while lines and not lines[0].strip():
        lines.pop(0)
    starts_with_name = bool(name and lines and lines[0].strip().lower() == name.lower())
    if name and not starts_with_name:
        doc.paragraph(name, role="name", bold=True, head=True)
        doc.gap(doc.sp("after_name"))
    blank = False
    for i, ln in enumerate(lines):
        s = _s(ln)
        if not s:
            blank = True
            continue
        if i == 0 and starts_with_name:
            doc.paragraph(s, role="name", bold=True, head=True)
            doc.gap(doc.sp("after_name"))
        elif _HEADING.match(s) or (len(s) <= 40 and s.isupper() and any(ch.isalpha() for ch in s)):
            doc.heading(s.rstrip(":"))
        elif _BULLET.match(s):
            doc.paragraph(_BULLET.sub("", s), indent=doc.t["indent"], bullet=True)
            doc.gap(doc.sp("between_bullets"))
        else:
            if blank:
                doc.gap(doc.sp("after_meta"))
            doc.paragraph(s)
        blank = False
    return bytes(doc.output())


def letter_pdf(name: str, contact: list[str], text: str, company: str = "") -> bytes:
    """A cover letter on one page: the candidate's name and contact line, then the letter as written."""
    name = _s(name)
    doc = Doc(title=f"{name or 'Cover letter'} - Cover letter" + (f" - {company}" if company else ""), author=name,
              font_set="newsreader")
    if name:
        doc.paragraph(name, role="name", bold=True, head=True)
    parts = [x for x in (_s(c) for c in contact) if x]
    if parts:
        doc.gap(doc.sp("after_name"))
        doc.contact_line(parts)
    doc.gap(14)
    for para in re.split(r"\n\s*\n", (text or "").replace("\r", "").strip()):
        lines = [_s(ln) for ln in para.split("\n") if _s(ln)]
        if not lines:
            continue
        # A paragraph keeps its own line breaks ("Sincerely,\nAsha"); long lines wrap.
        for ln in lines:
            doc.paragraph(ln)
        doc.gap(7)
    return bytes(doc.output())
