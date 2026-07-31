"""Dosya uzantisindan kategoriye yonlendirme (dispatch)."""

from pathlib import Path

from config import CONFIG_EXTENSIONS, DOCX_EXTENSIONS, LANGUAGE_MAP, PDF_EXTENSIONS


def classify(path: Path) -> str:
    """Dosyayi kategoriye ayirir: 'code' | 'config' | 'pdf' | 'docx' | 'text'.

    Bilinmeyen/tanimsiz uzantilar (herhangi turde dosya gelebilir) 'text'
    kategorisine duser ve duz metin olarak recursive chunking'e girer.
    """
    ext = path.suffix.lower()
    if ext in LANGUAGE_MAP:
        return "code"
    if ext in CONFIG_EXTENSIONS:
        return "config"
    if ext in PDF_EXTENSIONS:
        return "pdf"
    if ext in DOCX_EXTENSIONS:
        return "docx"
    return "text"
