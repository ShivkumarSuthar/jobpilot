"""Resume text extraction. Resumes are stored per user in the database as text."""
from __future__ import annotations

import io

ALLOWED_SUFFIXES = {".pdf", ".docx", ".txt", ".md"}
MAX_BYTES = 5 * 1024 * 1024
MIN_CHARS = 200
MAX_PDF_PAGES = 30  # a resume is a few pages; a huge PDF would tie up the CPU and memory of a small server


class ResumeError(ValueError):
    pass


def extract_text(filename: str, data: bytes) -> str:
    suffix = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if suffix not in ALLOWED_SUFFIXES:
        raise ResumeError("Upload a .pdf, .docx, .txt or .md file." + (" Save a .doc file as .docx first." if suffix == ".doc" else ""))
    if len(data) > MAX_BYTES:
        raise ResumeError("Resume file is larger than 5 MB.")
    if suffix == ".pdf":
        from pypdf import PdfReader

        try:
            reader = PdfReader(io.BytesIO(data))
            if len(reader.pages) > MAX_PDF_PAGES:
                raise ResumeError(f"This PDF has {len(reader.pages)} pages. Upload your resume only "
                                  f"(at most {MAX_PDF_PAGES} pages).")
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
        except ResumeError:
            raise
        except Exception as e:  # noqa: BLE001 - broken PDFs raise many kinds of errors inside pypdf, not only PdfReadError
            raise ResumeError("Could not read this PDF. Try exporting it again, or upload a .txt file.") from e
    elif suffix == ".docx":  # kept as the original file too: "Mera design" writes the tailored text into it
        from .docx_fill import DocxError, read_text

        try:
            text = read_text(data)
        except DocxError as e:
            raise ResumeError(str(e)) from e
    else:
        text = data.decode("utf-8", errors="replace")
    text = text.strip()
    if len(text) < MIN_CHARS:
        raise ResumeError(
            f"Could only read {len(text)} characters. If this is a scanned/image PDF, upload a .txt file instead."
        )
    return text
