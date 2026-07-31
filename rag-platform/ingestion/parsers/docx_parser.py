"""Word (.docx) parsing: python-docx ile paragraf metinlerini cikarma."""

from pathlib import Path

import docx


def extract_text(path: Path) -> str:
    document = docx.Document(str(path))
    return "\n".join(p.text for p in document.paragraphs)
