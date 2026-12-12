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
MARGIN_X, MARGIN_TOP, MARGIN_BOTTOM = 48.0, 44.0, 44.0
INK = (24, 24, 27)
MUTED = (100, 100, 105)
RULE = (224, 224, 224)
MODERN_ACCENT = (30, 64, 175)
MODERN_RULE = (191, 219, 254)
LEAD = 1.40  # line height as a multiple of the font size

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
    """An A4 page flow: wrapped paragraphs, section headings with a rule, bullets, a line with right-aligned dates."""

    def __init__(self, title: str, author: str, *, margin_x: float = MARGIN_X, margin_y: float = MARGIN_TOP,
                 lead: float = LEAD, heading_color=INK, rule_color=RULE, heading_gap: float = 11.0,
                 heading_size: float = 11.5, heading_track: float = 0.8):
        super().__init__(orientation="portrait", unit="pt", format="A4")
        self._lead = lead
        self._heading_color = heading_color
        self._rule_color = rule_color
        self._heading_gap = heading_gap
        # Section headings are the largest text after the name and headline (bigger than a job title, spaced
        # capitals), so the page reads Section > Role > text. The extension preview copies these numbers.
        self._heading_size = heading_size
        self._heading_track = heading_track
        self.set_margins(margin_x, margin_y, margin_x)
        self.set_auto_page_break(True, margin=margin_y)
        self.add_font("Noto", "", FONT_DIR / "NotoSans-Regular.ttf")
        self.add_font("Noto", "B", FONT_DIR / "NotoSans-Bold.ttf")
        self.add_font("NotoDeva", "", FONT_DIR / "NotoSansDevanagari-Regular.ttf")
        self.add_font("NotoDeva", "B", FONT_DIR / "NotoSansDevanagari-Bold.ttf")
        self.set_fallback_fonts(["NotoDeva"])  # Hindi / Marathi text in a resume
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

    def font(self, size: float, bold: bool = False, color=INK) -> None:
        self.set_font("Noto", "B" if bold else "", size)
        self.set_text_color(*color)

    def need(self, height: float) -> None:
        if self.get_y() + height > self.h - self.b_margin:
            self.add_page()

    def gap(self, pts: float) -> None:
        self.set_y(self.get_y() + pts)

    def paragraph(self, text: str, size: float = 10, bold: bool = False, color=INK, indent: float = 0,
                  bullet: bool = False) -> None:
        self.font(size, bold, color)
        h = size * self._lead
        self.need(h)
        x = self.l_margin + indent
        if bullet:
            self.set_x(x - 10)
            self.cell(10, h, "•")
        self.set_x(x)
        self.multi_cell(self.width - indent, h, text, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def labeled_bullet(self, label: str, text: str, size: float = 10, indent: float = 16) -> None:
        self.font(size, False, INK)
        h = size * self._lead
        self.need(h)
        x = self.l_margin + indent
        self.set_x(x - 10)
        self.cell(10, h, "•")
        if label:
            old_l = self.l_margin
            self.set_left_margin(x)
            self.set_x(x)
            self.font(size, True, INK)
            self.write(h, f"{label}: ")
            self.font(size, False, INK)
            self.write(h, text)
            self.ln(h)
            self.set_left_margin(old_l)
            self.set_x(old_l)
        else:
            self.set_x(x)
            self.multi_cell(self.width - indent, h, text, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def heading(self, text: str) -> None:
        self.need(38)
        self.gap(self._heading_gap)
        self.font(self._heading_size, True, self._heading_color)
        self.set_char_spacing(self._heading_track)
        self.cell(0, self._heading_size * self._lead, text.upper(), new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_char_spacing(0)
        self.gap(2.0)
        self.set_draw_color(*self._rule_color)
        self.set_line_width(0.75 if self._rule_color != RULE else 0.5)
        y = self.get_y()
        self.line(self.l_margin, y, self.w - self.r_margin, y)
        self.gap(4.5)

    def line_with_right(self, left: str, right: str, size: float = 10.5, right_link: str | None = None) -> None:
        """A bold left text (a job title) and a muted right-aligned text (its dates) on the same first line.
        The title is written first, so text readers (ATS) read "SDE 2, Acme" before "Jan 2022 – Present"."""
        h = size * self._lead
        self.need(h * 3.2)  # never leave a title alone at the bottom of a page: keep its first lines with it
        y = self.get_y()
        rw = 0.0
        if right:
            self.font(size - 1, False, MUTED)
            rw = self.get_string_width(right) + 2
        self.font(size, True)
        self.set_xy(self.l_margin, y)
        self.multi_cell(self.width - rw - (12 if rw else 0), h, left or " ", align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        if right:
            below = self.get_y()
            self.font(size - 1, False, MUTED)
            self.set_xy(self.w - self.r_margin - rw, y)
            self.cell(rw, h, right, align="R", link=right_link or "")
            self.set_xy(self.l_margin, below)

    def contact_line(self, parts: list[str], size: float = 9.5, align: str = "L") -> None:
        """Email · phone · city · links, wrapped, with emails and links clickable."""
        h = size * self._lead
        self.need(h)
        if align == "C":
            total_w = 0.0
            self.font(size, False, MUTED)
            sep_w = self.get_string_width("  |  ")
            for i, part in enumerate(parts):
                if i:
                    total_w += sep_w
                total_w += self.get_string_width(part)
            start_x = max(self.l_margin, self.l_margin + (self.width - total_w) / 2)
            self.set_x(start_x)
        else:
            self.set_x(self.l_margin)
        for i, part in enumerate(parts):
            if i:
                self.font(size, False, MUTED)
                self.write(h, "  |  ")
            link = _link_for(part)
            self.font(size, False, INK if link else MUTED)
            self.write(h, part, link=link or "")
        self.ln(h)


def resume_pdf(r: dict, template: str = "classic") -> bytes:
    """A structured resume as a one-column, ATS-friendly PDF in one of 3 templates: classic, modern, compact."""
    from .resume_builder import normalize_template

    tpl = normalize_template(template)
    name = _s(r.get("name")) or "Resume"
    compact = tpl == "compact"
    modern = tpl == "modern"
    base_size = 9.5 if compact else 10.0
    sub_size = 9.0 if compact else 9.5
    title_size = 10.0 if compact else 10.5

    doc = Doc(
        title=f"{name} - Resume",
        author=name,
        margin_x=38.0 if compact else MARGIN_X,
        margin_y=36.0 if compact else MARGIN_TOP,
        lead=1.24 if compact else LEAD,
        heading_color=MODERN_ACCENT if modern else INK,
        rule_color=MODERN_RULE if modern else RULE,
        heading_gap=7.5 if compact else 11.0,
        heading_size=10.5 if compact else 11.5,
        heading_track=0.6 if compact else 0.8,
    )

    c = r.get("contact") or {}
    contact = [x for x in (_s(c.get("email")), _s(c.get("phone")), _s(c.get("location")),
                           *[_s(x) for x in _items(c.get("links"))]) if x]

    if modern:
        header_top = doc.get_y()
        doc.set_x(doc.l_margin + 10)
        doc.font(20, True, INK)
        doc.multi_cell(doc.width - 10, 24, name, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        if _s(r.get("headline")):
            doc.set_x(doc.l_margin + 10)
            doc.font(11, False, MODERN_ACCENT)
            doc.multi_cell(doc.width - 10, 14, _s(r["headline"]), align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        if contact:
            doc.gap(2)
            doc.l_margin += 10
            doc.contact_line(contact, size=sub_size, align="L")
            doc.l_margin -= 10
        header_bottom = doc.get_y()
        doc.set_draw_color(*MODERN_ACCENT)
        doc.set_line_width(2.5)
        doc.line(doc.l_margin + 1.5, header_top + 2, doc.l_margin + 1.5, max(header_top + 18, header_bottom - 2))
    elif compact:
        doc.font(17.5, True)
        doc.multi_cell(0, 20, name, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        if _s(r.get("headline")):
            doc.paragraph(_s(r["headline"]), size=10, color=MUTED)
        if contact:
            doc.gap(1)
            doc.contact_line(contact, size=8.8, align="L")
    else:
        doc.font(20, True)
        doc.multi_cell(0, 24, name, align="C", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        if _s(r.get("headline")):
            doc.gap(1)
            doc.font(11, False, MUTED)
            doc.multi_cell(0, 14, _s(r["headline"]), align="C", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        if contact:
            doc.gap(2)
            doc.contact_line(contact, size=sub_size, align="C")

    def render_summary() -> None:
        if _s(r.get("summary")):
            doc.heading("Summary" if compact else "Professional Summary")
            doc.paragraph(_s(r["summary"]), size=base_size)

    def render_skills() -> None:
        skills = [g for g in _items(r.get("skills")) if isinstance(g, dict) and _items(g.get("items"))]
        if skills:
            doc.heading("Skills" if compact else "Technical Skills")
            for g in skills:
                group = _s(g.get("group"))
                items_txt = ", ".join(_s(i) for i in g["items"] if _s(i))
                doc.labeled_bullet(group, items_txt, size=base_size, indent=14 if compact else 18)

    if compact:
        render_skills()
        render_summary()
    else:
        render_summary()
        render_skills()

    def render_experience() -> None:
        jobs = [e for e in _items(r.get("experience")) if isinstance(e, dict)
                and (_s(e.get("title")) or _s(e.get("company")) or _s(e.get("location"))
                     or _s(e.get("start")) or any(_s(b) for b in _items(e.get("bullets"))))]
        if not jobs:
            return
        doc.heading("Experience" if compact else "Work Experience")
        for i, e in enumerate(jobs):
            if i:
                doc.gap(5 if compact else 8)
            title = ", ".join(x for x in (_s(e.get("title")), _s(e.get("company"))) if x)
            dates = " – ".join(x for x in (_s(e.get("start")), _s(e.get("end"))) if x)
            loc = _s(e.get("location"))
            if compact:
                doc.line_with_right(title, dates, size=title_size)
                if loc:
                    doc.paragraph(loc, size=sub_size, color=MUTED)
            else:
                doc.need(base_size * doc._lead * 3.5)
                if title:
                    doc.paragraph(title, size=title_size, bold=True)
                sub = "  |  ".join(x for x in (dates, loc) if x)
                if sub:
                    doc.paragraph(sub, size=sub_size, color=MUTED)
                doc.gap(2)
            for b in _items(e.get("bullets")):
                if _s(b):
                    doc.paragraph(_s(b), size=base_size, indent=16, bullet=True)
                    if not compact:
                        doc.gap(1)

    def render_projects() -> None:
        projects = [p for p in _items(r.get("projects")) if isinstance(p, dict)
                    and (_s(p.get("name")) or _s(p.get("link")) or _items(p.get("tech"))
                         or any(_s(b) for b in _items(p.get("bullets"))))]
        if not projects:
            return
        doc.heading("Projects")
        for i, p in enumerate(projects):
            if i:
                doc.gap(5 if compact else 8)
            link = _s(p.get("link"))
            doc.line_with_right(_s(p.get("name")), link, size=title_size, right_link=_link_for(link) if link else None)
            if _items(p.get("tech")):
                doc.paragraph(", ".join(_s(t) for t in p["tech"]), size=sub_size, color=MUTED)
            for b in _items(p.get("bullets")):
                if _s(b):
                    doc.paragraph(_s(b), size=base_size, indent=16, bullet=True)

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
                doc.gap(3 if compact else 5)
            deg, sch, yr = _s(e.get("degree")), _s(e.get("school")), _s(e.get("year"))
            if compact:
                doc.line_with_right(", ".join(x for x in (deg, sch) if x), yr, size=title_size)
            else:
                doc.need(base_size * doc._lead * 2.5)
                doc.paragraph(deg or sch, size=title_size, bold=True)
                sub = "  |  ".join(x for x in (sch if deg else "", yr) if x)
                if sub:
                    doc.paragraph(sub, size=sub_size, color=MUTED)
            if _s(e.get("details")):
                doc.paragraph(_s(e["details"]), size=sub_size, color=MUTED if compact else INK)

    certs = _items(r.get("certifications"))
    if certs:
        doc.heading("Certifications")
        for cert in certs:
            doc.paragraph(_s(cert), size=base_size, indent=12, bullet=True)

    for sec in _items(r.get("other_sections")):
        if isinstance(sec, dict) and _s(sec.get("title")) and _items(sec.get("items")):
            doc.heading(_s(sec["title"]))
            for it in sec["items"]:
                doc.paragraph(_s(it), size=base_size, indent=12, bullet=True)
    return bytes(doc.output())


_HEADING = re.compile(r"^(summary|profile|objective|about me|skills|technical skills|key skills|experience|work experience|"
                      r"professional experience|employment|projects|education|certifications?|achievements|awards|"
                      r"languages|interests|publications|internships?|courses|training|contact)\b[:\s]*$", re.I)
_BULLET = re.compile(r"^\s*[-*•●▪‣⁃◦]\s+")


def text_pdf(name: str, text: str) -> bytes:
    """The master resume (stored as plain text) as a clean PDF: headings in bold, bullets indented."""
    name = _s(name)
    doc = Doc(title=f"{name or 'Resume'} - Resume", author=name)
    lines = [ln.rstrip() for ln in (text or "").replace("\r", "").split("\n")]
    while lines and not lines[0].strip():
        lines.pop(0)
    starts_with_name = bool(name and lines and lines[0].strip().lower() == name.lower())
    if name and not starts_with_name:
        doc.font(18, True)
        doc.multi_cell(0, 22, name, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        doc.gap(4)
    blank = False
    for i, ln in enumerate(lines):
        s = _s(ln)
        if not s:
            blank = True
            continue
        if i == 0 and starts_with_name:
            doc.font(18, True)
            doc.multi_cell(0, 22, s, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
            doc.gap(4)
        elif _HEADING.match(s) or (len(s) <= 40 and s.isupper() and any(ch.isalpha() for ch in s)):
            doc.heading(s.rstrip(":"))
        elif _BULLET.match(s):
            doc.paragraph(_BULLET.sub("", s), indent=12, bullet=True)
        else:
            if blank:
                doc.gap(3)
            doc.paragraph(s)
        blank = False
    return bytes(doc.output())


def letter_pdf(name: str, contact: list[str], text: str, company: str = "") -> bytes:
    """A cover letter on one page: the candidate's name and contact line, then the letter as written."""
    name = _s(name)
    doc = Doc(title=f"{name or 'Cover letter'} - Cover letter" + (f" - {company}" if company else ""), author=name)
    if name:
        doc.font(18, True)
        doc.multi_cell(0, 22, name, align="L", new_x=XPos.LMARGIN, new_y=YPos.NEXT)
    parts = [x for x in (_s(c) for c in contact) if x]
    if parts:
        doc.gap(2)
        doc.contact_line(parts)
    doc.gap(14)
    for para in re.split(r"\n\s*\n", (text or "").replace("\r", "").strip()):
        lines = [_s(ln) for ln in para.split("\n") if _s(ln)]
        if not lines:
            continue
        # A paragraph keeps its own line breaks ("Sincerely,\nAsha"); long lines wrap.
        for ln in lines:
            doc.paragraph(ln, size=10.5)
        doc.gap(7)
    return bytes(doc.output())
