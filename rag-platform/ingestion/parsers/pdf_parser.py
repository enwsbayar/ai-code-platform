"""PDF parsing: pdfplumber ile sayfa sayfa metin cikarma (layout-aware).

Not: Taranmis (scanned/image) PDF'ler icin OCR yapilmaz; bu dosyalarda
extract_text bos/eksik metin donebilir. OCR gerekiyorsa ileride
pytesseract eklenebilir (acik nokta).
"""

from pathlib import Path

import pdfplumber


def extract_text(path: Path) -> str:
    parts: list[str] = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            parts.append(page.extract_text() or "")
    return "\n".join(parts)
