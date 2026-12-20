"""The user's own Word resume with the tailored text written into it (decided 2026-12-20, "Mera design").

Only words change: every paragraph keeps its own style, font, size, spacing, numbering and place (body, table cell
or text box). What is replaced:
  - the headline (the short line under the name, when there is one)
  - the summary (first paragraph of the Summary section; any later ones go)
  - each job's and project's bullet points (matched to the tailored entry by title / company / name, else by order;
    extra bullets copy the last one's formatting, missing ones are removed)
  - "Group: skills" lines in the Skills section (label kept as it was formatted)
Names, contact, job titles, dates, education and everything else stay exactly as the user wrote them.
fill() returns a report of what was and wasn't replaced so the caller can tell the user.

to_pdf() turns the .docx into a PDF with LibreOffice (headless). Not installed (a dev machine) -> OfficeMissing.
"""
from __future__ import annotations

import copy
import difflib
import io
import os
import re
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path

DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
MC = "http://schemas.openxmlformats.org/markup-compatibility/2006"


def _q(tag: str) -> str:
    return f"{{{W}}}{tag}"


_BULLET_CHARS = "•●▪‣⁃◦○■□➢➤►–-*·"
_BULLET_PREFIX = re.compile(rf"^\s*[{re.escape(_BULLET_CHARS)}]\s*")
_SECTION = [
    ("summary", r"summary|professional summary|profile|professional profile|career summary|objective|career objective|about me|about"),
    ("skills", r"skills|technical skills|key skills|core skills|skills\s*&\s*tools|tech stack|technologies|core competencies|competencies|tools"),
    ("experience", r"experience|work experience|professional experience|employment|employment history|work history|career history|internships?"),
    ("projects", r"projects|personal projects|key projects|academic projects|side projects"),
    ("education", r"education|academics|academic background|qualifications"),
    ("certifications", r"certifications?|licenses?(\s*&\s*certifications?)?|courses|training"),
    ("other", r"achievements|awards|honou?rs|languages|interests|hobbies|publications|volunteering|volunteer experience|activities|references|declaration|personal details"),
]
_SECTION_RE = [(k, re.compile(rf"^\s*({p})\s*:?\s*$", re.I)) for k, p in _SECTION]


class DocxError(ValueError):
    """The file isn't a Word document we can read."""


class OfficeMissing(RuntimeError):
    """LibreOffice isn't installed here, so a .docx can't be turned into a PDF."""


# ------------------------------------------------------------------ reading
def _paragraphs(root) -> list:
    """Every w:p in document order: body, tables, text boxes. The VML copy of a text box (mc:Fallback) is skipped:
    Word and LibreOffice draw the modern copy, and editing only one keeps them from disagreeing."""
    out = []
    for p in root.iter(_q("p")):
        anc = p.getparent()
        skip = False
        while anc is not None:
            if anc.tag == f"{{{MC}}}Fallback":
                skip = True
                break
            anc = anc.getparent()
        if not skip:
            out.append(p)
    return out


def _runs(p) -> list:
    """The runs of a paragraph, including those inside hyperlinks and smart tags, in order."""
    return [r for r in p.iter(_q("r")) if r.getparent() is p or r.getparent().tag in (_q("hyperlink"), _q("smartTag"), _q("ins"))]


def _text(p) -> str:
    parts = []
    for r in _runs(p):
        for el in r:
            if el.tag == _q("t"):
                parts.append(el.text or "")
            elif el.tag == _q("tab"):
                parts.append("\t")
            elif el.tag in (_q("br"), _q("cr")):
                parts.append("\n")
    return "".join(parts)


def _is_list(p, styles: dict) -> bool:
    ppr = p.find(_q("pPr"))
    if ppr is not None:
        if ppr.find(_q("numPr")) is not None:
            return True
        st = ppr.find(_q("pStyle"))
        if st is not None:
            sid = st.get(_q("val")) or ""
            name = styles.get(sid, sid).lower()
            if "list" in name or "bullet" in name:
                return True
    return bool(_BULLET_PREFIX.match(_text(p))) and len(_text(p).strip()) > 2


def _style_names(doc) -> dict:
    try:
        return {s.style_id: (s.name or "") for s in doc.styles}
    except Exception:  # noqa: BLE001 - a broken styles part only costs the list detection by style name
        return {}


def _open(data: bytes):
    from docx import Document

    try:
        return Document(io.BytesIO(data))
    except Exception as e:  # noqa: BLE001 - python-docx raises many kinds of errors for files that aren't .docx
        raise DocxError("Could not read this Word file. Save it again as .docx (Word 2007 or newer).") from e


def read_text(data: bytes) -> str:
    """The text of a .docx (body, tables, text boxes), one paragraph per line, for the master resume."""
    doc = _open(data)
    styles = _style_names(doc)
    lines = []
    for p in _paragraphs(doc.element.body):
        t = _text(p).strip()
        if t:
            lines.append(("• " + _BULLET_PREFIX.sub("", t)) if _is_list(p, styles) and not _BULLET_PREFIX.match(t) else t)
    return "\n".join(lines)


def section_of(text: str) -> str | None:
    t = text.strip()
    if not t or len(t) > 45:
        return None
    for kind, rx in _SECTION_RE:
        if rx.match(t):
            return kind
    return None


# ------------------------------------------------------------------ writing
def _set_text(p, text: str, keep_prefix: bool = True) -> None:
    """Put `text` in the paragraph's first run (its formatting stays) and drop the other runs. A typed bullet sign
    at the start ("• ", "- ") is kept."""
    old = _text(p)
    m = _BULLET_PREFIX.match(old) if keep_prefix else None
    if m and not _BULLET_PREFIX.match(text):
        text = old[: m.end()] + text
    runs = [r for r in _runs(p) if any(el.tag == _q("t") for el in r)] or _runs(p)
    if not runs:
        from docx.oxml import OxmlElement

        r = OxmlElement("w:r")
        p.append(r)
        runs = [r]
    first = runs[0]
    for el in list(first):
        if el.tag in (_q("t"), _q("tab"), _q("br"), _q("cr")):
            first.remove(el)
    t = first.makeelement(_q("t"), {})
    t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    t.text = text
    first.append(t)
    for r in _runs(p):
        if r is not first:
            parent = r.getparent()
            parent.remove(r)
            if parent is not p and parent.tag == _q("hyperlink") and not len(parent):
                p.remove(parent)


def _set_after_label(p, text: str) -> bool:
    """"Label: old items" -> "Label: text", the label's runs untouched. False when there is no label."""
    runs = _runs(p)
    seen = ""
    for i, r in enumerate(runs):
        rt = "".join(el.text or "" for el in r if el.tag == _q("t"))
        if ":" in rt and len(seen) + rt.index(":") < 45:
            cut = rt.index(":") + 1
            head = rt[:cut]
            for el in list(r):
                if el.tag == _q("t"):
                    r.remove(el)
            t = r.makeelement(_q("t"), {})
            t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
            t.text = head
            r.append(t)
            rest = runs[i + 1:]
            if rest:  # the items keep the formatting of the first run after the label
                tgt = rest[0]
                for el in list(tgt):
                    if el.tag in (_q("t"), _q("tab")):
                        tgt.remove(el)
                nt = tgt.makeelement(_q("t"), {})
                nt.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
                nt.text = " " + text
                tgt.append(nt)
                for x in rest[1:]:
                    x.getparent().remove(x)
            else:
                t.text = head + " " + text
            return True
        seen += rt
        if len(seen) > 45:
            break
    return False


def _remove(p) -> None:
    parent = p.getparent()
    if parent is None:
        return
    if parent.tag == _q("tc") and len([c for c in parent if c.tag == _q("p")]) <= 1:
        _set_text(p, "", keep_prefix=False)  # a table cell needs one paragraph
        return
    parent.remove(p)


def _write_list(paras: list, items: list[str]) -> None:
    """Replace a run of bullet paragraphs with `items`: reuse them in order, copy the last for more, drop the rest."""
    items = [i for i in (str(x).strip() for x in items) if i]
    if not paras or not items:
        return
    for p, text in zip(paras, items):
        _set_text(p, text)
    last = paras[min(len(paras), len(items)) - 1]
    for text in items[len(paras):]:
        new = copy.deepcopy(paras[-1])
        _set_text(new, text)
        last.addnext(new)
        last = new
    for p in paras[len(items):]:
        _remove(p)


def _sim(a: str, b: str) -> float:
    a, b = a.lower(), b.lower()
    if not a or not b:
        return 0.0
    if b in a or a in b:
        return 1.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def _blocks(paras: list, styles: dict) -> list[dict]:
    """A job / project section split into blocks: header lines (title, company, dates) then the bullet lines."""
    blocks: list[dict] = []
    cur = None
    for p in paras:
        if _is_list(p, styles):
            if cur is None:
                cur = {"head": [], "bullets": []}
                blocks.append(cur)
            cur["bullets"].append(p)
        else:
            if cur is None or cur["bullets"]:
                cur = {"head": [], "bullets": []}
                blocks.append(cur)
            cur["head"].append(p)
    return [b for b in blocks if b["bullets"]]


def _match(blocks: list[dict], entries: list[dict], keys) -> list[tuple[dict, dict]]:
    """Pair each block with a tailored entry: by the best text match of its header, else the same position."""
    pairs, used = [], set()
    for i, b in enumerate(blocks):
        head = " ".join(_text(p) for p in b["head"])
        best, score = None, 0.0
        for j, e in enumerate(entries):
            if j in used:
                continue
            s = max([_sim(head, str(e.get(k) or "")) for k in keys if str(e.get(k) or "").strip()] or [0.0])
            if s > score:
                best, score = j, s
        if best is None or score < 0.5:
            best = i if i < len(entries) and i not in used else None
        if best is not None:
            used.add(best)
            pairs.append((b, entries[best]))
    return pairs


def fill(data: bytes, r: dict) -> tuple[bytes, dict]:
    """(new .docx, report). report: {"replaced": [...], "kept": [...]} in plain words for the user."""
    doc = _open(data)
    styles = _style_names(doc)
    body = doc.element.body
    # the VML copies of text boxes would still show the old words in some readers: drop them
    for fb in list(body.iter(f"{{{MC}}}Fallback")):
        fb.getparent().remove(fb)
    paras = [p for p in _paragraphs(body)]
    sections: dict[str, list] = {}
    header: list = []
    current = None
    for p in paras:
        t = _text(p).strip()
        kind = section_of(t) if t and not _is_list(p, styles) else None
        if kind:
            current = kind
            sections.setdefault(kind, [])
            continue
        if not t:
            continue
        if current is None:
            header.append(p)
        else:
            sections[current].append(p)

    replaced, kept = [], []

    # headline: the short line under the name that isn't contact details
    headline = str(r.get("headline") or "").strip()
    if headline and len(header) >= 2:
        cand = _text(header[1]).strip()
        if cand and len(cand) <= 90 and not re.search(r"@|\d{5,}|https?://|linkedin|github|\|", cand, re.I):
            _set_text(header[1], headline)
            replaced.append("headline")

    summary = str(r.get("summary") or "").strip()
    sp = sections.get("summary") or []
    if summary and sp:
        if all(_is_list(p, styles) for p in sp):
            _write_list(sp, [s for s in re.split(r"(?<=[.!?])\s+", summary) if s.strip()])
        else:
            _set_text(sp[0], summary, keep_prefix=False)
            for p in sp[1:]:
                _remove(p)
        replaced.append("summary")
    elif summary:
        kept.append("summary (no Summary heading found)")

    for kind, field, keys, label in (("experience", "experience", ("title", "company"), "work experience bullets"),
                                     ("projects", "projects", ("name",), "project bullets")):
        entries = [e for e in (r.get(field) or []) if isinstance(e, dict)]
        blocks = _blocks(sections.get(kind) or [], styles)
        if not entries:
            continue
        if not blocks:
            kept.append(f"{label} (no bullet points found under the heading)")
            continue
        for b, e in _match(blocks, entries, keys):
            _write_list(b["bullets"], e.get("bullets") or [])
        replaced.append(label)

    groups = [g for g in (r.get("skills") or []) if isinstance(g, dict) and any(str(x).strip() for x in g.get("items") or [])]
    skp = sections.get("skills") or []
    if groups and skp:
        done = set()
        labelled = []
        for p in skp:
            t = _BULLET_PREFIX.sub("", _text(p))
            if ":" in t[:45]:
                labelled.append((p, t.split(":", 1)[0].strip()))
        if labelled:
            for p, lab in labelled:
                best, score = None, 0.0
                for j, g in enumerate(groups):
                    if j in done:
                        continue
                    s = _sim(lab, str(g.get("group") or ""))
                    if s > score:
                        best, score = j, s
                if best is not None and score >= 0.6:
                    done.add(best)
                    _set_after_label(p, ", ".join(str(x).strip() for x in groups[best]["items"] if str(x).strip()))
            last = labelled[-1][0]
            for j, g in enumerate(groups):  # groups the file didn't have: a copy of the last line
                if j in done:
                    continue
                new = copy.deepcopy(last)
                if _set_after_label(new, ", ".join(str(x).strip() for x in g["items"] if str(x).strip())):
                    _relabel(new, str(g.get("group") or "Skills"))
                    last.addnext(new)
                    last = new
            replaced.append("skills")
        elif len(skp) == 1 and not _is_list(skp[0], styles):
            items = [str(x).strip() for g in groups for x in g["items"] if str(x).strip()]
            _set_text(skp[0], ", ".join(dict.fromkeys(items)), keep_prefix=False)
            replaced.append("skills")
        else:
            kept.append("skills (laid out in a way we don't rewrite)")

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue(), {"replaced": replaced, "kept": kept}


def _relabel(p, label: str) -> None:
    """The label part of a copied "Label: items" line becomes `label`."""
    for r in _runs(p):
        for el in r:
            if el.tag == _q("t") and el.text and ":" in el.text:
                el.text = label + el.text[el.text.index(":"):]
                return


# ------------------------------------------------------------------ PDF
_OFFICE_LOCK = threading.Semaphore(1)  # one conversion at a time: LibreOffice takes ~150 MB while it runs


def soffice_path() -> str | None:
    env = os.environ.get("SOFFICE_PATH", "").strip()
    if env and Path(env).exists():
        return env
    for name in ("soffice", "libreoffice"):
        found = shutil.which(name)
        if found:
            return found
    for p in (r"C:\Program Files\LibreOffice\program\soffice.exe", r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
              "/Applications/LibreOffice.app/Contents/MacOS/soffice"):
        if Path(p).exists():
            return p
    return None


def to_pdf(docx: bytes, timeout: int = 90) -> bytes:
    exe = soffice_path()
    if not exe:
        raise OfficeMissing("Word to PDF isn't set up on this server (LibreOffice is missing).")
    with _OFFICE_LOCK, tempfile.TemporaryDirectory(prefix="aa-docx-") as tmp:
        src = Path(tmp) / "resume.docx"
        src.write_bytes(docx)
        profile = Path(tmp, "lo-profile").as_uri()  # its own profile: no lock clash with a desktop LibreOffice
        cmd = [exe, f"-env:UserInstallation={profile}", "--headless", "--norestore", "--nolockcheck",
               "--convert-to", "pdf:writer_pdf_Export", "--outdir", tmp, str(src)]
        try:
            subprocess.run(cmd, check=True, capture_output=True, timeout=timeout)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as e:
            raise RuntimeError(f"LibreOffice could not convert the resume: {e}") from e
        out = Path(tmp) / "resume.pdf"
        if not out.exists():
            raise RuntimeError("LibreOffice ran but wrote no PDF.")
        return out.read_bytes()


def pdf_pages(data: bytes) -> int:
    from pypdf import PdfReader

    try:
        return len(PdfReader(io.BytesIO(data)).pages)
    except Exception:  # noqa: BLE001
        return 1
