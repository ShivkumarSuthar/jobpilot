"""Resume text extraction. Resumes are stored per user in the database as text."""
from __future__ import annotations

import io

ALLOWED_SUFFIXES = {".pdf", ".txt", ".md"}
MAX_BYTES = 5 * 1024 * 1024
MIN_CHARS = 200


class ResumeError(ValueError):
    pass


def extract_text(filename: str, data: bytes) -> str:
    suffix = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if suffix not in ALLOWED_SUFFIXES:
        raise ResumeError("Upload a .pdf, .txt or .md file.")
    if len(data) > MAX_BYTES:
        raise ResumeError("Resume file is larger than 5 MB.")
    if suffix == ".pdf":
        from pypdf import PdfReader
        from pypdf.errors import PdfReadError

        try:
            reader = PdfReader(io.BytesIO(data))
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
        except PdfReadError as e:
            raise ResumeError("Could not read this PDF. Try exporting it again, or upload a .txt file.") from e
    else:
        text = data.decode("utf-8", errors="replace")
    text = text.strip()
    if len(text) < MIN_CHARS:
        raise ResumeError(
            f"Could only read {len(text)} characters. If this is a scanned/image PDF, upload a .txt file instead."
        )
    return text
